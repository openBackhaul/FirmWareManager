'use strict';

/** Base class of every error thrown by the connector itself. */
class DatastoreConnectorError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** getInstance() was called without a loader before the connector was initialized. */
class NotInitializedError extends DatastoreConnectorError {}

/** The loader returned snapshots the connector cannot accept. */
class DatastoreValidationError extends DatastoreConnectorError {}

/** The datastore is not one of the DatastoreName values. */
class InvalidDatastoreError extends DatastoreConnectorError {}

/** The object type does not belong to the datastore. */
class InvalidObjectTypeError extends DatastoreConnectorError {}

/** The object ID is not a non-empty string. */
class InvalidObjectIdError extends DatastoreConnectorError {}

/** The object is not a JSON object, or its ID fields do not agree with the object ID. */
class InvalidObjectError extends DatastoreConnectorError {}

/** The WHERE clause contains an unknown operator or a malformed operand. */
class InvalidQueryError extends DatastoreConnectorError {}

/** The lock ID is unknown, belongs to another datastore, or was given for an unlocked datastore. */
class InvalidLockError extends DatastoreConnectorError {}

/** The datastore is locked and the operation did not present its lock ID. */
class DatastoreLockedError extends DatastoreConnectorError {}

/** The source/target pair of a datastore copy is not supported. */
class UnsupportedCopyError extends DatastoreConnectorError {}

/** The storage refused a write; the original error is available as `cause`. */
class PersistenceError extends DatastoreConnectorError {}

module.exports = {
  DatastoreConnectorError,
  NotInitializedError,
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
};
