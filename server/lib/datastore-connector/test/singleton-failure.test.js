'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { DatastoreConnector } = require('@openbackhaul/datastore-connector');

const initialDatastores = require('./fixtures/initial-datastores.json');

test('a failed initialization is final, there is no retry with other data', async () => {
  const failure = new Error('ElasticSearch read error');
  let secondLoaderCalled = false;

  await assert.rejects(DatastoreConnector.getInstance(async () => { throw failure; }), error => error === failure);
  await assert.rejects(
    DatastoreConnector.getInstance(() => {
      secondLoaderCalled = true;
      return initialDatastores;
    }),
    error => error === failure);
  await assert.rejects(DatastoreConnector.getInstance(), error => error === failure);

  assert.equal(secondLoaderCalled, false);
});
