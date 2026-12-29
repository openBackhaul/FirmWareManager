'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
  StorageObjectType,
  getObjectId,
  InvalidDatastoreError,
  InvalidObjectTypeError
} = require('@openbackhaul/datastore-connector');

const fixture = require('./fixtures/initial-datastores.json');

const { DomainController, Running, Candidate } = DatastoreName;
const { EsAddress, HistoricalError, ToDoCode } = DomainControllerObjectType;
const { FirmwareResource, Device } = StorageObjectType;

test('getObjectId follows the key fields of the data model', () => {
  assert.equal(getObjectId(Running, Device, { 'mount-name': 'radio-1', 'device-model': 'AGS20' }), 'radio-1');
  assert.equal(getObjectId(Candidate, FirmwareResource, { name: 'HuaweiFirmware', version: '1.2.3' }), 'HuaweiFirmware,1.2.3');
  assert.equal(getObjectId(DomainController, ToDoCode, { 'to-do-code': 600 }), '600');
  assert.equal(
    getObjectId(DomainController, HistoricalError, {
      'errored-function': 'p1LoadParameters', 'error-message': 'unknown error occurred', timestamp: '2026-12-01T00:00:00Z'
    }),
    'p1LoadParameters,unknown error occurred,2026-12-01T00:00:00Z');
});

test('getObjectId gives undefined for objects without valid key fields', () => {
  for (const object of [undefined, null, 'radio-1', ['radio-1'], {}, { 'mount-name': '' }, { 'mount-name': true }]) {
    assert.equal(getObjectId(Running, Device, object), undefined, JSON.stringify(object));
  }
  assert.equal(getObjectId(Running, FirmwareResource, { name: 'HuaweiFirmware' }), undefined);
});

test('getObjectId rejects unknown datastores and object types like the methods', () => {
  assert.throws(() => getObjectId('Unknown', Device, { 'mount-name': 'radio-1' }), InvalidDatastoreError);
  assert.throws(() => getObjectId(DomainController, Device, { 'mount-name': 'radio-1' }), InvalidObjectTypeError);
  assert.throws(() => getObjectId(Running, EsAddress, { 'es-name': 'x' }), InvalidObjectTypeError);
});

test('getObjectId needs no connector instance', () => {
  // This process never calls getInstance() before this test
  assert.equal(getObjectId(Running, Device, { 'mount-name': 'radio-1' }), 'radio-1');
});

test('the connector accepts the IDs of getObjectId for every stored object', async () => {
  const connector = await DatastoreConnector.getInstance(async () => fixture);
  let checked = 0;
  for (const [datastore, objectTypes] of [[DomainController, DomainControllerObjectType], [Running, StorageObjectType]]) {
    for (const objectType of Object.values(objectTypes)) {
      for (const object of await connector.select(datastore, objectType, {})) {
        assert.equal(await connector.update(datastore, objectType, getObjectId(datastore, objectType, object), object), true);
        checked++;
      }
    }
  }
  assert.ok(checked > 0);
});
