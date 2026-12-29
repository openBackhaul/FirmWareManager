'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const connector = require('@openbackhaul/datastore-connector');

const errorNames = [
  'DatastoreConnectorError',
  'NotInitializedError',
  'DatastoreValidationError',
  'InvalidDatastoreError',
  'InvalidObjectTypeError',
  'InvalidObjectIdError',
  'InvalidObjectError',
  'InvalidQueryError',
  'InvalidLockError',
  'DatastoreLockedError',
  'UnsupportedCopyError',
  'PersistenceError'
];

test('the package exports the connector, the enumerations, getObjectId and the error classes only', () => {
  assert.deepEqual(
    Object.keys(connector).sort(),
    ['DatastoreConnector', 'DatastoreName', 'DomainControllerObjectType', 'StorageObjectType', 'getObjectId', ...errorNames].sort());
});

test('import and require() give the same module instance', async () => {
  const imported = await import('@openbackhaul/datastore-connector');
  assert.deepEqual(Object.keys(imported).sort(), Object.keys(connector).sort());
  for (const name of Object.keys(connector)) {
    assert.equal(imported[name], connector[name], name);
  }
});

test('internal modules cannot be loaded through the package', () => {
  assert.throws(
    () => require('@openbackhaul/datastore-connector/src/internal/datastoreManager.js'),
    { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
});

test('the enumerations hold the agreed values and are immutable', () => {
  assert.deepEqual(connector.DatastoreName, {
    DomainController: 'DomainController',
    Running: 'RunningDS',
    Candidate: 'CandidateDS',
    Operational: 'OperationalDS'
  });
  assert.deepEqual(connector.DomainControllerObjectType, {
    EsAddress: 'es-address',
    HistoricalError: 'historical-error-list',
    Function: 'function',
    ValidationSequence: 'validation-sequence',
    Pulser: 'pulser',
    ToDoCode: 'to-do-code',
    ToDo: 'to-do'
  });
  assert.deepEqual(connector.StorageObjectType, {
    Server: 'server',
    FirmwareResource: 'firmware-resource',
    DeviceGroup: 'device-group',
    Device: 'device',
    DeviceModel: 'device-model'
  });
  for (const enumeration of [connector.DatastoreName, connector.DomainControllerObjectType, connector.StorageObjectType]) {
    assert.ok(Object.isFrozen(enumeration));
  }
});

test('every error is a DatastoreConnectorError named after its class', () => {
  for (const name of errorNames) {
    const error = new connector[name]('message', { cause: 'reason' });
    assert.ok(error instanceof connector.DatastoreConnectorError, name);
    assert.ok(error instanceof Error, name);
    assert.equal(error.name, name);
    assert.equal(error.message, 'message');
    assert.equal(error.cause, 'reason');
  }
});
