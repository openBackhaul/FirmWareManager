// ES module entry point. It re-exports the CommonJS implementation instead of duplicating it,
// so that `import` and `require()` get the same module instance and therefore the same singleton.
import connector from './index.js';

export const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
  StorageObjectType,
  getObjectId,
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
} = connector;
