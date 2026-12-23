'use strict';

jest.mock('@openbackhaul/logging-service', () => {
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() };
  return { getLogger: () => logger };
});

function emptyStorage() {
  return { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] };
}

function loadTestDatastores() {
  return {
    DomainController: {
      'es-address': [], 'historical-error-list': [], 'function': [], 'validation-sequence': [],
      'pulser': [], 'to-do-code': [], 'to-do': []
    },
    RunningDS: {
      ...emptyStorage(),
      'device-model': [{ 'name': 'AGS20', 'default-device-group': 'AGS20' }],
      'device-group': [{ 'label': 'AGS20', 'device-model': 'AGS20', 'target-firmware-list': [], 'device': [] }]
    },
    CandidateDS: emptyStorage(),
    OperationalDS: emptyStorage()
  };
}

let createDeviceGroup;
let connector;
let DatastoreName;
let StorageObjectType;
let DatastoreLockedError;
let logger;

beforeEach(async () => {
  // fresh connector per test
  jest.resetModules();
  let DatastoreConnector;
  ({ DatastoreConnector, DatastoreName, StorageObjectType, DatastoreLockedError } = require('@openbackhaul/datastore-connector'));
  connector = await DatastoreConnector.getInstance(loadTestDatastores);
  logger = require('@openbackhaul/logging-service').getLogger();
  ({ createDeviceGroup } = require('./createDeviceGroup'));
});

const selectGroup = (datastore, label) =>
  connector.select(datastore, StorageObjectType.DeviceGroup, { label: { eq: label } });

const FUTURE = '2099-01-01T00:00:00Z';

describe('createDeviceGroup', () => {
  test('creates the DeviceGroup in the RunningDS', async () => {
    await expect(createDeviceGroup({ 'device-group-label': 'G1', 'device-model-name': 'AGS20' })).resolves.toBeUndefined();
    expect(await selectGroup(DatastoreName.Running, 'G1')).toEqual([
      { 'label': 'G1', 'device-model': 'AGS20', 'target-firmware-list': [], 'device': [] }
    ]);
  });

  test('stores purge-date if given', async () => {
    await createDeviceGroup({ 'device-group-label': 'G1', 'device-model-name': 'AGS20', 'purge-date': FUTURE });
    const [group] = await selectGroup(DatastoreName.Running, 'G1');
    expect(group['purge-date']).toBe(FUTURE);
  });

  test('answers 409 if the DeviceGroup exists', async () => {
    await expect(createDeviceGroup({ 'device-group-label': 'AGS20', 'device-model-name': 'AGS20' }))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  test('answers 404 if the DeviceModel does not exist', async () => {
    await expect(createDeviceGroup({ 'device-group-label': 'G1', 'device-model-name': 'unknown' }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await selectGroup(DatastoreName.Running, 'G1')).toEqual([]);
  });

  test('answers 422 if purge-date is in the past', async () => {
    await expect(createDeviceGroup({
      'device-group-label': 'G1', 'device-model-name': 'AGS20', 'purge-date': '2000-01-01T00:00:00Z'
    })).rejects.toMatchObject({ statusCode: 422 });
    expect(await selectGroup(DatastoreName.Running, 'G1')).toEqual([]);
  });

  test('answers 400 if a required field is empty', async () => {
    await expect(createDeviceGroup({ 'device-group-label': ' ', 'device-model-name': 'AGS20' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(createDeviceGroup({ 'device-group-label': 'G1' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(logger.error).toHaveBeenCalledWith('createDeviceGroup: device-group-label must not be empty');
    expect(logger.error).toHaveBeenCalledWith('createDeviceGroup: device-model-name must not be empty');
  });

  test('logs an HTTP error only once', async () => {
    await expect(createDeviceGroup({ 'device-group-label': 'G1', 'device-model-name': 'unknown' }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  test('releases both locks', async () => {
    await createDeviceGroup({ 'device-group-label': 'G1', 'device-model-name': 'AGS20' });
    await expect(createDeviceGroup({ 'device-group-label': 'AGS20', 'device-model-name': 'AGS20' }))
      .rejects.toMatchObject({ statusCode: 409 });
    const runningLock = await connector.acquireLock(DatastoreName.Running);
    const candidateLock = await connector.acquireLock(DatastoreName.Candidate);
    await connector.releaseLock(candidateLock);
    await connector.releaseLock(runningLock);
  });

  test('rejects without changes if the RunningDS is locked', async () => {
    const lock = await connector.acquireLock(DatastoreName.Running);
    const result = createDeviceGroup({ 'device-group-label': 'G1', 'device-model-name': 'AGS20' });
    await expect(result).rejects.toBeInstanceOf(DatastoreLockedError);
    await connector.releaseLock(lock);
    expect(await selectGroup(DatastoreName.Running, 'G1')).toEqual([]);
    // the controller answers a generic 500, so the cause has to be in the log
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(DatastoreLockedError) }),
      expect.stringContaining('createDeviceGroup: unexpected error'));
  });
});
