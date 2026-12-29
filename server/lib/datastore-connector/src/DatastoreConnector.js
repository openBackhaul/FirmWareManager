'use strict';

const { NotInitializedError } = require('./errors.js');
const { DatastoreManager } = require('./internal/datastoreManager.js');

// Private to this module, so that only getInstance() can construct the connector
const constructorToken = Symbol('DatastoreConnector');

/**
 * Storage-independent access to DomainController, RunningDS, CandidateDS and OperationalDS.
 * There is one connector per process; obtain it with DatastoreConnector.getInstance().
 *
 * Invalid input, lock violations and storage failures reject with a DatastoreConnectorError;
 * `false` only ever means that the object ID did (insert) or did not (update, delete) exist.
 */
class DatastoreConnector {
  static #instancePromise;

  #manager;

  constructor(token, initialDatastores) {
    if (token !== constructorToken) {
      throw new TypeError('Use DatastoreConnector.getInstance()');
    }
    this.#manager = new DatastoreManager(initialDatastores);
  }

  /**
   * Returns the connector, initializing it on the first call.
   *
   * The first call, at application bootstrap, has to pass the loader. Calls made while it is
   * loading wait for the same initialization; later calls return the same instance and ignore
   * their argument. A failed initialization is final: every call rejects with its error.
   *
   * @param {() => (object|Promise<object>)} [loadInitialDatastores] returns the initial snapshots,
   *   keyed by the four DatastoreName values; each snapshot holds one array per object type
   * @returns {Promise<DatastoreConnector>}
   * @throws {NotInitializedError} if called without loader before the first initialization
   * @throws {DatastoreValidationError} if the loaded snapshots are missing or invalid
   */
  static async getInstance(loadInitialDatastores) {
    if (!DatastoreConnector.#instancePromise) {
      if (typeof loadInitialDatastores !== 'function') {
        throw new NotInitializedError(
          'DatastoreConnector is not initialized: the first getInstance() call must pass the loader of the initial datastores');
      }
      DatastoreConnector.#instancePromise = Promise.resolve()
        .then(() => loadInitialDatastores())
        .then(initialDatastores => new DatastoreConnector(constructorToken, initialDatastores));
    }
    return DatastoreConnector.#instancePromise;
  }

  /**
   * Objects of a type that fulfil the WHERE clause, as deep copies in insertion order.
   * Reading is allowed while the datastore is locked.
   *
   * @param {string} datastore DatastoreName value
   * @param {string} objectType object type of that datastore
   * @param {object} where WHERE clause; {} matches all objects
   * @returns {Promise<object[]>} [] if no object matches
   */
  async select(datastore, objectType, where) {
    return this.#manager.select(datastore, objectType, where);
  }

  /**
   * Creates an object. Its key fields have to agree with the object ID.
   *
   * @param {string} datastore DatastoreName value
   * @param {string} objectType object type of that datastore
   * @param {string} objectId
   * @param {object} object JSON object; the connector stores a copy
   * @param {string} [lockId] required while the datastore is locked
   * @returns {Promise<boolean>} false if the object ID already exists
   */
  async insert(datastore, objectType, objectId, object, lockId) {
    return this.#manager.insert(datastore, objectType, objectId, object, lockId);
  }

  /**
   * Replaces an existing object completely.
   *
   * @param {string} datastore DatastoreName value
   * @param {string} objectType object type of that datastore
   * @param {string} objectId
   * @param {object} object JSON object; the connector stores a copy
   * @param {string} [lockId] required while the datastore is locked
   * @returns {Promise<boolean>} false if the object ID does not exist
   */
  async update(datastore, objectType, objectId, object, lockId) {
    return this.#manager.update(datastore, objectType, objectId, object, lockId);
  }

  /**
   * Removes an object.
   *
   * @param {string} datastore DatastoreName value
   * @param {string} objectType object type of that datastore
   * @param {string} objectId
   * @param {string} [lockId] required while the datastore is locked
   * @returns {Promise<boolean>} false if the object ID does not exist
   */
  async delete(datastore, objectType, objectId, lockId) {
    return this.#manager.delete(datastore, objectType, objectId, lockId);
  }

  /**
   * Appends an entry to the historical-error-list of the DomainController, timestamped with the current time.
   *
   * @param {string} erroredFunction function that indicated the error
   * @param {string} errorMessage error message as indicated by that function
   * @param {string} [lockId] required while the DomainController is locked
   * @returns {Promise<boolean>} false if an identical entry (same function, message and millisecond) already exists
   * @throws {InvalidObjectError} if erroredFunction or errorMessage is not a non-empty string
   */
  async pushErrorLog(erroredFunction, errorMessage, lockId) {
    return this.#manager.pushErrorLog(erroredFunction, errorMessage, lockId);
  }

  /**
   * Replaces all objects of the target datastore by copies of the objects of the source.
   *
   * @param {string} sourceDatastore DatastoreName value
   * @param {string} targetDatastore DatastoreName value
   * @param {string} [sourceLockId] required while the source is locked
   * @param {string} [targetLockId] required while the target is locked
   * @returns {Promise<boolean>} true
   * @throws {UnsupportedCopyError} if this pair of datastores cannot be copied; the target stays unchanged
   */
  async copyDatastore(sourceDatastore, targetDatastore, sourceLockId, targetLockId) {
    return this.#manager.copyDatastore(sourceDatastore, targetDatastore, sourceLockId, targetLockId);
  }

  /**
   * Acquires the exclusive write lock of a datastore. It does not wait for a held lock.
   *
   * @param {string} datastore DatastoreName value
   * @returns {Promise<string>} lock ID to pass to the writes and to releaseLock()
   * @throws {DatastoreLockedError} if the datastore is already locked
   */
  async acquireLock(datastore) {
    return this.#manager.acquireLock(datastore);
  }

  /**
   * Releases a lock.
   *
   * @param {string} lockId
   * @returns {Promise<boolean>} true
   * @throws {InvalidLockError} if the lock ID does not identify a held lock
   */
  async releaseLock(lockId) {
    return this.#manager.releaseLock(lockId);
  }
}

module.exports = { DatastoreConnector };
