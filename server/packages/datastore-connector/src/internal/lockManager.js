'use strict';

const { randomUUID } = require('node:crypto');
const { DatastoreLockedError, InvalidLockError } = require('../errors.js');

/** Registry of the exclusive write locks: at most one per datastore, held until released. */
class LockManager {
  #lockIdByDatastore = new Map();
  #datastoreByLockId = new Map();

  /**
   * @param {string} datastore valid datastore name
   * @returns {string} ID of the new lock
   * @throws {DatastoreLockedError} if the datastore is already locked
   */
  acquire(datastore) {
    if (this.#lockIdByDatastore.has(datastore)) {
      throw new DatastoreLockedError(`${datastore} is already locked`);
    }
    const lockId = randomUUID();
    this.#lockIdByDatastore.set(datastore, lockId);
    this.#datastoreByLockId.set(lockId, datastore);
    return lockId;
  }

  /** @throws {InvalidLockError} if the lock ID does not identify a held lock */
  release(lockId) {
    const datastore = this.#datastoreByLockId.get(lockId);
    if (datastore === undefined) {
      throw new InvalidLockError('The lock ID does not identify a held lock');
    }
    this.#datastoreByLockId.delete(lockId);
    this.#lockIdByDatastore.delete(datastore);
  }

  /**
   * Checks that a write to the datastore is allowed.
   * An unlocked datastore accepts writes without lock ID only,
   * a locked datastore accepts writes presenting the ID of its lock only.
   *
   * @param {string} datastore valid datastore name
   * @param {string} [lockId] undefined and null both mean that no lock ID is presented
   * @throws {DatastoreLockedError} if the datastore is locked and no lock ID is presented
   * @throws {InvalidLockError} if a lock ID is presented that is not the one of a lock on the datastore
   */
  authorize(datastore, lockId) {
    const heldLockId = this.#lockIdByDatastore.get(datastore);
    if (lockId === undefined || lockId === null) {
      if (heldLockId !== undefined) {
        throw new DatastoreLockedError(`${datastore} is locked, the operation needs the lock ID`);
      }
      return;
    }
    if (heldLockId === undefined) {
      throw new InvalidLockError(`A lock ID was given, but ${datastore} is not locked`);
    }
    if (lockId !== heldLockId) {
      throw new InvalidLockError(`The lock ID does not belong to the lock on ${datastore}`);
    }
  }
}

module.exports = { LockManager };
