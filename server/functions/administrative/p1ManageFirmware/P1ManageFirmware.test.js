'use strict';

jest.mock('mw-sdn-p1-load-parameters', () => ({ run: jest.fn() }));
jest.mock('mw-sdn-p1-load-es-addresses', () => ({ run: jest.fn() }));
jest.mock('mw-sdn-p1-create-dc-from-startup-ds', () => ({ run: jest.fn() }));
jest.mock('@openbackhaul/logging-service', () => {
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
  return { getLogger: () => logger };
});

const STOPPED = 'Firmware management stopped';
const CONFIG_FILE = { 'core-model-1-4:control-construct': { 'profile-collection': { profile: [] } } };
const INITIAL_DATASTORES = require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json');

let run;
let DatastoreConnector;
let DatastoreName;
let DomainControllerObjectType;
let StorageObjectType;
let p1LoadParameters;
let p1LoadEsAddresses;
let p1CreateDcFromStartupDS;
let logger;

beforeEach(() => {
  // fresh connector per test
  jest.resetModules();
  ({ DatastoreConnector, DatastoreName, DomainControllerObjectType, StorageObjectType } = require('@openbackhaul/datastore-connector'));
  ({ run: p1LoadParameters } = require('mw-sdn-p1-load-parameters'));
  ({ run: p1LoadEsAddresses } = require('mw-sdn-p1-load-es-addresses'));
  ({ run: p1CreateDcFromStartupDS } = require('mw-sdn-p1-create-dc-from-startup-ds'));
  logger = require('@openbackhaul/logging-service').getLogger();
  ({ run } = require('./P1ManageFirmware'));

  p1LoadParameters.mockResolvedValue({ parameters: {}, 'config-file': CONFIG_FILE });
  p1LoadEsAddresses.mockResolvedValue('ok');
  p1CreateDcFromStartupDS.mockResolvedValue('ok');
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

  test('passes its configFile to p1LoadEsAddresses', async () => {
    await run();
    expect(p1LoadParameters).toHaveBeenCalledWith({ 'function-name': 'p1ManageFirmware' });
    expect(p1LoadEsAddresses).toHaveBeenCalledWith({ configFile: CONFIG_FILE });
  });

  test.each([
    ['p1LoadParameters', () => p1LoadParameters],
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

  test('stops when p1LoadParameters returns no result', async () => {
    p1LoadParameters.mockResolvedValue(undefined);
    expect((await failure()).message).toBe(STOPPED);
    expect(p1LoadEsAddresses).not.toHaveBeenCalled();
  });

  test('stops when p1LoadParameters returns an error string', async () => {
    p1LoadParameters.mockResolvedValue('configFile not found or not accessible');
    const error = await failure();
    expect(error.message).toBe(STOPPED);
    expect(error.cause.message).toBe('configFile not found or not accessible');
    expect(p1LoadEsAddresses).not.toHaveBeenCalled();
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
