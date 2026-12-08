'use strict';

/**
 * Hook between the connector and the storage behind it.
 *
 * The datastores are RAM-only so far: this implementation accepts every change and stores
 * nothing. The storage, its acknowledgement rules and the recovery at startup are not agreed
 * yet; once they are, this class is the place to write a change through to the storage.
 */
class PersistenceManager {
  /**
   * Called once per write, after its lock check and before the change becomes visible in RAM.
   * Writes are serialized: the next commit() starts only after this one has settled.
   * A rejection cancels the write; the caller gets a PersistenceError and RAM stays unchanged.
   *
   * @param {object} change one of
   *   { operation: 'insert'|'update', datastore, objectType, objectId, object }
   *   { operation: 'delete', datastore, objectType, objectId }
   *   { operation: 'copy', sourceDatastore, targetDatastore }
   *   The object is the one the connector stores and must not be modified.
   * @returns {Promise<void>}
   */
  async commit(change) {}
}

module.exports = { PersistenceManager };
