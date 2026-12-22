'use strict';

jest.mock('@openbackhaul/logging-service', () => {
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() };
  return { getLogger: () => logger };
});

const STOPPED = 'Pulser stopped';
const INITIAL_DATASTORES = require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json');
const NOW = new Date('2026-01-01T12:00:00Z');
const PULSER_TYPE = 'pulser';

let run;
let connector;
let DatastoreName;
let logger;

beforeEach(async () => {
  // fresh connector per test
  jest.resetModules();
  let DatastoreConnector;
  ({ DatastoreConnector, DatastoreName } = require('@openbackhaul/datastore-connector'));
  connector = await DatastoreConnector.getInstance(async () => INITIAL_DATASTORES);
  logger = require('@openbackhaul/logging-service').getLogger();
  ({ run } = require('./P1Pulser'));
});

/**
 * Runs the pulser for a few cycles and stops it.
 * With a fixed current time every pulser is due at most once.
 */
async function runBriefly(resolveTargetFunction, now = () => NOW) {
  const controller = new AbortController();
  const running = run({ signal: controller.signal, tickIntervalMs: 5, resolveTargetFunction, now });
  await new Promise(resolve => setTimeout(resolve, 50));
  controller.abort();
  await running;
}

const selectPulsers = () => connector.select(DatastoreName.DomainController, PULSER_TYPE, {});
// messages of logger.error, which takes either (message) or (mergingObject, message)
const loggedErrors = () => logger.error.mock.calls.map(args => args[args.length - 1]);

async function setPulser(targetFunction, changes) {
  const [pulser] = await connector.select(DatastoreName.DomainController, PULSER_TYPE,
    { 'target-function': { eq: targetFunction } });
  await connector.update(DatastoreName.DomainController, PULSER_TYPE, targetFunction, { ...pulser, ...changes });
}

function targetsResolver() {
  const targets = {};
  const resolve = jest.fn((name) => {
    targets[name] ??= jest.fn().mockResolvedValue('ok');
    return targets[name];
  });
  return { targets, resolve };
}

test('calls every activated pulser once its next-time has been reached', async () => {
  const { targets, resolve } = targetsResolver();
  await runBriefly(resolve);

  for (const pulser of INITIAL_DATASTORES.DomainController.pulser) {
    expect(targets[pulser['target-function']]).toHaveBeenCalledTimes(1);
  }
  expect(loggedErrors()).toEqual([]);
});

test('sets next-time to currentTime + period-length and keeps the other attributes', async () => {
  const { resolve } = targetsResolver();
  await runBriefly(resolve);

  const pulsers = await selectPulsers();
  for (const initial of INITIAL_DATASTORES.DomainController.pulser) {
    const pulser = pulsers.find(item => item['target-function'] === initial['target-function']);
    expect(pulser).toEqual({
      ...initial,
      'next-time': new Date(NOW.getTime() + initial['period-length'] * 1000).toISOString(),
    });
  }
});

test('skips pulsers that are not activated', async () => {
  await setPulser('p1MeasureDomain', { 'is-activated': false });
  const { targets, resolve } = targetsResolver();
  await runBriefly(resolve);

  expect(targets.p1MeasureDomain).toBeUndefined();
  const [pulser] = (await selectPulsers()).filter(item => item['target-function'] === 'p1MeasureDomain');
  expect(pulser['next-time']).toBe('2025-03-08T00:00:00+01:00');
});

test('skips pulsers whose next-time is in the future', async () => {
  await setPulser('p1CreateDevices', { 'next-time': '2026-01-01T14:00:00+01:00' });
  const { targets, resolve } = targetsResolver();
  await runBriefly(resolve);

  expect(targets.p1CreateDevices).toBeUndefined();
  expect(targets.p1DeleteDevices).toHaveBeenCalledTimes(1);
});

test('calls a pulser whose next-time equals currentTime', async () => {
  await setPulser('p1CreateDevices', { 'next-time': NOW.toISOString() });
  const { targets, resolve } = targetsResolver();
  await runBriefly(resolve);

  expect(targets.p1CreateDevices).toHaveBeenCalledTimes(1);
});

test('calls the target again once the period has passed', async () => {
  let currentTime = NOW.getTime();
  const { targets, resolve } = targetsResolver();
  // every call of now() moves the time by 100 s: p1MeasureDomain (487 s) is due again after a few passes
  await runBriefly(resolve, () => new Date(currentTime += 100 * 1000));

  expect(targets.p1MeasureDomain.mock.calls.length).toBeGreaterThan(1);
});

test('logs a failing target function and goes on with the others', async () => {
  const { targets, resolve } = targetsResolver();
  targets.p1MeasureDomain = jest.fn().mockRejectedValue(new Error('boom'));
  await runBriefly(resolve);

  expect(targets.p1TrimHistoricalErrorList).toHaveBeenCalledTimes(1);
  expect(loggedErrors()).toEqual(['p1Pulser: p1MeasureDomain could not be reached']);
  // next-time is set before the call, so the failing function is not called again at once
  expect(targets.p1MeasureDomain).toHaveBeenCalledTimes(1);
});

test('logs a target function that is not available', async () => {
  const { resolve } = targetsResolver();
  resolve.mockImplementation(name => (name === 'p1PurgeDeviceGroups' ? undefined : jest.fn()));
  await runBriefly(resolve);

  expect(loggedErrors()).toEqual(['p1Pulser: p1PurgeDeviceGroups could not be reached (not available)']);
});

test('by default resolves the target functions to their mw-sdn workspaces', async () => {
  // every target function is mocked as its workspace: the test does not depend on which ones are implemented
  const runs = {};
  const workspaceOf = name => `mw-sdn-${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`;
  for (const { 'target-function': name } of INITIAL_DATASTORES.DomainController.pulser) {
    runs[name] = jest.fn().mockResolvedValue('ok');
    jest.doMock(workspaceOf(name), () => ({ run: runs[name] }), { virtual: true });
  }
  await runBriefly(undefined);

  for (const name of Object.keys(runs)) {
    expect(runs[name]).toHaveBeenCalledTimes(1);
  }
  expect(loggedErrors()).toEqual([]);
});

const HISTORICAL_ERROR_TYPE = 'historical-error-list';
const pushedErrors = async () => (await connector.select(DatastoreName.DomainController, HISTORICAL_ERROR_TYPE, {}))
  .filter(entry => entry['errored-function'] === 'p1Pulser');

test('writes nothing to the historical-error-list when all target functions succeed', async () => {
  const { resolve } = targetsResolver();
  await runBriefly(resolve);

  expect(await pushedErrors()).toEqual([]);
});

test('writes a failing target function to the historical-error-list', async () => {
  const { targets, resolve } = targetsResolver();
  targets.p1MeasureDomain = jest.fn().mockRejectedValue(new Error('boom'));
  await runBriefly(resolve);

  const entries = await pushedErrors();
  expect(entries).toEqual([{
    'errored-function': 'p1Pulser',
    'error-message': 'p1MeasureDomain could not be reached',
    timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/),
  }]);
});

test('writes a target function that is not available to the historical-error-list', async () => {
  const { resolve } = targetsResolver();
  resolve.mockImplementation(name => (name === 'p1PurgeDeviceGroups' ? undefined : jest.fn()));
  await runBriefly(resolve);

  expect((await pushedErrors()).map(entry => entry['error-message']))
    .toEqual(['p1PurgeDeviceGroups could not be reached']);
});

test('stops with "Pulser stopped" and the error of pushErrorLog as cause if it cannot be written', async () => {
  const pushError = new Error('datastore broken');
  jest.spyOn(connector, 'pushErrorLog').mockRejectedValue(pushError);
  const { targets, resolve } = targetsResolver();
  targets.p1MeasureDomain = jest.fn().mockRejectedValue(new Error('boom'));

  const stopped = await run({ resolveTargetFunction: resolve, tickIntervalMs: 5, now: () => NOW })
    .catch(error => error);
  expect(stopped.message).toBe(STOPPED);
  expect(stopped.cause).toBe(pushError);
});

test('skips invalid pulsers', async () => {
  await setPulser('p1DeleteDevices', { 'period-length': 'often' });
  const { targets, resolve } = targetsResolver();
  await runBriefly(resolve);

  expect(targets.p1DeleteDevices).toBeUndefined();
  expect(targets.p1CreateDevices).toHaveBeenCalledTimes(1);
});

test('treats a missing next-time as reached', async () => {
  const [pulser] = (await selectPulsers()).filter(item => item['target-function'] === 'p1MeasureDomain');
  delete pulser['next-time'];
  await connector.update(DatastoreName.DomainController, PULSER_TYPE, 'p1MeasureDomain', pulser);
  const { targets, resolve } = targetsResolver();
  await runBriefly(resolve);

  expect(targets.p1MeasureDomain).toHaveBeenCalledTimes(1);
});

test('stops with "Pulser stopped" if the DomainController cannot be read', async () => {
  jest.spyOn(connector, 'select').mockRejectedValue(new Error('datastore broken'));
  const { resolve } = targetsResolver();

  await expect(run({ resolveTargetFunction: resolve, tickIntervalMs: 5 })).rejects.toThrow(STOPPED);
  expect(loggedErrors()).toEqual(['p1Pulser: Pulser stopped']);
});

test('resolves at once when started with an aborted signal', async () => {
  const { resolve } = targetsResolver();
  await expect(run({ signal: AbortSignal.abort(), resolveTargetFunction: resolve })).resolves.toBeUndefined();
  expect(resolve).not.toHaveBeenCalled();
});
