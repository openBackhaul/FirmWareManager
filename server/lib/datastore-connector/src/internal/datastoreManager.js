'use strict';

const { DatastoreName, DomainControllerObjectType } = require('../constants.js');
const {
  DatastoreValidationError,
  InvalidObjectError,
  InvalidObjectIdError,
  PersistenceError,
  UnsupportedCopyError
} = require('../errors.js');
const { validateDatastore, getObjectTypes, getObjectModel, deriveObjectId, getObjectId, isCopySupported } = require('./dataModel.js');
const { IndexedCollection } = require('./indexManager.js');
const { cloneJson, isPlainObject } = require('./json.js');
const { LockManager } = require('./lockManager.js');
const { PersistenceManager } = require('./persistenceManager.js');
const { compileWhere } = require('./queryEngine.js');

/** Copy of an object held by a collection; those are valid JSON, so this cannot fail. */
function copyStoredObject(object) {
  return cloneJson(object, Error, 'stored object');
}

/** Validates the initial snapshot of one datastore and builds its collections from it. */
function buildCollections(datastore, snapshot) {
  if (!isPlainObject(snapshot)) {
    throw new DatastoreValidationError(`Initial ${datastore} must be an object`);
  }
  const collections = new Map();
  for (const objectType of getObjectTypes(datastore)) {
    const model = getObjectModel(datastore, objectType);
    const label = `Initial ${datastore}: ${objectType}`;
    const objects = Object.hasOwn(snapshot, objectType) ? snapshot[objectType] : undefined;
    if (!Array.isArray(objects)) {
      throw new DatastoreValidationError(`${label} is missing or is not an array`);
    }
    const collection = new IndexedCollection(model);
    for (let index = 0; index < objects.length; index++) {
      const object = cloneJson(objects[index], DatastoreValidationError, `${label}[${index}]`);
      const objectId = isPlainObject(object) ? deriveObjectId(model, object) : undefined;
      if (objectId === undefined) {
        throw new DatastoreValidationError(`${label}[${index}] must be an object with the key field(s) ${model.key.join(', ')}`);
      }
      if (collection.has(objectId)) {
        throw new DatastoreValidationError(`${label}[${index}] repeats the object ID ${objectId}`);
      }
      collection.insert(objectId, object);
    }
    collections.set(objectType, collection);
  }
  return collections;
}

function validateObjectId(objectId) {
  if (typeof objectId !== 'string' || objectId === '') {
    throw new InvalidObjectIdError('The object ID must be a non-empty string');
  }
}

/** Validated copy of an object handed in for insert or update, to be stored by the connector. */
function prepareObject(model, objectId, object) {
  validateObjectId(objectId);
  if (!isPlainObject(object)) {
    throw new InvalidObjectError('The object must be a JSON object');
  }
  const copy = cloneJson(object, InvalidObjectError, 'object');
  if (deriveObjectId(model, copy) !== objectId) {
    throw new InvalidObjectError(
      `The key field(s) ${model.key.join(', ')} of the object must be present and agree with the object ID ${objectId}`);
  }
  return copy;
}

/**
 * Owns the four RAM-resident datastores, their indexes and their locks,
 * and implements the operations of the public connector API on them.
 */
class DatastoreManager {
  #collectionsByDatastore = new Map(); // datastore → Map(object type → IndexedCollection)
  #locks = new LockManager();
  #persistence;
  #lastWrite = Promise.resolve();

  /**
   * @param {object} initialDatastores snapshots keyed by the DatastoreName values; each snapshot
   *   holds one array per object type of the datastore. Other properties are ignored.
   * @param {PersistenceManager} [persistence]
   * @throws {DatastoreValidationError} if a snapshot is missing or invalid
   */
  constructor(initialDatastores, persistence = new PersistenceManager()) {
    if (!isPlainObject(initialDatastores)) {
      throw new DatastoreValidationError('The initial datastores must be an object keyed by the datastore names');
    }
    for (const datastore of Object.values(DatastoreName)) {
      if (!Object.hasOwn(initialDatastores, datastore)) {
        throw new DatastoreValidationError(`Missing initial datastore: ${datastore}`);
      }
      this.#collectionsByDatastore.set(datastore, buildCollections(datastore, initialDatastores[datastore]));
    }
    this.#persistence = persistence;
  }

  async select(datastore, objectType, where) {
    getObjectModel(datastore, objectType);
    const query = compileWhere(where);
    return this.#collection(datastore, objectType).select(query).map(copyStoredObject);
  }

  async insert(datastore, objectType, objectId, object, lockId) {
    const stored = prepareObject(getObjectModel(datastore, objectType), objectId, object);
    return this.#write(async () => {
      this.#locks.authorize(datastore, lockId);
      const collection = this.#collection(datastore, objectType);
      if (collection.has(objectId)) {
        return false;
      }
      await this.#persist({ operation: 'insert', datastore, objectType, objectId, object: stored });
      collection.insert(objectId, stored);
      return true;
    });
  }

  async update(datastore, objectType, objectId, object, lockId) {
    const stored = prepareObject(getObjectModel(datastore, objectType), objectId, object);
    return this.#write(async () => {
      this.#locks.authorize(datastore, lockId);
      const collection = this.#collection(datastore, objectType);
      if (!collection.has(objectId)) {
        return false;
      }
      await this.#persist({ operation: 'update', datastore, objectType, objectId, object: stored });
      collection.replace(objectId, stored);
      return true;
    });
  }

  async delete(datastore, objectType, objectId, lockId) {
    getObjectModel(datastore, objectType);
    validateObjectId(objectId);
    return this.#write(async () => {
      this.#locks.authorize(datastore, lockId);
      const collection = this.#collection(datastore, objectType);
      if (!collection.has(objectId)) {
        return false;
      }
      await this.#persist({ operation: 'delete', datastore, objectType, objectId });
      collection.delete(objectId);
      return true;
    });
  }

  async pushErrorLog(erroredFunction, errorMessage, lockId) {
    try {
      for (const [field, value] of [['errored-function', erroredFunction], ['error-message', errorMessage]]) {
        if (typeof value !== 'string' || value === '') {
          throw new InvalidObjectError(`The ${field} of a historical error must be a non-empty string`);
        }
      }
      const { DomainController } = DatastoreName;
      const { HistoricalError } = DomainControllerObjectType;
      const entry = { 'errored-function': erroredFunction, 'error-message': errorMessage, timestamp: new Date().toISOString() };
      return await this.insert(DomainController, HistoricalError, getObjectId(DomainController, HistoricalError, entry), entry, lockId);
    } catch (error) {
      // The error that could not be recorded would be lost otherwise
      console.error('pushErrorLog failed for', { erroredFunction, errorMessage }, error);
      throw error;
    }
  }

  async copyDatastore(sourceDatastore, targetDatastore, sourceLockId, targetLockId) {
    validateDatastore(sourceDatastore);
    validateDatastore(targetDatastore);
    if (!isCopySupported(sourceDatastore, targetDatastore)) {
      throw new UnsupportedCopyError(`Copying ${sourceDatastore} to ${targetDatastore} is not supported`);
    }
    return this.#write(async () => {
      this.#locks.authorize(sourceDatastore, sourceLockId);
      this.#locks.authorize(targetDatastore, targetLockId);
      const copy = new Map();
      for (const [objectType, collection] of this.#collectionsByDatastore.get(sourceDatastore)) {
        copy.set(objectType, collection.copy(copyStoredObject));
      }
      await this.#persist({ operation: 'copy', sourceDatastore, targetDatastore });
      // One assignment replaces all collections of the target, so readers never see a mixture
      this.#collectionsByDatastore.set(targetDatastore, copy);
      return true;
    });
  }

  async acquireLock(datastore) {
    validateDatastore(datastore);
    return this.#write(() => this.#locks.acquire(datastore));
  }

  async releaseLock(lockId) {
    return this.#write(() => {
      this.#locks.release(lockId);
      return true;
    });
  }

  #collection(datastore, objectType) {
    return this.#collectionsByDatastore.get(datastore).get(objectType);
  }

  /**
   * Runs the write tasks strictly one after the other. This makes the lock check, the
   * persisting and the change in RAM of one write atomic towards all other writes and
   * towards locks being acquired or released, although persisting is asynchronous.
   */
  #write(task) {
    const result = this.#lastWrite.then(task);
    this.#lastWrite = result.catch(() => {});
    return result;
  }

  async #persist(change) {
    try {
      await this.#persistence.commit(change);
    } catch (cause) {
      throw new PersistenceError(`The storage refused the ${change.operation}`, { cause });
    }
  }
}

module.exports = { DatastoreManager };
