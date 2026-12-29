'use strict';

const { DatastoreConnector } = require('./DatastoreConnector.js');
const { DatastoreName, DomainControllerObjectType, StorageObjectType } = require('./constants.js');
const { getObjectId } = require('./internal/dataModel.js');
const errors = require('./errors.js');

module.exports = {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
  StorageObjectType,
  getObjectId,
  ...errors
};
