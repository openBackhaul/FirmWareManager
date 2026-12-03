'use strict';

const { isKeyValue } = require('./dataModel.js');
const { isScalar } = require('./json.js');

/**
 * The objects of one type in one datastore together with their hash indexes:
 * the primary index by object ID and one secondary index per indexed field.
 * Every change goes through insert/replace/delete, which keeps the indexes consistent.
 * Objects are stored and returned as they are; copying them is up to the caller.
 */
class IndexedCollection {
  #model;
  #records = new Map();    // object ID → { object, position }, in insertion order
  #idsByField = new Map(); // indexed field → Map(scalar value → Set of object IDs)
  #nextPosition = 0;

  /** @param {{key: string[], indexes: string[]}} model description of the object type */
  constructor(model) {
    this.#model = model;
    for (const field of model.indexes) {
      this.#idsByField.set(field, new Map());
    }
  }

  has(objectId) {
    return this.#records.has(objectId);
  }

  /** Adds an object under an ID that is not in use. */
  insert(objectId, object) {
    this.#records.set(objectId, { object, position: this.#nextPosition++ });
    this.#index(objectId, object);
  }

  /** Replaces the object of an existing ID; it keeps its place in the order. */
  replace(objectId, object) {
    const record = this.#records.get(objectId);
    this.#unindex(objectId, record.object);
    record.object = object;
    this.#index(objectId, object);
  }

  /** Removes the object of an existing ID. */
  delete(objectId) {
    this.#unindex(objectId, this.#records.get(objectId).object);
    this.#records.delete(objectId);
  }

  /**
   * Objects fulfilling a compiled WHERE clause, in insertion order.
   * @param {{matches: Function, lookups: Array}} query result of compileWhere()
   */
  select(query) {
    const candidates = this.#candidates(query.lookups);
    if (candidates === undefined) {
      const objects = [];
      for (const { object } of this.#records.values()) {
        if (query.matches(object)) {
          objects.push(object);
        }
      }
      return objects;
    }
    // The indexes only narrow down the candidates; the clause itself decides
    return candidates
      .filter(record => query.matches(record.object))
      .sort((left, right) => left.position - right.position)
      .map(record => record.object);
  }

  /**
   * Independent collection holding the same IDs in the same order.
   * @param {(object: object) => object} copyObject creates the object for the new collection
   */
  copy(copyObject) {
    const collection = new IndexedCollection(this.#model);
    for (const [objectId, { object }] of this.#records) {
      collection.insert(objectId, copyObject(object));
    }
    return collection;
  }

  /** Records that include all matches, or undefined if no index applies to the lookups. */
  #candidates(lookups) {
    let ids = this.#idsByKey(lookups);
    if (ids === undefined) {
      for (const { field, values } of lookups) {
        const idsByValue = this.#idsByField.get(field);
        if (idsByValue === undefined) {
          continue;
        }
        const found = new Set();
        for (const value of new Set(values)) {
          for (const objectId of idsByValue.get(value) ?? []) {
            found.add(objectId);
          }
        }
        if (ids === undefined || found.size < ids.size) {
          ids = found;
        }
      }
    }
    if (ids === undefined) {
      return undefined;
    }
    const records = [];
    for (const objectId of ids) {
      const record = this.#records.get(objectId);
      if (record !== undefined) {
        records.push(record);
      }
    }
    return records;
  }

  /** Object IDs named by the lookups, if they determine every key field; otherwise undefined. */
  #idsByKey(lookups) {
    const key = this.#model.key;
    // A composite key is only used if each of its fields is limited to a single value
    const valuesByKeyField = key.map(keyField =>
      lookups.find(({ field, values }) => field === keyField && (key.length === 1 || values.length === 1))?.values);
    if (valuesByKeyField.includes(undefined)) {
      return undefined;
    }
    if (key.length === 1) {
      return new Set(valuesByKeyField[0].filter(isKeyValue).map(String));
    }
    const parts = valuesByKeyField.map(values => values[0]);
    return new Set(parts.every(isKeyValue) ? [parts.join(',')] : []);
  }

  #index(objectId, object) {
    for (const [field, idsByValue] of this.#idsByField) {
      if (!Object.hasOwn(object, field) || !isScalar(object[field])) {
        continue;
      }
      let ids = idsByValue.get(object[field]);
      if (ids === undefined) {
        ids = new Set();
        idsByValue.set(object[field], ids);
      }
      ids.add(objectId);
    }
  }

  #unindex(objectId, object) {
    for (const [field, idsByValue] of this.#idsByField) {
      if (!Object.hasOwn(object, field)) {
        continue;
      }
      const ids = idsByValue.get(object[field]);
      if (ids === undefined) {
        continue;
      }
      ids.delete(objectId);
      if (ids.size === 0) {
        idsByValue.delete(object[field]);
      }
    }
  }
}

module.exports = { IndexedCollection };
