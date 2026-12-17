'use strict';

const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
  DatastoreLockedError,
  InvalidObjectError
} = require('@openbackhaul/datastore-connector');

const fixture = require('./fixtures/initial-datastores.json');

// Pattern of timestamp in informationStructure.yaml
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

let connector;

before(async () => {
  connector = await DatastoreConnector.getInstance(async () => fixture);
});

function historicalErrors() {
  return connector.select(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError, {});
}

test('pushErrorLog appends an entry with the current time', async () => {
  const previous = await historicalErrors();
  const earliest = Date.now();

  assert.equal(await connector.pushErrorLog('p1LoadParameters', 'unknown error occurred'), true);

  const current = await historicalErrors();
  assert.equal(current.length, previous.length + 1);
  assert.deepEqual(current.slice(0, -1), previous);
  const entry = current.at(-1);
  assert.deepEqual(Object.keys(entry), ['errored-function', 'error-message', 'timestamp']);
  assert.equal(entry['errored-function'], 'p1LoadParameters');
  assert.equal(entry['error-message'], 'unknown error occurred');
  assert.match(entry.timestamp, TIMESTAMP_PATTERN);
  assert.ok(Date.parse(entry.timestamp) >= earliest && Date.parse(entry.timestamp) <= Date.now());
});

test('pushErrorLog keeps the order of the calls', async () => {
  await Promise.all([
    connector.pushErrorLog('p1First', 'first error'),
    connector.pushErrorLog('p1Second', 'second error')
  ]);

  const names = (await historicalErrors()).map(entry => entry['errored-function']);
  assert.deepEqual(names.slice(-2), ['p1First', 'p1Second']);
});

test('pushErrorLog gives false for an identical entry in the same millisecond', async t => {
  t.mock.method(Date.prototype, 'toISOString', () => '2026-12-16T10:00:00.000Z');

  assert.equal(await connector.pushErrorLog('p1Twice', 'same error'), true);
  assert.equal(await connector.pushErrorLog('p1Twice', 'same error'), false);
  assert.equal(await connector.pushErrorLog('p1Twice', 'other error'), true);
});

test('pushErrorLog rejects a missing or invalid function or message', async t => {
  const consoleError = t.mock.method(console, 'error', () => {});
  const count = (await historicalErrors()).length;
  const invalidCalls = [
    [undefined, 'message'], ['', 'message'], [42, 'message'],
    ['p1Function', undefined], ['p1Function', ''], ['p1Function', { message: 'x' }]
  ];
  for (const [erroredFunction, errorMessage] of invalidCalls) {
    await assert.rejects(connector.pushErrorLog(erroredFunction, errorMessage), InvalidObjectError);
  }
  assert.equal((await historicalErrors()).length, count);
  assert.equal(consoleError.mock.callCount(), invalidCalls.length);
});

test('pushErrorLog needs the lock ID while the DomainController is locked', async t => {
  const consoleError = t.mock.method(console, 'error', () => {});
  const lockId = await connector.acquireLock(DatastoreName.DomainController);
  try {
    await assert.rejects(connector.pushErrorLog('p1Locked', 'without lock ID'), DatastoreLockedError);
    assert.equal(await connector.pushErrorLog('p1Locked', 'with lock ID', lockId), true);
  } finally {
    await connector.releaseLock(lockId);
  }
  // Only the failed call is printed, with the error that is thrown
  assert.equal(consoleError.mock.callCount(), 1);
  const [text, record, error] = consoleError.mock.calls[0].arguments;
  assert.equal(text, 'pushErrorLog failed for');
  assert.deepEqual(record, { erroredFunction: 'p1Locked', errorMessage: 'without lock ID' });
  assert.ok(error instanceof DatastoreLockedError);
});
