'use strict';

const path = require('path');

// Mocks p1LoadParameters to return a result with esName parameter
jest.mock('mw-sdn-p1-load-parameters', () => ({
  run: jest.fn(async () => ({
    parameters: {
      'function-name': 'p1CreateDcFromStartupDS',
      parameter: [
        {
          'parameter-name': 'esName',
          purpose: 'esName',
          value: 'domainControllerEsClient',
        },
      ],
    },
    'config-file': {},
  })),
}));
jest.mock('@elastic/elasticsearch', () => ({ ...jest.requireActual('@elastic/elasticsearch'), Client: jest.fn() }));
jest.mock('@openbackhaul/logging-service', () => {
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
  return { getLogger: () => logger };
});

const SEED_PATH = path.resolve(__dirname, '../../../../spec/InformationStructure/initialData/domain-controller.json');

const DC_ES_ADDRESS = {
  'es-name': 'domainControllerEsClient',
  url: 'http://es.example:9200',
  'api-key': 'dc-api-key',
  'index-alias': '23',
  'operational-state': 'elasticsearch-client-interface-1-0:OPERATIONAL_STATE_TYPE_NOT_YET_DEFINED',
  'life-cycle-state': 'elasticsearch-client-interface-1-0:LIFE_CYCLE_STATE_TYPE_NOT_YET_DEFINED',
};
const MWDI_ES_ADDRESS = { ...DC_ES_ADDRESS, 'es-name': 'mwdiEsClient', url: 'http://mwdi.example:9200', 'index-alias': '7' };
const EARLIER_ERROR = { 'errored-function': 'p1Earlier', 'error-message': 'earlier error', timestamp: '2026-12-01T00:00:00.000Z' };
const STALE_FUNCTION = { name: 'p1Stale', task: 'administrative', parameter: [] };
const STALE_DEVICE = { 'mount-name': 'stale-device', 'device-model': 'AGS20' };

function emptyStorage() {
  return { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] };
}

// State after p1ManageFirmware and p1LoadEsAddresses, plus some stale objects
function loadInitialDatastores() {
  return {
    DomainController: {
      'es-address': [DC_ES_ADDRESS, MWDI_ES_ADDRESS], 'historical-error-list': [EARLIER_ERROR], 'function': [STALE_FUNCTION],
      'validation-sequence': [], 'pulser': [], 'to-do-code': [], 'to-do': [],
    },
    RunningDS: { ...emptyStorage(), device: [STALE_DEVICE] },
    CandidateDS: emptyStorage(),
    OperationalDS: emptyStorage(),
  };
}

function storedDomainController() {
  return require(SEED_PATH)['domain-controller'];
}

let run;
let connector;
let DatastoreConnector;
let DatastoreName;
let DomainControllerObjectType;
let StorageObjectType;
let p1LoadParameters;
let Client;
let esErrors;
let esGet;
let esClose;

beforeEach(async () => {
  jest.resetModules();
  ({ DatastoreConnector, DatastoreName, DomainControllerObjectType, StorageObjectType } = require('@openbackhaul/datastore-connector'));
  ({ run: p1LoadParameters } = require('mw-sdn-p1-load-parameters'));
  ({ Client, errors: esErrors } = require('@elastic/elasticsearch'));
  ({ run } = require('./P1CreateDcFromStartupDS'));
  connector = await DatastoreConnector.getInstance(loadInitialDatastores);

  esGet = jest.fn().mockResolvedValue({
    body: { _index: '23', _id: 'domain-controller', found: true, _source: { 'domain-controller': storedDomainController() } },
  });
  esClose = jest.fn().mockResolvedValue();
  Client.mockImplementation(() => ({ get: esGet, close: esClose }));
});

const selectAll = (datastore, objectType) => connector.select(datastore, objectType, {});
const historicalErrors = () => selectAll(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError);
const functionNames = async () =>
  (await selectAll(DatastoreName.DomainController, DomainControllerObjectType.Function)).map(entry => entry.name);

function responseError(statusCode) {
  return new esErrors.ResponseError({ body: {}, statusCode, headers: {}, warnings: null, meta: {} });
}

describe('p1CreateDcFromStartupDS', () => {
  describe('success', () => {
    test('replaces the DomainController by the stored one', async () => {
      await expect(run()).resolves.toBe('ok');

      const stored = storedDomainController();
      for (const objectType of Object.values(DomainControllerObjectType)) {
        if (objectType === DomainControllerObjectType.EsAddress) {
          continue;
        }
        expect(await selectAll(DatastoreName.DomainController, objectType)).toEqual(stored[objectType]);
      }
      expect(await functionNames()).not.toContain(STALE_FUNCTION.name);
      expect(await historicalErrors()).not.toContainEqual(EARLIER_ERROR);
    });

    test('replaces the RunningDS by the startup network-control-domain', async () => {
      await run();

      const startup = storedDomainController()['network-control-domain'].find(entry => entry.storage === 'startup');
      for (const objectType of Object.values(StorageObjectType)) {
        expect(await selectAll(DatastoreName.Running, objectType)).toEqual(startup[objectType]);
      }
    });

    test('keeps the es-address list loaded from the configFile', async () => {
      await run();

      expect(await selectAll(DatastoreName.DomainController, DomainControllerObjectType.EsAddress))
        .toEqual([DC_ES_ADDRESS, MWDI_ES_ADDRESS]);
    });

    test('reads the domain-controller document through the es-address of esName', async () => {
      await run();

      expect(p1LoadParameters).toHaveBeenCalledWith({ 'function-name': 'p1CreateDcFromStartupDS' });
      expect(Client).toHaveBeenCalledWith({ node: 'http://es.example:9200', auth: { apiKey: 'dc-api-key' } });
      expect(esGet).toHaveBeenCalledWith({ index: '23', id: 'domain-controller' });
      expect(esClose).toHaveBeenCalled();
    });

    test('releases the RunningDS lock', async () => {
      await run();

      const lockId = await connector.acquireLock(DatastoreName.Running);
      await connector.releaseLock(lockId);
    });
  });

  describe('p1LoadParameters fails', () => {
    test.each([
      ['configFile not found or not accessible', 'configFile not found or not accessible'],
      ['configFile is not valid JSON', 'configFile is not valid JSON'],
      ['configFile does not conform to the expected schema', 'configFile does not conform to the expected schema'],
      ['functionName not found in configFile', 'functionName not found in configFile'],
      ['unknown error occurred', 'unknown error occurred'],
    ])('answers the output error %p and records it for p1LoadParameters', async (loadParametersError, expected) => {
      p1LoadParameters.mockResolvedValue(loadParametersError);

      await expect(run()).rejects.toHaveProperty('message', expected);
      expect(await historicalErrors()).toContainEqual(expect.objectContaining({
        'errored-function': 'p1LoadParameters', 'error-message': expected,
      }));
      expect(Client).not.toHaveBeenCalled();
    });

    test('answers a function profile without esName as general processing error', async () => {
      const loadParameters = jest.requireActual('mw-sdn-p1-load-parameters').run;
      p1LoadParameters.mockImplementation(async request => {
        const result = await loadParameters(request);
        return { ...result, parameters: { ...result.parameters, parameter: [] } };
      });

      await expect(run()).rejects.toHaveProperty('message', 'general processing error');
      expect(Client).not.toHaveBeenCalled();
    });
  });

  describe('fails before reading ElasticSearch', () => {
    test('if the DomainController has no es-address for esName', async () => {
      await connector.delete(DatastoreName.DomainController, DomainControllerObjectType.EsAddress, DC_ES_ADDRESS['es-name']);

      await expect(run()).rejects.toThrow('ElasticSearchClient not found in DomainController');
      expect(await historicalErrors()).toContainEqual(expect.objectContaining({
        'errored-function': 'p1CreateDcFromStartupDS', 'error-message': 'ElasticSearchClient not found in DomainController',
      }));
      expect(Client).not.toHaveBeenCalled();
    });

    test.each(['not a url', 'ftp://es.example', ''])('if the url is %p', async url => {
      await connector.update(DatastoreName.DomainController, DomainControllerObjectType.EsAddress,
        DC_ES_ADDRESS['es-name'], { ...DC_ES_ADDRESS, url });

      await expect(run()).rejects.toThrow('dataStoreUrl invalid');
      expect(Client).not.toHaveBeenCalled();
    });
  });

  describe('reading ElasticSearch fails', () => {
    test('answers a missing document as DomainController data not found', async () => {
      esGet.mockRejectedValue(responseError(404));

      await expect(run()).rejects.toThrow('DomainController data not found in ElasticSearch');
      expect(esClose).toHaveBeenCalled();
    });

    test('answers a document without domain-controller as DomainController data not found', async () => {
      esGet.mockResolvedValue({ body: { _id: 'domain-controller', _source: {} } });

      await expect(run()).rejects.toThrow('DomainController data not found in ElasticSearch');
    });

    test.each([
      ['an error response', () => responseError(500)],
      ['a connection error', () => new esErrors.ConnectionError('connect ECONNREFUSED')],
    ])('answers %s as ElasticSearch read error', async (_, makeError) => {
      esGet.mockRejectedValue(makeError());

      await expect(run()).rejects.toThrow('ElasticSearch read error');
      expect(await historicalErrors()).toContainEqual(expect.objectContaining({
        'errored-function': 'p1CreateDcFromStartupDS', 'error-message': 'ElasticSearch read error',
      }));
    });
  });

  describe('leaves the datastores unchanged', () => {
    function storedDocumentWith(change) {
      const domainController = structuredClone(storedDomainController());
      change(domainController);
      esGet.mockResolvedValue({ body: { _id: 'domain-controller', _source: { 'domain-controller': domainController } } });
    }

    test.each([
      ['a list is missing', dc => { delete dc.pulser; }],
      ['an object lacks its key', dc => { delete dc.function[0].name; }],
      ['two objects have the same ID', dc => { dc.function.push({ ...dc.function[0] }); }],
      ['the startup network-control-domain is missing', dc => { dc['network-control-domain'] = []; }],
      ['a startup list is missing', dc => { delete dc['network-control-domain'][0].device; }],
    ])('if %s in the document', async (_, change) => {
      storedDocumentWith(change);

      await expect(run()).rejects.toThrow('general processing error');
      expect(await functionNames()).toEqual([STALE_FUNCTION.name]);
      expect(await selectAll(DatastoreName.Running, StorageObjectType.Device)).toEqual([STALE_DEVICE]);
    });

    test('if another change holds the RunningDS lock', async () => {
      const lockId = await connector.acquireLock(DatastoreName.Running);
      try {
        await expect(run()).rejects.toThrow('general processing error');
      } finally {
        await connector.releaseLock(lockId);
      }
      expect(await functionNames()).toEqual([STALE_FUNCTION.name]);
      expect(await selectAll(DatastoreName.Running, StorageObjectType.Device)).toEqual([STALE_DEVICE]);
    });
  });
});
