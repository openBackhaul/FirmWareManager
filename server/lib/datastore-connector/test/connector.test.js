'use strict';

// The public API on the initial data of the FirmWareManager, following the examples of the
// API specification. The connector is a singleton per process: the tests that change data
// use CandidateDS or come last, so that the reading tests see the initial data.

const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
  StorageObjectType,
  DatastoreLockedError,
  InvalidObjectTypeError
} = require('@openbackhaul/datastore-connector');

let connector;

before(async () => {
  connector = await DatastoreConnector.getInstance(async () => require('./fixtures/initial-datastores.json'));
});

test('select all', async () => {
  const devices = await connector.select(DatastoreName.Running, StorageObjectType.Device, {});

  assert.deepEqual(devices, [{
    'mount-name': 'radio-001',
    'device-model': 'ALC_42%',
    'last-update': '2026-10-29T00:00:00Z',
    'firmware-list': [{ name: 'HuaweiFirmware', version: '1.2.3', status: 'stand-by' }]
  }]);
});

test('equality and implicit AND', async () => {
  const where = version => ({ name: { eq: 'HuaweiFirmware' }, version: { eq: version } });

  const found = await connector.select(DatastoreName.Running, StorageObjectType.FirmwareResource, where('1.2.3'));
  const notFound = await connector.select(DatastoreName.Running, StorageObjectType.FirmwareResource, where('1.2.4'));

  assert.deepEqual(found.map(resource => resource['file-name']), ['radio-unit-1.2.3.bin']);
  assert.deepEqual(notFound, []);
});

test('OR', async () => {
  const functions = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Function, {
    or: [
      { task: { eq: 'measurement' } },
      { task: { eq: 'validation' } }
    ]
  });

  assert.deepEqual(functions.map(({ name }) => name), [
    'p1ExtractSeparatedAppToo',
    'p1ExtractSeparatedBootWebOduToo',
    'p1ExtractSeparatedNpuRauToo',
    'p1ExtractSingleFirmware',
    'p1ListUpdatedCcs',
    'p1MeasureDevice',
    'p1MeasureDomain',
    'p1MeasureFw',
    'p1MeasureHw',
    'p1ValidationManager'
  ]);
});

test('combined AND, OR and NOT', async () => {
  const pulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
    and: [
      { 'is-activated': { eq: true } },
      { or: [
        { 'period-length': { eq: 487 } },
        { 'period-length': { eq: 10831 } }
      ] },
      { not: { 'target-function': { eq: 'p1CreateDevices' } } }
    ]
  });

  assert.deepEqual(pulsers.map(pulser => pulser['target-function']), ['p1MeasureDomain']);
});

test('IN and numeric range', async () => {
  const pulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
    'target-function': {
      in: ['p1MeasureDomain', 'p1CreateDevices', 'p1TrimHistoricalErrorList']
    },
    'period-length': { gte: 487, lt: 11093 }
  });

  assert.deepEqual(pulsers.map(pulser => pulser['target-function']), ['p1MeasureDomain', 'p1CreateDevices']);
});

test('nested JSON field', async () => {
  const where = version => ({ 'firmware-list.0.version': { eq: version } });

  const found = await connector.select(DatastoreName.Running, StorageObjectType.Device, where('1.2.3'));
  const notFound = await connector.select(DatastoreName.Running, StorageObjectType.Device, where('9.9.9'));

  assert.deepEqual(found.map(device => device['mount-name']), ['radio-001']);
  assert.deepEqual(notFound, []);
});

test('array membership', async () => {
  const models = await connector.select(DatastoreName.Running, StorageObjectType.DeviceModel, {
    approval: { contains: 'HuaweiFirmware,1.2.3' }
  });

  assert.deepEqual(models.map(({ name }) => name), ['ALC_42%']);
});

test('explicit null and missing field', async () => {
  const select = where => connector.select(DatastoreName.Running, StorageObjectType.Device, where);

  assert.deepEqual(await select({ 'last-update': { eq: null } }), []);
  assert.deepEqual(await select({ 'last-update': { exists: false } }), []);
  assert.equal((await select({ 'last-update': { exists: true } })).length, 1);
});

test('an object type of another datastore is rejected', async () => {
  await assert.rejects(
    connector.select(DatastoreName.Running, DomainControllerObjectType.Function, {}),
    InvalidObjectTypeError);
});

test('insert, update, delete and copyDatastore', async () => {
  const server = { label: 'test-server', 'user-name': 'user', password: 'secret', 'ssh-key': 'key' };
  const selectServers = datastore => connector.select(datastore, StorageObjectType.Server, {});

  assert.equal(await connector.insert(DatastoreName.Candidate, StorageObjectType.Server, 'test-server', server), true);
  assert.equal(await connector.insert(DatastoreName.Candidate, StorageObjectType.Server, 'test-server', server), false);
  assert.deepEqual(await selectServers(DatastoreName.Candidate), [server]);

  const changed = { ...server, 'user-name': 'other-user' };
  assert.equal(await connector.update(DatastoreName.Candidate, StorageObjectType.Server, 'test-server', changed), true);
  assert.deepEqual(await selectServers(DatastoreName.Candidate), [changed]);

  assert.equal(await connector.copyDatastore(DatastoreName.Running, DatastoreName.Candidate), true);
  assert.deepEqual(await selectServers(DatastoreName.Candidate), await selectServers(DatastoreName.Running));
  assert.equal((await connector.select(DatastoreName.Candidate, StorageObjectType.Device, {})).length, 1);

  assert.equal(await connector.delete(DatastoreName.Candidate, StorageObjectType.Server, 'firmware-server'), true);
  assert.equal(await connector.delete(DatastoreName.Candidate, StorageObjectType.Server, 'firmware-server'), false);
  assert.deepEqual(await selectServers(DatastoreName.Candidate), []);
  assert.equal((await selectServers(DatastoreName.Running)).length, 1);
});

test('a sequence of updates under a lock', async () => {
  const approval = ['HuaweiFirmware,1.2.3', 'HuaweiFirmware,1.2.4'];
  const selectModels = () => connector.select(
    DatastoreName.Running, StorageObjectType.DeviceModel, { name: { eq: 'ALC_42%' } });

  const lockId = await connector.acquireLock(DatastoreName.Running);
  try {
    // Reading does not need the lock ID
    const models = await selectModels();
    assert.equal(models.length, 1);
    for (const model of models) {
      await assert.rejects(
        connector.update(DatastoreName.Running, StorageObjectType.DeviceModel, model.name, { ...model, approval }),
        DatastoreLockedError);
      assert.equal(
        await connector.update(DatastoreName.Running, StorageObjectType.DeviceModel, model.name, { ...model, approval }, lockId),
        true);
    }
  } finally {
    assert.equal(await connector.releaseLock(lockId), true);
  }

  assert.deepEqual((await selectModels())[0].approval, approval);
  // The lock is gone: writing works without lock ID again
  const [model] = await selectModels();
  assert.equal(await connector.update(DatastoreName.Running, StorageObjectType.DeviceModel, model.name, model), true);
});
