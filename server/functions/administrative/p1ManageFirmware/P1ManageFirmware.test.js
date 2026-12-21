'use strict';

jest.mock('mw-sdn-p1-load-es-addresses', () => ({ run: jest.fn() }));
jest.mock('mw-sdn-p1-create-dc-from-startup-ds', () => ({ run: jest.fn() }));
jest.mock('mw-sdn-p1-pulser', () => ({ run: jest.fn() }));
jest.mock('@openbackhaul/logging-service', () => {
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
  return { getLogger: () => logger };
});

const STOPPED = 'Firmware management stopped';
const INITIAL_DATASTORES = require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json');

let run;
let DatastoreConnector;
let DatastoreName;
let DomainControllerObjectType;
let StorageObjectType;
let p1LoadEsAddresses;
let p1CreateDcFromStartupDS;
let p1Pulser;
let logger;

beforeEach(() => {
  // fresh connector per test
  jest.resetModules();
  ({ DatastoreConnector, DatastoreName, DomainControllerObjectType, StorageObjectType } = require('@openbackhaul/datastore-connector'));
  ({ run: p1LoadEsAddresses } = require('mw-sdn-p1-load-es-addresses'));
  ({ run: p1CreateDcFromStartupDS } = require('mw-sdn-p1-create-dc-from-startup-ds'));
  ({ run: p1Pulser } = require('mw-sdn-p1-pulser'));
  logger = require('@openbackhaul/logging-service').getLogger();
  ({ run } = require('./P1ManageFirmware'));

  p1LoadEsAddresses.mockResolvedValue('ok');
  p1CreateDcFromStartupDS.mockResolvedValue('ok');
  p1Pulser.mockResolvedValue(undefined);
});

function objectTypesByDatastore() {
  return {
    [DatastoreName.DomainController]: Object.values(DomainControllerObjectType),
    [DatastoreName.Running]: Object.values(StorageObjectType),
    [DatastoreName.Candidate]: Object.values(StorageObjectType),
    [DatastoreName.Operational]: Object.values(StorageObjectType),
  };
}

async function readAllDatastores() {
  const connector = await DatastoreConnector.getInstance();
  const content = {};
  for (const [datastore, objectTypes] of Object.entries(objectTypesByDatastore())) {
    content[datastore] = {};
    for (const objectType of objectTypes) {
      content[datastore][objectType] = await connector.select(datastore, objectType, {});
    }
  }
  return content;
}

function initialContent() {
  const content = {};
  for (const [datastore, objectTypes] of Object.entries(objectTypesByDatastore())) {
    content[datastore] = Object.fromEntries(objectTypes.map(objectType => [objectType, INITIAL_DATASTORES[datastore][objectType]]));
  }
  return content;
}

async function selectEsAddresses() {
  const connector = await DatastoreConnector.getInstance();
  return connector.select(DatastoreName.DomainController, DomainControllerObjectType.EsAddress, {});
}

const initialHistoricalErrors = () => INITIAL_DATASTORES[DatastoreName.DomainController][DomainControllerObjectType.HistoricalError];

async function selectHistoricalErrors() {
  const connector = await DatastoreConnector.getInstance();
  return connector.select(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError, {});
}

const failure = () => run().then(() => { throw new Error('run resolved'); }, error => error);

describe('p1ManageFirmware', () => {
  test('resolves after loading the ES addresses and the DomainController', async () => {
    await expect(run()).resolves.toBeUndefined();
    expect(p1LoadEsAddresses).toHaveBeenCalledTimes(1);
    expect(p1CreateDcFromStartupDS).toHaveBeenCalledTimes(1);
    expect(p1LoadEsAddresses.mock.invocationCallOrder[0]).toBeLessThan(p1CreateDcFromStartupDS.mock.invocationCallOrder[0]);
  });

  test('loads the datastores from the json before p1LoadEsAddresses', async () => {
    let content;
    p1LoadEsAddresses.mockImplementation(async () => {
      content = await readAllDatastores();
      return 'ok';
    });

    await run();

    expect(content).toEqual(initialContent());
  });

  test('calls p1LoadEsAddresses without input', async () => {
    await run();
    expect(p1LoadEsAddresses).toHaveBeenCalledWith();
  });

  test.each([
    ['p1LoadEsAddresses', () => p1LoadEsAddresses],
    ['p1CreateDcFromStartupDS', () => p1CreateDcFromStartupDS],
  ])('stops when %s fails', async (_, failingFunction) => {
    const cause = new Error('general processing error');
    failingFunction().mockRejectedValue(cause);

    const error = await failure();

    expect(error.message).toBe(STOPPED);
    expect(error.cause).toBe(cause);
    expect(logger.error).toHaveBeenCalledWith({ err: cause }, `p1ManageFirmware: ${STOPPED}`);
  });

  test('starts p1Pulser without input after the DomainController has been created', async () => {
    await run();
    expect(p1Pulser).toHaveBeenCalledTimes(1);
    expect(p1Pulser).toHaveBeenCalledWith();
    expect(p1CreateDcFromStartupDS.mock.invocationCallOrder[0]).toBeLessThan(p1Pulser.mock.invocationCallOrder[0]);
  });

  test('stays running as long as p1Pulser is running', async () => {
    p1Pulser.mockReturnValue(new Promise(() => {}));
    let settled = false;
    run().finally(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    expect(p1Pulser).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
  });

  test('stops when p1Pulser stops, without writing a historical error', async () => {
    const cause = new Error('Pulser stopped');
    p1Pulser.mockRejectedValue(cause);

    const error = await failure();

    expect(error.message).toBe(STOPPED);
    expect(error.cause).toBe(cause);
    expect(logger.error).toHaveBeenCalledWith({ err: cause }, `p1ManageFirmware: ${STOPPED}`);
    expect(await selectHistoricalErrors()).toEqual(initialHistoricalErrors());
  });

  test.each([
    ['p1LoadEsAddresses', () => p1LoadEsAddresses, 'firmware management stopped as ElasticSearch addresses could not be loaded'],
    ['p1CreateDcFromStartupDS', () => p1CreateDcFromStartupDS, 'firmware management stopped as initial DomainController data or StartupDS could not be loaded'],
  ])('writes a historical error and does not start p1Pulser when %s fails', async (_, failingFunction, errorMessage) => {
    failingFunction().mockRejectedValue(new Error('general processing error'));

    await failure();

    const added = (await selectHistoricalErrors()).slice(initialHistoricalErrors().length);
    expect(added).toEqual([{ 'errored-function': 'p1ManageFirmware', 'error-message': errorMessage, timestamp: expect.any(String) }]);
    expect(p1Pulser).not.toHaveBeenCalled();
  });

  test('does not create the DomainController when the ES addresses could not be loaded', async () => {
    p1LoadEsAddresses.mockRejectedValue(new Error('configFile not found or not accessible'));
    await failure();
    expect(p1CreateDcFromStartupDS).not.toHaveBeenCalled();
  });

  test('keeps the state of the datastores when started again after it stopped', async () => {
    const esAddress = { 'es-name': 'writtenBeforeTheRestart' };
    p1LoadEsAddresses.mockImplementationOnce(async () => {
      const connector = await DatastoreConnector.getInstance();
      await connector.insert(DatastoreName.DomainController, DomainControllerObjectType.EsAddress, esAddress['es-name'], esAddress);
      return 'ok';
    });
    p1CreateDcFromStartupDS.mockRejectedValueOnce(new Error('ElasticSearch read error'));
    expect((await failure()).message).toBe(STOPPED);

    await expect(run()).resolves.toBeUndefined();
    expect(p1LoadEsAddresses).toHaveBeenCalledTimes(2);
    expect(p1CreateDcFromStartupDS).toHaveBeenCalledTimes(2);
    expect(await selectEsAddresses()).toContainEqual(esAddress);
  });
});
