'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { DatastoreConnector, DatastoreValidationError } = require('@openbackhaul/datastore-connector');

const initialDatastores = require('./fixtures/initial-datastores.json');

test('incomplete initial data fails the initialization instead of starting with an empty datastore', async () => {
  const { OperationalDS, ...withoutOperational } = initialDatastores;

  await assert.rejects(
    DatastoreConnector.getInstance(async () => withoutOperational),
    error => error instanceof DatastoreValidationError && error.message === 'Missing initial datastore: OperationalDS');
  await assert.rejects(DatastoreConnector.getInstance(), DatastoreValidationError);
});
