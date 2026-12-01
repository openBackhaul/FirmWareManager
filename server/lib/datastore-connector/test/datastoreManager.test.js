'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { inspect } = require('node:util');

const { DatastoreName, DomainControllerObjectType, StorageObjectType } = require('../src/constants.js');
const {
  DatastoreValidationError,
  InvalidDatastoreError,
  InvalidObjectTypeError,
  InvalidObjectIdError,
  InvalidObjectError,
  InvalidQueryError,
  InvalidLockError,
  DatastoreLockedError,
  UnsupportedCopyError,
  PersistenceError
} = require('../src/errors.js');
const { DatastoreManager } = require('../src/internal/datastoreManager.js');
const { compileWhere } = require('../src/internal/queryEngine.js');

const fixture = require('./fixtures/initial-datastores.json');

const { DomainController, Running, Candidate, Operational } = DatastoreName;
const { EsAddress, HistoricalError, ValidationSequence, Pulser, ToDoCode, ToDo } = DomainControllerObjectType;
const { Server, FirmwareResource, DeviceGroup, Device, DeviceModel } = StorageObjectType;

function initialDatastores() {
  return structuredClone(fixture);
}

function createManager(persistence) {
  return new DatastoreManager(initialDatastores(), persistence);
}

function server(label, userName = 'user') {
  return { label, 'user-name': userName, password: 'secret', 'ssh-key': 'key' };
}

function device(mountName, deviceModel) {
  return {
    'mount-name': mountName,
    'device-model': deviceModel,
    'last-update': '2026-11-26T00:00:00Z',
    'firmware-list': [{ name: 'HuaweiFirmware', version: '1.2.3', status: 'active' }]
  };
}

function firmwareResource(name, version) {
  return { name, version, server: 'firmware-server', 'source-uri': 'sftp://127.0.0.1/releases/', 'file-name': `${name}.bin` };
}

/** All objects of all datastores, to compare the state before and after an operation. */
async function contentsOf(manager) {
  const contents = {};
  for (const datastore of Object.values(DatastoreName)) {
    contents[datastore] = {};
    const objectTypes = datastore === DomainController ? DomainControllerObjectType : StorageObjectType;
    for (const objectType of Object.values(objectTypes)) {
      contents[datastore][objectType] = await manager.select(datastore, objectType, {});
    }
  }
  return contents;
}

/** Persistence that records the changes and can be made to wait or to fail. */
class StubPersistence {
  changes = [];
  gate = Promise.resolve();
  failure;

  async commit(change) {
    this.changes.push(change);
    await this.gate;
    if (this.failure) {
      throw this.failure;
    }
  }
}

function deferred() {
  let resolve;
  const promise = new Promise(resolvePromise => { resolve = resolvePromise; });
  return { promise, resolve };
}

/** Lets everything that can run without further input run. */
function settle() {
  return new Promise(resolve => setImmediate(resolve));
}

// ---------------------------------------------------------------- initial data

test('the initial objects are available unchanged and in their order', async () => {
  const contents = await contentsOf(createManager());

  for (const [datastore, collections] of Object.entries(contents)) {
    for (const [objectType, objects] of Object.entries(collections)) {
      assert.deepEqual(objects, fixture[datastore][objectType], `${datastore} ${objectType}`);
    }
  }
  assert.equal(contents[DomainController].function.length, 23);
  assert.deepEqual(contents[Candidate].device, []);
});

test('invalid initial data is rejected', () => {
  const assertInvalid = (change, message) => {
    const datastores = initialDatastores();
    change(datastores);
    assert.throws(() => new DatastoreManager(datastores), { name: 'DatastoreValidationError', message });
  };

  for (const datastores of [undefined, null, [], 'RunningDS']) {
    assert.throws(() => new DatastoreManager(datastores), DatastoreValidationError);
  }
  assertInvalid(datastores => { delete datastores.CandidateDS; }, 'Missing initial datastore: CandidateDS');
  assertInvalid(datastores => { datastores.RunningDS = null; }, 'Initial RunningDS must be an object');
  assertInvalid(datastores => { datastores.RunningDS = []; }, 'Initial RunningDS must be an object');
  // collections
  assertInvalid(datastores => { delete datastores.RunningDS.device; }, 'Initial RunningDS: device is missing or is not an array');
  assertInvalid(datastores => { datastores.DomainController.pulser = {}; }, 'Initial DomainController: pulser is missing or is not an array');
  // objects and their key fields
  const noObject = 'Initial RunningDS: server[1] must be an object with the key field(s) label';
  assertInvalid(datastores => { datastores.RunningDS.server.push('firmware-server'); }, noObject);
  assertInvalid(datastores => { datastores.RunningDS.server.push(null); }, noObject);
  assertInvalid(datastores => { datastores.RunningDS.server.push([server('backup-server')]); }, noObject);
  assertInvalid(datastores => { datastores.RunningDS.server.push({ 'user-name': 'user' }); }, noObject);
  assertInvalid(datastores => { datastores.RunningDS.server.push({ label: '' }); }, noObject);
  assertInvalid(datastores => { datastores.RunningDS.server.push({ label: true }); }, noObject);
  assertInvalid(datastores => { datastores.RunningDS.server.push({ label: ['backup-server'] }); }, noObject);
  assertInvalid(
    datastores => { datastores.OperationalDS['firmware-resource'].push({ name: 'HuaweiFirmware' }); },
    'Initial OperationalDS: firmware-resource[0] must be an object with the key field(s) name, version');
  // unique IDs
  assertInvalid(
    datastores => { datastores.RunningDS.server.push(server('firmware-server')); },
    'Initial RunningDS: server[1] repeats the object ID firmware-server');
  assertInvalid(
    datastores => { datastores.RunningDS['firmware-resource'].push(firmwareResource('HuaweiFirmware', '1.2.3')); },
    'Initial RunningDS: firmware-resource[1] repeats the object ID HuaweiFirmware,1.2.3');
  // JSON only
  assertInvalid(
    datastores => { datastores.RunningDS.device[0]['firmware-list'][0].version = undefined; },
    'Initial RunningDS: device[0].firmware-list[0].version is of type undefined, which is not a JSON value');
  assertInvalid(
    datastores => { datastores.RunningDS.device[0]['last-update'] = new Date(); },
    'Initial RunningDS: device[0].last-update is neither a plain object nor an array');
  assertInvalid(
    datastores => { datastores.RunningDS.device = new Array(1); },
    'Initial RunningDS: device[0] is of type undefined, which is not a JSON value');
});

test('properties of a snapshot that are no object collection are not part of the datastore', async () => {
  assert.ok(Array.isArray(fixture.DomainController['network-control-domain']));
  assert.equal(fixture.RunningDS.storage, 'running');
  const manager = createManager();

  await assert.rejects(manager.select(DomainController, 'network-control-domain', {}), InvalidObjectTypeError);
  await assert.rejects(manager.select(Running, 'storage', {}), InvalidObjectTypeError);
});

test('the manager keeps its own copy of the initial data', async () => {
  const datastores = initialDatastores();
  const manager = new DatastoreManager(datastores);

  datastores.RunningDS.device[0]['device-model'] = 'changed';
  datastores.RunningDS.device.push(device('radio-002', 'AGS20'));

  assert.deepEqual(await manager.select(Running, Device, {}), fixture.RunningDS.device);
});

test('the object IDs follow the key fields of the data model', async () => {
  const datastores = initialDatastores();
  datastores.DomainController['validation-sequence'].push({ 'trigger-function': 'createDeviceGroup', sequence: [] });
  datastores.DomainController['to-do-code'].push({ 'to-do-code': 600, description: 'firmware differs', sequence: [] });
  datastores.DomainController['to-do'].push({ 'affected-device': 'radio-001', 'to-do-code': ['600'] });
  const manager = new DatastoreManager(datastores);

  const objectIds = [
    [DomainController, EsAddress, 'mwdiEsClient'],
    [DomainController, HistoricalError, 'p1MeasureDomain,general processing error,2026-10-28T14:30:00Z'],
    [DomainController, DomainControllerObjectType.Function, 'p1MeasureDomain'],
    [DomainController, ValidationSequence, 'createDeviceGroup'],
    [DomainController, Pulser, 'p1MeasureDomain'],
    [DomainController, ToDoCode, '600'],
    [DomainController, ToDo, 'radio-001'],
    [Running, Server, 'firmware-server'],
    [Running, FirmwareResource, 'HuaweiFirmware,1.2.3'],
    [Running, DeviceGroup, 'ALC_42%'],
    [Running, Device, 'radio-001'],
    [Running, DeviceModel, 'ALC_42%']
  ];
  for (const [datastore, objectType, objectId] of objectIds) {
    assert.equal(await manager.delete(datastore, objectType, objectId), true, `${datastore} ${objectType}`);
    assert.equal(await manager.delete(datastore, objectType, objectId), false, `${datastore} ${objectType}`);
  }
});

// ---------------------------------------------------------------- arguments

test('unknown datastores are rejected', async () => {
  const manager = createManager();

  for (const datastore of [undefined, null, 'runningds', 'StartupDS', 'toString', 7, {}, [Running]]) {
    const label = inspect(datastore);
    await assert.rejects(manager.select(datastore, Server, {}), InvalidDatastoreError, label);
    await assert.rejects(manager.insert(datastore, Server, 'a', server('a')), InvalidDatastoreError, label);
    await assert.rejects(manager.update(datastore, Server, 'a', server('a')), InvalidDatastoreError, label);
    await assert.rejects(manager.delete(datastore, Server, 'a'), InvalidDatastoreError, label);
    await assert.rejects(manager.acquireLock(datastore), InvalidDatastoreError, label);
    await assert.rejects(manager.copyDatastore(datastore, Candidate), InvalidDatastoreError, label);
    await assert.rejects(manager.copyDatastore(Running, datastore), InvalidDatastoreError, label);
  }
});

test('object types that do not belong to the datastore are rejected', async () => {
  const manager = createManager();
  const invalid = [
    [Running, DomainControllerObjectType.Function],
    [Candidate, Pulser],
    [Operational, EsAddress],
    [DomainController, Device],
    [DomainController, Server],
    [Running, 'devices'],
    [Running, 'Device'],
    [Running, 'constructor'],
    [Running, undefined],
    [Running, null],
    [Running, [Device]]
  ];

  for (const [datastore, objectType] of invalid) {
    const label = `${datastore} ${inspect(objectType)}`;
    await assert.rejects(manager.select(datastore, objectType, {}), InvalidObjectTypeError, label);
    await assert.rejects(manager.insert(datastore, objectType, 'a', server('a')), InvalidObjectTypeError, label);
    await assert.rejects(manager.update(datastore, objectType, 'a', server('a')), InvalidObjectTypeError, label);
    await assert.rejects(manager.delete(datastore, objectType, 'a'), InvalidObjectTypeError, label);
  }
});

test('invalid object IDs are rejected', async () => {
  const manager = createManager();

  for (const objectId of [undefined, null, '', 7, ['firmware-server'], { label: 'firmware-server' }]) {
    const label = inspect(objectId);
    await assert.rejects(manager.insert(Running, Server, objectId, server('firmware-server')), InvalidObjectIdError, label);
    await assert.rejects(manager.update(Running, Server, objectId, server('firmware-server')), InvalidObjectIdError, label);
    await assert.rejects(manager.delete(Running, Server, objectId), InvalidObjectIdError, label);
  }
});

test('objects that are no JSON objects are rejected', async () => {
  const manager = createManager();
  const circular = server('backup-server');
  circular.self = circular;
  const invalid = [
    undefined,
    null,
    'backup-server',
    [server('backup-server')],
    new Map([['label', 'backup-server']]),
    circular,
    { ...server('backup-server'), port: undefined },
    { ...server('backup-server'), port: NaN },
    { ...server('backup-server'), port: 10n },
    { ...server('backup-server'), created: new Date() },
    { ...server('backup-server'), connect: () => true },
    { ...server('backup-server'), ports: new Array(2) }
  ];

  for (const object of invalid) {
    await assert.rejects(manager.insert(Running, Server, 'backup-server', object), InvalidObjectError, inspect(object));
  }
  await assert.rejects(
    manager.update(Running, Server, 'firmware-server', { ...server('firmware-server'), nested: { list: ['a', undefined] } }),
    { name: 'InvalidObjectError', message: 'object.nested.list[1] is of type undefined, which is not a JSON value' });
  assert.deepEqual(await manager.select(Running, Server, {}), fixture.RunningDS.server);
});

test('the key fields of an object have to agree with the object ID', async () => {
  const manager = createManager();

  await assert.rejects(manager.insert(Running, Server, 'server-a', server('server-b')), InvalidObjectError);
  await assert.rejects(manager.insert(Running, Server, 'server-a', { 'user-name': 'user' }), InvalidObjectError);
  await assert.rejects(manager.update(Running, Server, 'firmware-server', server('renamed-server')), InvalidObjectError);

  // an ID built from two fields
  const resource = firmwareResource('SiaeFirmware', '2.0');
  await assert.rejects(manager.insert(Running, FirmwareResource, 'SiaeFirmware', resource), InvalidObjectError);
  await assert.rejects(manager.insert(Running, FirmwareResource, '2.0,SiaeFirmware', resource), InvalidObjectError);
  assert.equal(await manager.insert(Running, FirmwareResource, 'SiaeFirmware,2.0', resource), true);

  // an ID field holding a number
  const toDoCode = { 'to-do-code': 600, description: 'firmware differs', sequence: [] };
  await assert.rejects(manager.insert(DomainController, ToDoCode, '601', toDoCode), InvalidObjectError);
  assert.equal(await manager.insert(DomainController, ToDoCode, '600', toDoCode), true);

  // historical errors are identified by their complete content
  const error = { 'errored-function': 'p1Pulser', 'error-message': 'general processing error', timestamp: '2026-11-26T10:00:00Z' };
  const errorId = 'p1Pulser,general processing error,2026-11-26T10:00:00Z';
  await assert.rejects(manager.insert(DomainController, HistoricalError, 'p1Pulser', error), InvalidObjectError);
  assert.equal(await manager.insert(DomainController, HistoricalError, errorId, error), true);
  assert.equal(await manager.insert(DomainController, HistoricalError, errorId, error), false);
  assert.equal((await manager.select(DomainController, HistoricalError, {})).length, 2);
});

// ---------------------------------------------------------------- select, insert, update, delete

test('a malformed WHERE clause is rejected even if there is nothing to select from', async () => {
  const manager = createManager();

  await assert.rejects(manager.select(Candidate, Device, { 'mount-name': { like: 'radio%' } }), InvalidQueryError);
  await assert.rejects(manager.select(Candidate, Device, undefined), InvalidQueryError);
  await assert.rejects(manager.select(Candidate, Device, { 'mount-name': 'radio-001' }), InvalidQueryError);
});

test('insert creates an object and refuses an existing ID', async () => {
  const manager = createManager();

  assert.equal(await manager.insert(Running, Server, 'backup-server', server('backup-server')), true);
  assert.equal(await manager.insert(Running, Server, 'backup-server', server('backup-server', 'other-user')), false);

  assert.deepEqual(await manager.select(Running, Server, {}), [fixture.RunningDS.server[0], server('backup-server')]);
});

test('object IDs are scoped to the datastore and the object type', async () => {
  const manager = createManager();
  const model = { name: 'ALC_42%', approval: [], 'default-device-group': 'ALC_42%' };

  // ALC_42% is a device model and a device group in RunningDS
  assert.equal(await manager.insert(Running, DeviceModel, 'ALC_42%', model), false);
  assert.equal(await manager.insert(Candidate, DeviceModel, 'ALC_42%', model), true);
  assert.equal(await manager.delete(Running, DeviceGroup, 'ALC_42%'), true);

  assert.deepEqual(await manager.select(Running, DeviceModel, {}), fixture.RunningDS['device-model']);
  assert.deepEqual(await manager.select(Candidate, DeviceModel, {}), [model]);
  assert.deepEqual(await manager.select(Candidate, DeviceGroup, {}), []);
});

test('update replaces the complete object and keeps its position', async () => {
  const manager = createManager();
  await manager.insert(Running, Server, 'backup-server', server('backup-server'));
  const replacement = { label: 'firmware-server', 'user-name': 'new-user' };

  assert.equal(await manager.update(Running, Server, 'firmware-server', replacement), true);

  assert.deepEqual(await manager.select(Running, Server, {}), [replacement, server('backup-server')]);
});

test('update does not create a missing object', async () => {
  const manager = createManager();

  assert.equal(await manager.update(Candidate, Server, 'backup-server', server('backup-server')), false);

  assert.deepEqual(await manager.select(Candidate, Server, {}), []);
});

test('delete removes an object', async () => {
  const manager = createManager();
  await manager.insert(Running, Server, 'backup-server', server('backup-server'));

  assert.equal(await manager.delete(Running, Server, 'firmware-server'), true);
  assert.equal(await manager.delete(Running, Server, 'firmware-server'), false);
  assert.deepEqual(await manager.select(Running, Server, {}), [server('backup-server')]);

  // the ID is free again; the new object comes last
  assert.equal(await manager.insert(Running, Server, 'firmware-server', server('firmware-server')), true);
  assert.deepEqual(await manager.select(Running, Server, {}), [server('backup-server'), server('firmware-server')]);
});

test('the manager stores copies and returns copies', async () => {
  const manager = createManager();
  const selectDevice = () => manager.select(Running, Device, { 'mount-name': { eq: 'radio-002' } });

  const inserted = device('radio-002', 'AGS20');
  const insertion = manager.insert(Running, Device, 'radio-002', inserted);
  inserted['firmware-list'][0].version = 'changed while the insert is pending';
  await insertion;
  inserted['device-model'] = 'changed after the insert';
  assert.deepEqual(await selectDevice(), [device('radio-002', 'AGS20')]);

  const updated = device('radio-002', 'ALFO80');
  await manager.update(Running, Device, 'radio-002', updated);
  updated['firmware-list'].length = 0;
  assert.deepEqual(await selectDevice(), [device('radio-002', 'ALFO80')]);

  const [selected] = await selectDevice();
  selected['device-model'] = 'changed in the result';
  selected['firmware-list'][0].status = 'changed in the result';
  assert.deepEqual(await selectDevice(), [device('radio-002', 'ALFO80')]);
  assert.notEqual((await selectDevice())[0], (await selectDevice())[0]);
});

// ---------------------------------------------------------------- indexes

test('the secondary indexes follow every change', async () => {
  const manager = createManager();
  const mountNames = async where => (await manager.select(Running, Device, where)).map(object => object['mount-name']);
  await manager.insert(Running, Device, 'radio-002', device('radio-002', 'AGS20'));
  await manager.insert(Running, Device, 'radio-003', device('radio-003', 'ALC_42%'));
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'ALC_42%' } }), ['radio-001', 'radio-003']);
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'AGS20' } }), ['radio-002']);

  await manager.update(Running, Device, 'radio-001', device('radio-001', 'AGS20'));
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'ALC_42%' } }), ['radio-003']);
  // in the order of the collection, although radio-001 joined this model last
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'AGS20' } }), ['radio-001', 'radio-002']);
  assert.deepEqual(await mountNames({ 'device-model': { in: ['ALC_42%', 'AGS20', 'ALC_42%'] } }), ['radio-001', 'radio-002', 'radio-003']);

  await manager.delete(Running, Device, 'radio-002');
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'AGS20' } }), ['radio-001']);
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'AGS20' }, 'last-update': { lt: '2026' } }), []);
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'unknown' } }), []);
});

test('conditions on the key fields select by object ID without loosening the comparison', async () => {
  const manager = createManager();
  for (const [name, version] of [['SiaeFirmware', '1'], ['SiaeFirmware', '2'], ['EricssonFirmware', '1']]) {
    await manager.insert(Running, FirmwareResource, `${name},${version}`, firmwareResource(name, version));
  }
  await manager.insert(DomainController, ToDoCode, '600', { 'to-do-code': 600, description: 'firmware differs', sequence: [] });
  const ids = async (datastore, objectType, where) =>
    (await manager.select(datastore, objectType, where)).map(object => object.name ? `${object.name},${object.version}` : object);

  assert.deepEqual(
    await ids(Running, FirmwareResource, { name: { eq: 'SiaeFirmware' }, version: { eq: '2' } }),
    ['SiaeFirmware,2']);
  assert.deepEqual(
    await ids(Running, FirmwareResource, { name: { eq: 'SiaeFirmware' } }),
    ['SiaeFirmware,1', 'SiaeFirmware,2']);
  assert.deepEqual(
    await ids(Running, FirmwareResource, { name: { in: ['EricssonFirmware', 'SiaeFirmware'] }, version: { eq: '1' } }),
    ['SiaeFirmware,1', 'EricssonFirmware,1']);
  assert.deepEqual(await ids(Running, FirmwareResource, { name: { eq: 'SiaeFirmware' }, version: { eq: 2 } }), []);
  assert.deepEqual(await ids(Running, FirmwareResource, { name: { eq: 'SiaeFirmware,2' } }), []);
  assert.deepEqual(await ids(Running, FirmwareResource, { name: { eq: null }, version: { eq: '1' } }), []);

  assert.equal((await manager.select(DomainController, ToDoCode, { 'to-do-code': { eq: 600 } })).length, 1);
  assert.equal((await manager.select(DomainController, ToDoCode, { 'to-do-code': { eq: '600' } })).length, 0);
  assert.equal((await manager.select(DomainController, ToDoCode, { 'to-do-code': { in: ['600', 600, 600] } })).length, 1);

  assert.equal((await manager.select(Running, Device, { 'mount-name': { in: ['radio-001', 'unknown', 'radio-001'] } })).length, 1);
  assert.equal((await manager.select(Running, Device, { 'mount-name': { in: [] } })).length, 0);
  assert.equal((await manager.select(Running, Device, { 'mount-name': { eq: null } })).length, 0);
});

/** Deterministic pseudo-random numbers in [0, 1). */
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Changes a collection at random and compares every select with a filter over all objects.
 * Both use the same compiled clause, so this checks the use of the indexes, not the clause.
 */
async function assertSelectsEqualScan({ objectType, objectIds, createObject, createWhere, rounds }) {
  const manager = createManager();
  let matches = 0;
  for (let round = 0; round < rounds; round++) {
    const objectId = objectIds.next();
    const change = objectIds.pick(['insert', 'insert', 'update', 'update', 'delete']);
    if (change === 'delete') {
      await manager.delete(Running, objectType, objectId);
    } else {
      await manager[change](Running, objectType, objectId, createObject(objectId));
    }

    const where = createWhere();
    const expected = (await manager.select(Running, objectType, {})).filter(compileWhere(where).matches);
    assert.deepEqual(await manager.select(Running, objectType, where), expected, inspect(where, { depth: null }));
    matches += expected.length;
  }
  // the comparison is only meaningful if the clauses match something
  assert.ok(matches > rounds, `only ${matches} matches in ${rounds} rounds`);
}

test('selects by key and indexed fields return the same as a scan of all devices', async () => {
  const random = createRandom(20261126);
  const pick = values => values[Math.floor(random() * values.length)];
  // values an index has to keep apart: null, a number and the string of that number
  const models = ['AGS20', 'ALFO80', 'ALCplus2e', '7', 7, null];
  // mount names are strings, a few are numbers
  const mountNames = Array.from({ length: 40 }, (unused, index) => (index % 8 === 0 ? 1000 + index : `radio-${index}`));
  const mountNameById = new Map(mountNames.map(mountName => [String(mountName), mountName]));

  await assertSelectsEqualScan({
    objectType: Device,
    rounds: 600,
    objectIds: { next: () => String(pick(mountNames)), pick },
    createObject: objectId => {
      const object = { 'mount-name': mountNameById.get(objectId), rank: Math.floor(random() * 100) };
      // undefined: no device-model at all; an array is not indexed
      const model = pick([...models, ...models, undefined, ['AGS20']]);
      if (model !== undefined) {
        object['device-model'] = model;
      }
      return object;
    },
    createWhere: () => pick([
      () => ({ 'mount-name': { eq: pick(mountNames) } }),
      () => ({ 'mount-name': { eq: String(pick(mountNames)) } }),
      () => ({ 'mount-name': { in: [pick(mountNames), 'unknown', pick(mountNames), pick(mountNames)] } }),
      () => ({ 'mount-name': { in: mountNames.slice(0, 20) }, rank: { lt: 50 } }),
      () => ({ 'device-model': { eq: pick(models) } }),
      () => ({ 'device-model': { in: [pick(models), pick(models), pick(models)] } }),
      () => ({ 'device-model': { in: [] } }),
      () => ({ 'device-model': { eq: pick(models) }, rank: { gte: 50 } }),
      () => ({ 'device-model': { eq: pick(models), ne: pick(models) } }),
      () => ({ 'device-model': { eq: pick(models) }, 'mount-name': { in: mountNames.slice(10, 30) } }),
      () => ({ and: [{ 'device-model': { in: [pick(models), pick(models)] } }, { not: { rank: { lt: 30 } } }] }),
      () => ({ or: [{ 'device-model': { eq: pick(models) } }, { 'mount-name': { eq: pick(mountNames) } }] }),
      () => ({ not: { 'device-model': { eq: pick(models) } } }),
      () => ({ 'device-model': { eq: ['AGS20'] } }),
      () => ({ 'device-model': { exists: false } })
    ])()
  });
});

test('selects by a composite key return the same as a scan of all firmware resources', async () => {
  const random = createRandom(4036);
  const pick = values => values[Math.floor(random() * values.length)];
  const names = ['SiaeFirmware', 'EricssonFirmware', 'HuaweiFirmware'];
  const versions = ['1', '2', '1.2.3', 3];
  const servers = ['firmware-server', 'backup-server', null];
  const objectIds = names.flatMap(name => versions.map(version => `${name},${version}`));
  const keyById = new Map(names.flatMap(name => versions.map(version => [`${name},${version}`, { name, version }])));

  await assertSelectsEqualScan({
    objectType: FirmwareResource,
    rounds: 400,
    objectIds: { next: () => pick(objectIds), pick },
    createObject: objectId => ({ ...keyById.get(objectId), server: pick(servers) }),
    createWhere: () => pick([
      () => ({ name: { eq: pick(names) }, version: { eq: pick(versions) } }),
      () => ({ name: { eq: pick(names) }, version: { eq: String(pick(versions)) } }),
      () => ({ name: { in: [pick(names), pick(names)] }, version: { eq: pick(versions) } }),
      () => ({ name: { eq: pick(names) }, version: { in: [pick(versions), pick(versions)] } }),
      () => ({ and: [{ name: { eq: pick(names) } }, { version: { eq: pick(versions) } }] }),
      () => ({ name: { eq: pick(names) } }),
      () => ({ version: { eq: pick(versions) } }),
      () => ({ server: { eq: pick(servers) } }),
      () => ({ server: { in: [pick(servers), pick(servers)] }, name: { eq: pick(names) } }),
      () => ({ name: { eq: pick(names) }, version: { eq: pick(versions) }, server: { eq: pick(servers) } })
    ])()
  });
});

// ---------------------------------------------------------------- locking

const lockedWrites = {
  insert: (manager, lockId) => manager.insert(Running, Server, 'backup-server', server('backup-server'), lockId),
  update: (manager, lockId) => manager.update(Running, Server, 'firmware-server', server('firmware-server', 'new-user'), lockId),
  delete: (manager, lockId) => manager.delete(Running, Server, 'firmware-server', lockId)
};

for (const [operation, write] of Object.entries(lockedWrites)) {
  test(`${operation} follows the locking rules`, async () => {
    const selectServers = manager => manager.select(Running, Server, {});
    const initialServers = fixture.RunningDS.server;

    // unlocked, no lock ID: executes
    assert.equal(await write(createManager()), true);
    assert.equal(await write(createManager(), null), true);

    // unlocked, lock ID given: invalid
    let manager = createManager();
    await assert.rejects(write(manager, 'no-lock'), InvalidLockError);
    const releasedLockId = await manager.acquireLock(Running);
    await manager.releaseLock(releasedLockId);
    await assert.rejects(write(manager, releasedLockId), InvalidLockError);
    assert.deepEqual(await selectServers(manager), initialServers);

    // locked, no lock ID: locked
    manager = createManager();
    const lockId = await manager.acquireLock(Running);
    const otherLockId = await manager.acquireLock(Candidate);
    await assert.rejects(write(manager), DatastoreLockedError);
    await assert.rejects(write(manager, null), DatastoreLockedError);

    // locked, lock ID unknown or of another datastore: invalid
    await assert.rejects(write(manager, 'no-lock'), InvalidLockError);
    await assert.rejects(write(manager, otherLockId), InvalidLockError);
    await assert.rejects(write(manager, 42), InvalidLockError);
    await assert.rejects(write(manager, ''), InvalidLockError);
    assert.deepEqual(await selectServers(manager), initialServers);

    // locked, lock ID of the lock: executes
    assert.equal(await write(manager, lockId), true);
    assert.notDeepEqual(await selectServers(manager), initialServers);
  });
}

test('a lock is exclusive per datastore and its ID is unique', async () => {
  const manager = createManager();

  const runningLockId = await manager.acquireLock(Running);
  await assert.rejects(manager.acquireLock(Running), DatastoreLockedError);
  const candidateLockId = await manager.acquireLock(Candidate);
  assert.equal(typeof runningLockId, 'string');
  assert.notEqual(runningLockId, candidateLockId);

  assert.equal(await manager.releaseLock(runningLockId), true);
  const nextRunningLockId = await manager.acquireLock(Running);
  assert.notEqual(nextRunningLockId, runningLockId);

  // the released ID is of no use anymore, the new lock is held
  await assert.rejects(manager.insert(Running, Server, 'backup-server', server('backup-server'), runningLockId), InvalidLockError);
  await assert.rejects(manager.releaseLock(runningLockId), InvalidLockError);
  await assert.rejects(manager.acquireLock(Running), DatastoreLockedError);
  // the lock on CandidateDS was not affected by any of this
  await assert.rejects(manager.acquireLock(Candidate), DatastoreLockedError);
  assert.equal(await manager.releaseLock(candidateLockId), true);
});

test('releasing something that is not a held lock is rejected', async () => {
  const manager = createManager();
  await manager.acquireLock(Running);

  for (const lockId of [undefined, null, '', 'no-lock', 42, Running]) {
    await assert.rejects(manager.releaseLock(lockId), InvalidLockError, inspect(lockId));
  }
  await assert.rejects(manager.acquireLock(Running), DatastoreLockedError);
});

test('a locked datastore can be read without lock ID', async () => {
  const manager = createManager();
  const lockId = await manager.acquireLock(Running);
  await manager.insert(Running, Server, 'backup-server', server('backup-server'), lockId);

  // other callers see what was written so far under the lock
  assert.deepEqual(await manager.select(Running, Server, {}), [fixture.RunningDS.server[0], server('backup-server')]);
});

// ---------------------------------------------------------------- copyDatastore

test('copyDatastore replaces the contents of the target by a copy of the source', async () => {
  const manager = createManager();
  await manager.insert(Candidate, Server, 'candidate-only', server('candidate-only'));
  await manager.insert(Candidate, Device, 'radio-999', device('radio-999', 'AGS20'));
  await manager.insert(Running, Device, 'radio-002', device('radio-002', 'AGS20'));
  const before = await contentsOf(manager);

  assert.equal(await manager.copyDatastore(Running, Candidate), true);

  const after = await contentsOf(manager);
  assert.deepEqual(after[Candidate], before[Running]);
  assert.deepEqual(after[Running], before[Running]);
  assert.deepEqual(after[Operational], before[Operational]);
  assert.deepEqual(after[DomainController], before[DomainController]);
  // the indexes of the target hold the copied objects, not the replaced ones
  const mountNames = async where => (await manager.select(Candidate, Device, where)).map(object => object['mount-name']);
  assert.deepEqual(await mountNames({ 'device-model': { eq: 'AGS20' } }), ['radio-002']);
  assert.deepEqual(await mountNames({ 'mount-name': { in: ['radio-999', 'radio-001'] } }), ['radio-001']);
});

test('source and target are independent after a copy', async () => {
  const manager = createManager();
  await manager.copyDatastore(Running, Candidate);

  await manager.update(Candidate, Device, 'radio-001', device('radio-001', 'changed in the target'));
  await manager.delete(Running, Server, 'firmware-server');
  await manager.insert(Running, Device, 'radio-002', device('radio-002', 'AGS20'));

  assert.deepEqual(await manager.select(Running, Device, { 'mount-name': { eq: 'radio-001' } }), fixture.RunningDS.device);
  assert.deepEqual(await manager.select(Candidate, Server, {}), fixture.RunningDS.server);
  assert.equal((await manager.select(Candidate, Device, {})).length, 1);
  assert.deepEqual(await manager.select(Candidate, Device, { 'device-model': { eq: 'AGS20' } }), []);
});

test('each storage can be copied to each other storage', async () => {
  const storages = [Running, Candidate, Operational];
  for (const source of storages) {
    for (const target of storages.filter(storage => storage !== source)) {
      const manager = createManager();
      await manager.insert(source, Server, 'marker', server('marker', `from ${source}`));

      assert.equal(await manager.copyDatastore(source, target), true, `${source} to ${target}`);

      assert.deepEqual(await manager.select(target, Server, { label: { eq: 'marker' } }), [server('marker', `from ${source}`)]);
    }
  }
});

test('unsupported copies are rejected without changing anything', async () => {
  const manager = createManager();
  await manager.insert(Candidate, Server, 'candidate-only', server('candidate-only'));
  const before = await contentsOf(manager);
  const unsupported = [
    [Running, Running],
    [Candidate, Candidate],
    [DomainController, DomainController],
    [DomainController, Running],
    [DomainController, Operational],
    [Running, DomainController],
    [Candidate, DomainController]
  ];

  for (const [source, target] of unsupported) {
    await assert.rejects(manager.copyDatastore(source, target), UnsupportedCopyError, `${source} to ${target}`);
  }

  assert.deepEqual(await contentsOf(manager), before);
});

test('copyDatastore follows the locking rules for the source and for the target', async () => {
  const manager = createManager();
  await manager.insert(Candidate, Server, 'candidate-only', server('candidate-only'));
  const before = await contentsOf(manager);

  // nothing locked, but a lock ID given
  await assert.rejects(manager.copyDatastore(Running, Candidate, 'no-lock'), InvalidLockError);
  await assert.rejects(manager.copyDatastore(Running, Candidate, undefined, 'no-lock'), InvalidLockError);

  // source locked
  const sourceLockId = await manager.acquireLock(Running);
  await assert.rejects(manager.copyDatastore(Running, Candidate), DatastoreLockedError);
  await assert.rejects(manager.copyDatastore(Running, Candidate, undefined, sourceLockId), DatastoreLockedError);
  await assert.rejects(manager.copyDatastore(Running, Candidate, sourceLockId, sourceLockId), InvalidLockError);
  // a locked datastore cannot be overwritten by a copy either
  await assert.rejects(manager.copyDatastore(Candidate, Running), DatastoreLockedError);
  await assert.rejects(manager.copyDatastore(Operational, Running), DatastoreLockedError);

  // source and target locked
  const targetLockId = await manager.acquireLock(Candidate);
  await assert.rejects(manager.copyDatastore(Running, Candidate, sourceLockId), DatastoreLockedError);
  await assert.rejects(manager.copyDatastore(Running, Candidate, undefined, targetLockId), DatastoreLockedError);
  await assert.rejects(manager.copyDatastore(Running, Candidate, targetLockId, sourceLockId), InvalidLockError);
  assert.deepEqual(await contentsOf(manager), before);

  assert.equal(await manager.copyDatastore(Running, Candidate, sourceLockId, targetLockId), true);
  assert.deepEqual((await contentsOf(manager))[Candidate], before[Running]);

  // only one side locked, with its lock ID
  await manager.releaseLock(targetLockId);
  assert.equal(await manager.copyDatastore(Running, Operational, sourceLockId), true);
  assert.equal(await manager.copyDatastore(Operational, Running, null, sourceLockId), true);
});

// ---------------------------------------------------------------- persistence and concurrency

test('the persistence receives every change in the order of the writes', async () => {
  const persistence = new StubPersistence();
  const manager = createManager(persistence);

  const results = await Promise.all([
    manager.insert(Running, Server, 'backup-server', server('backup-server')),
    manager.update(Running, Server, 'backup-server', server('backup-server', 'new-user')),
    manager.delete(Running, Server, 'backup-server'),
    manager.copyDatastore(Running, Candidate)
  ]);

  assert.deepEqual(results, [true, true, true, true]);
  assert.deepEqual(persistence.changes, [
    { operation: 'insert', datastore: Running, objectType: Server, objectId: 'backup-server', object: server('backup-server') },
    { operation: 'update', datastore: Running, objectType: Server, objectId: 'backup-server', object: server('backup-server', 'new-user') },
    { operation: 'delete', datastore: Running, objectType: Server, objectId: 'backup-server' },
    { operation: 'copy', sourceDatastore: Running, targetDatastore: Candidate }
  ]);
});

test('writes that change nothing or are rejected do not reach the persistence', async () => {
  const persistence = new StubPersistence();
  const manager = createManager(persistence);
  await manager.acquireLock(Candidate);

  assert.equal(await manager.insert(Running, Server, 'firmware-server', server('firmware-server')), false);
  assert.equal(await manager.update(Running, Server, 'backup-server', server('backup-server')), false);
  assert.equal(await manager.delete(Running, Server, 'backup-server'), false);
  await assert.rejects(manager.insert(Candidate, Server, 'backup-server', server('backup-server')), DatastoreLockedError);
  await assert.rejects(manager.copyDatastore(Running, Candidate), DatastoreLockedError);
  await assert.rejects(manager.insert(Running, Server, 'backup-server', server('other-server')), InvalidObjectError);
  await assert.rejects(manager.copyDatastore(Running, DomainController), UnsupportedCopyError);

  assert.deepEqual(persistence.changes, []);
});

test('a change becomes visible only after the persistence accepted it', async () => {
  const persistence = new StubPersistence();
  const manager = createManager(persistence);
  const gate = deferred();
  persistence.gate = gate.promise;

  const insertion = manager.insert(Running, Server, 'backup-server', server('backup-server'));
  await settle();
  assert.equal(persistence.changes.length, 1);
  assert.deepEqual(await manager.select(Running, Server, {}), fixture.RunningDS.server);

  gate.resolve();
  assert.equal(await insertion, true);
  assert.equal((await manager.select(Running, Server, {})).length, 2);
});

test('a write refused by the persistence fails and leaves the datastores unchanged', async () => {
  const persistence = new StubPersistence();
  const manager = createManager(persistence);
  await manager.insert(Candidate, Server, 'candidate-only', server('candidate-only'));
  const before = await contentsOf(manager);
  persistence.failure = new Error('ElasticSearch write error');
  const writes = [
    () => manager.insert(Running, Server, 'backup-server', server('backup-server')),
    () => manager.update(Running, Server, 'firmware-server', server('firmware-server', 'new-user')),
    () => manager.delete(Running, Server, 'firmware-server'),
    () => manager.copyDatastore(Running, Candidate)
  ];

  for (const write of writes) {
    await assert.rejects(write(), error => error instanceof PersistenceError && error.cause === persistence.failure);
  }
  assert.deepEqual(await contentsOf(manager), before);

  // a refused write does not block the following ones
  persistence.failure = undefined;
  assert.equal(await manager.insert(Running, Server, 'backup-server', server('backup-server')), true);
});

test('concurrent writes are executed one after the other', async () => {
  const persistence = new StubPersistence();
  const manager = createManager(persistence);
  const gate = deferred();
  persistence.gate = gate.promise;

  const first = manager.insert(Running, Server, 'backup-server', server('backup-server', 'first'));
  const second = manager.insert(Running, Server, 'backup-server', server('backup-server', 'second'));
  const third = manager.update(Running, Server, 'backup-server', server('backup-server', 'third'));
  await settle();
  // the second insert has not even checked for the ID yet
  assert.equal(persistence.changes.length, 1);

  gate.resolve();
  assert.deepEqual(await Promise.all([first, second, third]), [true, false, true]);
  assert.deepEqual(persistence.changes.map(change => change.operation), ['insert', 'update']);
  assert.deepEqual(
    await manager.select(Running, Server, { label: { eq: 'backup-server' } }),
    [server('backup-server', 'third')]);
});

test('a lock is acquired and released between writes, never during one', async () => {
  const persistence = new StubPersistence();
  const manager = createManager(persistence);
  const gate = deferred();
  persistence.gate = gate.promise;

  // a write without lock is under way: the lock is granted after it, and applies to the next write
  const writeBeforeLock = manager.insert(Running, Server, 'server-1', server('server-1'));
  const lock = manager.acquireLock(Running);
  const writeAfterLock = assert.rejects(
    manager.insert(Running, Server, 'server-2', server('server-2')),
    DatastoreLockedError);
  await settle();
  gate.resolve();
  assert.equal(await writeBeforeLock, true);
  const lockId = await lock;
  await writeAfterLock;

  // writes requested before the release still run under the lock
  const writeBeforeRelease = manager.insert(Running, Server, 'server-3', server('server-3'), lockId);
  const release = manager.releaseLock(lockId);
  const writeAfterRelease = assert.rejects(
    manager.insert(Running, Server, 'server-4', server('server-4'), lockId),
    InvalidLockError);
  assert.equal(await writeBeforeRelease, true);
  assert.equal(await release, true);
  await writeAfterRelease;

  const labels = (await manager.select(Running, Server, {})).map(({ label }) => label);
  assert.deepEqual(labels, ['firmware-server', 'server-1', 'server-3']);
});
