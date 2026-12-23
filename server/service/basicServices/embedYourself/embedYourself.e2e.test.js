'use strict';

// From embedYourself down to the datastores, with the real p1ManageFirmware, p1LoadParameters (server/database/config.json),
// p1LoadEsAddresses, p1ResolveEsAddress, p1CreateDcFromStartupDS and datastore-connector.
// Only the generic embedYourself of the ApplicationPattern, the ElasticSearch client and p1Pulser are mocked.

const path = require('path');

jest.mock('onf-core-model-ap-bs/basicServices/BasicServicesService', () => ({
  embedYourself: jest.fn(),
}));
// spy only, to await the start that embedYourself does not wait for
jest.mock('mw-sdn-p1-manage-firmware', () => {
  const { run } = jest.requireActual('mw-sdn-p1-manage-firmware');
  return { run: jest.fn(run) };
});
// p1Pulser is endless and would invoke the target functions of the pulsers
jest.mock('mw-sdn-p1-pulser', () => ({ run: jest.fn() }));
jest.mock('@elastic/elasticsearch', () => ({ ...jest.requireActual('@elastic/elasticsearch'), Client: jest.fn() }));
jest.mock('@openbackhaul/logging-service', () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  return { getLogger: () => logger };
});

const SEED_PATH = path.resolve(__dirname, '../../../../spec/InformationStructure/initialData/domain-controller.json');
const INITIAL_DATASTORES = require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json');
const ARGUMENTS = [{ 'registry-office-application': 'RegistryOffice' }, 'user', 'originator', 'xCorrelator', 'traceIndicator', 'customerJourney', '/v1/embed-yourself'];
const FROM_STARTUP_DS = 'from-startup-ds';

const flushPromises = () => new Promise(resolve => setImmediate(resolve));

// Differs from the json p1ManageFirmware starts with, to see what ElasticSearch replaced.
// es-address must stay as loaded from the configFile.
function storedDomainController() {
  const domainController = JSON.parse(JSON.stringify(require(SEED_PATH)['domain-controller']));
  domainController['es-address'] = domainController['es-address'].map(entry => ({ ...entry, url: `http://${FROM_STARTUP_DS}:9200` }));
  domainController.pulser = domainController.pulser.map(entry => ({ ...entry, 'period-length': 60 }));
  const startup = domainController['network-control-domain'].find(entry => entry.storage === 'startup');
  startup.device = startup.device.map(entry => ({ ...entry, 'mount-name': `${entry['mount-name']}-${FROM_STARTUP_DS}` }));
  return domainController;
}

let embedYourself;
let p1ManageFirmware;
let DatastoreConnector;
let DatastoreName;
let DomainControllerObjectType;
let StorageObjectType;
let Client;
let esGet;
let logger;

beforeEach(() => {
  jest.resetModules();
  require('onf-core-model-ap-bs/basicServices/BasicServicesService').embedYourself.mockResolvedValue(undefined);
  ({ run: p1ManageFirmware } = require('mw-sdn-p1-manage-firmware'));
  ({ DatastoreConnector, DatastoreName, DomainControllerObjectType, StorageObjectType } = require('@openbackhaul/datastore-connector'));
  ({ Client } = require('@elastic/elasticsearch'));
  logger = require('@openbackhaul/logging-service').getLogger();
  ({ embedYourself } = require('./embedYourself'));

  esGet = jest.fn().mockResolvedValue({
    body: { _index: '23', _id: 'domain-controller', found: true, _source: { 'domain-controller': storedDomainController() } },
  });
  Client.mockImplementation(() => ({ get: esGet, close: jest.fn().mockResolvedValue() }));
});

const firmwareManagement = () => p1ManageFirmware.mock.results[0].value;

async function select(datastore, objectType) {
  const connector = await DatastoreConnector.getInstance();
  return connector.select(datastore, objectType, {});
}

describe('embedYourself, end to end', () => {
  test('loads the ES addresses from the configFile and the DomainController from ElasticSearch', async () => {
    await expect(embedYourself(...ARGUMENTS)).resolves.toBeUndefined();
    await flushPromises();
    await expect(firmwareManagement()).resolves.toBeUndefined();

    const esAddresses = await select(DatastoreName.DomainController, DomainControllerObjectType.EsAddress);
    expect(esAddresses.map(entry => entry['es-name']).sort()).toEqual(['domainControllerEsClient', 'mwdiEsClient']);
    expect(esAddresses.map(entry => entry.url)).not.toContain(`http://${FROM_STARTUP_DS}:9200`);

    const domainControllerEsAddress = esAddresses.find(entry => entry['es-name'] === 'domainControllerEsClient');
    expect(Client).toHaveBeenCalledWith(expect.objectContaining({ node: domainControllerEsAddress.url }));
    expect(esGet).toHaveBeenCalledWith({ index: '23', id: 'domain-controller' });

    const stored = storedDomainController();
    const startup = stored['network-control-domain'].find(entry => entry.storage === 'startup');
    expect(await select(DatastoreName.DomainController, DomainControllerObjectType.Function)).toHaveLength(stored.function.length);
    expect(await select(DatastoreName.DomainController, DomainControllerObjectType.Pulser)).toEqual(stored.pulser);
    for (const objectType of Object.values(StorageObjectType)) {
      expect(await select(DatastoreName.Running, objectType)).toEqual(startup[objectType]);
      expect(await select(DatastoreName.Candidate, objectType)).toEqual(INITIAL_DATASTORES.CandidateDS[objectType]);
      expect(await select(DatastoreName.Operational, objectType)).toEqual(INITIAL_DATASTORES.OperationalDS[objectType]);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  test('answers the embedding, but stops firmware management if ElasticSearch cannot be read', async () => {
    esGet.mockRejectedValue(new Error('connect ECONNREFUSED'));

    await expect(embedYourself(...ARGUMENTS)).resolves.toBeUndefined();
    await flushPromises();
    await expect(firmwareManagement()).rejects.toThrow('Firmware management stopped');
    await flushPromises();

    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('embedYourself: p1ManageFirmware stopped'));
    expect(await select(DatastoreName.DomainController, DomainControllerObjectType.EsAddress)).toHaveLength(2);
    expect(await select(DatastoreName.Running, StorageObjectType.Device)).toEqual(INITIAL_DATASTORES.RunningDS.device);
  });
});
