'use strict';

// The connector is a singleton per process, so these tests build on each other in this order.

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType,
  NotInitializedError
} = require('@openbackhaul/datastore-connector');

const initialDatastores = structuredClone(require('./fixtures/initial-datastores.json'));

test('getInstance() without loader fails before the initialization', async () => {
  await assert.rejects(DatastoreConnector.getInstance(), NotInitializedError);
  await assert.rejects(DatastoreConnector.getInstance(initialDatastores), NotInitializedError);
});

test('the constructor cannot be called directly', () => {
  assert.throws(() => new DatastoreConnector(), TypeError);
  assert.throws(() => new DatastoreConnector(Symbol('DatastoreConnector'), initialDatastores), TypeError);
});

test('concurrent calls share one initialization', async () => {
  let loaderCalls = 0;
  const loader = async () => {
    loaderCalls++;
    await new Promise(resolve => setTimeout(resolve, 20));
    return initialDatastores;
  };

  const instances = await Promise.all([
    DatastoreConnector.getInstance(loader),
    DatastoreConnector.getInstance(loader),
    DatastoreConnector.getInstance()
  ]);

  assert.equal(loaderCalls, 1);
  assert.ok(instances[0] instanceof DatastoreConnector);
  assert.equal(instances[1], instances[0]);
  assert.equal(instances[2], instances[0]);
});

test('later calls return the initialized instance and ignore their loader', async () => {
  const connector = await DatastoreConnector.getInstance();
  let loaderCalled = false;

  const sameConnector = await DatastoreConnector.getInstance(() => {
    loaderCalled = true;
    return {};
  });

  assert.equal(sameConnector, connector);
  assert.equal(loaderCalled, false);
});

test('the connector keeps its own copy of the loaded snapshots', async () => {
  const connector = await DatastoreConnector.getInstance();
  initialDatastores.RunningDS.device[0]['device-model'] = 'changed by the application';

  const devices = await connector.select(DatastoreName.Running, StorageObjectType.Device, {});

  assert.equal(devices[0]['device-model'], 'ALC_42%');
});
