'use strict';

const { DatastoreName, DomainControllerObjectType, StorageObjectType } = require('../constants.js');
const { InvalidDatastoreError, InvalidObjectTypeError } = require('../errors.js');
const { isPlainObject } = require('./json.js');

/**
 * Object types per datastore, following the x-key statements of the FirmWareManager
 * information structure (informationStructure.yaml).
 *   key:     fields that identify an object; the object ID is their values joined by ','
 *   indexes: fields with a secondary index, which speeds up eq/in conditions on them
 * This is the place to adapt when the data model changes.
 */
const domainControllerModel = Object.freeze({
  [DomainControllerObjectType.EsAddress]: { key: ['es-name'], indexes: [] },
  // The data model defines no key for historical errors, so the complete entry identifies it
  [DomainControllerObjectType.HistoricalError]: { key: ['errored-function', 'error-message', 'timestamp'], indexes: [] },
  [DomainControllerObjectType.Function]: { key: ['name'], indexes: ['task'] },
  [DomainControllerObjectType.ValidationSequence]: { key: ['trigger-function'], indexes: [] },
  [DomainControllerObjectType.Pulser]: { key: ['target-function'], indexes: [] },
  [DomainControllerObjectType.ToDoCode]: { key: ['to-do-code'], indexes: [] },
  [DomainControllerObjectType.ToDo]: { key: ['affected-device'], indexes: [] }
});

const storageModel = Object.freeze({
  [StorageObjectType.Server]: { key: ['label'], indexes: [] },
  [StorageObjectType.FirmwareResource]: { key: ['name', 'version'], indexes: ['name', 'server'] },
  [StorageObjectType.DeviceGroup]: { key: ['label'], indexes: ['device-model'] },
  [StorageObjectType.Device]: { key: ['mount-name'], indexes: ['device-model'] },
  [StorageObjectType.DeviceModel]: { key: ['name'], indexes: [] }
});

const modelByDatastore = Object.freeze({
  [DatastoreName.DomainController]: domainControllerModel,
  [DatastoreName.Running]: storageModel,
  [DatastoreName.Candidate]: storageModel,
  [DatastoreName.Operational]: storageModel
});

/**
 * Supported datastore copies. The three storages share one schema.
 * Copies from or to the DomainController need a mapping that is not agreed yet, so there are none.
 */
const copyTargetsBySource = Object.freeze({
  [DatastoreName.Running]: [DatastoreName.Candidate, DatastoreName.Operational],
  [DatastoreName.Candidate]: [DatastoreName.Running, DatastoreName.Operational],
  [DatastoreName.Operational]: [DatastoreName.Running, DatastoreName.Candidate]
});

function validateDatastore(datastore) {
  if (typeof datastore !== 'string' || !Object.hasOwn(modelByDatastore, datastore)) {
    throw new InvalidDatastoreError(`Unknown datastore: ${String(datastore)}`);
  }
}

/** Object types of a valid datastore. */
function getObjectTypes(datastore) {
  return Object.keys(modelByDatastore[datastore]);
}

/** Validates the datastore and the object type, returns the description of the object type. */
function getObjectModel(datastore, objectType) {
  validateDatastore(datastore);
  const models = modelByDatastore[datastore];
  if (typeof objectType !== 'string' || !Object.hasOwn(models, objectType)) {
    throw new InvalidObjectTypeError(`Object type ${String(objectType)} does not exist in ${datastore}`);
  }
  return models[objectType];
}

/** True if the value can be part of an object ID. */
function isKeyValue(value) {
  return (typeof value === 'string' && value !== '') || typeof value === 'number';
}

/**
 * Object ID according to the key fields of the object.
 * @returns {string|undefined} undefined if a key field is missing or is not a valid part of an ID
 */
function deriveObjectId(model, object) {
  const parts = [];
  for (const field of model.key) {
    const value = Object.hasOwn(object, field) ? object[field] : undefined;
    if (!isKeyValue(value)) {
      return undefined;
    }
    parts.push(String(value));
  }
  return parts.join(',');
}

/**
 * Public: the ID the connector gives an object of this type, so callers don't rebuild it from the key fields.
 * @returns {string|undefined} undefined if the object is not a JSON object or a key field is missing or invalid
 * @throws {InvalidDatastoreError|InvalidObjectTypeError} like the methods of the connector
 */
function getObjectId(datastore, objectType, object) {
  const model = getObjectModel(datastore, objectType);
  return isPlainObject(object) ? deriveObjectId(model, object) : undefined;
}

/** True if the contents of source may replace the contents of target; both are valid datastores. */
function isCopySupported(source, target) {
  return Object.hasOwn(copyTargetsBySource, source) && copyTargetsBySource[source].includes(target);
}

module.exports = { validateDatastore, getObjectTypes, getObjectModel, isKeyValue, deriveObjectId, getObjectId, isCopySupported };
