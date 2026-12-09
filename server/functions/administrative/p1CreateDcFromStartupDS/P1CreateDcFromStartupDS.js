'use strict';

/**
 * p1CreateDcFromStartupDS
 * Builds up the data structure of the DomainController from ElasticSearch.
 */

const { Client } = require('@elastic/elasticsearch');
const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
  StorageObjectType,
} = require('@openbackhaul/datastore-connector');
const { run: p1LoadParameters } = require('mw-sdn-p1-load-parameters');
const logger = require('@openbackhaul/logging-service').getLogger();
const { ERRORS } = require('./ErrorsEnum');

const FUNCTION_NAME = 'p1CreateDcFromStartupDS';
const LOAD_PARAMETERS_NAME = 'p1LoadParameters';
const ES_NAME_PARAMETER = 'esName';
const CONTROL_CONSTRUCT = 'core-model-1-4:control-construct';
const STRING_PROFILE_PAC = 'string-profile-1-0:string-profile-pac';
const DOMAIN_CONTROLLER_DOCUMENT_ID = 'domain-controller';
const STARTUP_STORAGE = 'startup';

// TODO: consider to remove with next release datastore-connector
const KEY_FIELDS = Object.freeze({
  [DomainControllerObjectType.EsAddress]: ['es-name'],
  [DomainControllerObjectType.HistoricalError]: ['errored-function', 'error-message', 'timestamp'],
  [DomainControllerObjectType.Function]: ['name'],
  [DomainControllerObjectType.ValidationSequence]: ['trigger-function'],
  [DomainControllerObjectType.Pulser]: ['target-function'],
  [DomainControllerObjectType.ToDoCode]: ['to-do-code'],
  [DomainControllerObjectType.ToDo]: ['affected-device'],
  [StorageObjectType.Server]: ['label'],
  [StorageObjectType.FirmwareResource]: ['name', 'version'],
  [StorageObjectType.DeviceGroup]: ['label'],
  [StorageObjectType.Device]: ['mount-name'],
  [StorageObjectType.DeviceModel]: ['name'],
});

// es-address stays as loaded from the configFile
const DOMAIN_CONTROLLER_TYPES_FROM_ES = Object.values(DomainControllerObjectType)
  .filter(objectType => objectType !== DomainControllerObjectType.EsAddress);
const STORAGE_TYPES = Object.values(StorageObjectType);

class FunctionError extends Error {
  constructor(message, { erroredFunction = FUNCTION_NAME, cause } = {}) {
    super(message, { cause });
    this.erroredFunction = erroredFunction;
  }
}

/**
 * @returns {Promise<'ok'>}
 */
async function run() {
  let connector;
  try {
    connector = await DatastoreConnector.getInstance();
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: datastore connector not available`);
    throw new Error(ERRORS.GENERAL_PROCESSING_ERROR, { cause: error });
  }

  try {
    const esName = await loadEsName();
    const esAddress = await findEsAddress(connector, esName);
    const domainController = await readDomainController(esAddress);
    const content = extractContent(domainController);
    await replaceDatastores(connector, content);
    return 'ok';
  } catch (error) {
    const failure = (error && typeof error === 'object' && 'erroredFunction' in error)
      ? error
      : new FunctionError(ERRORS.GENERAL_PROCESSING_ERROR, { cause: error });
    logger.error({ err: failure.cause }, `${FUNCTION_NAME}: ${failure.message}`);
    await recordError(connector, failure.erroredFunction, failure.message);
    throw new Error(failure.message, { cause: failure.cause });
  }
}

async function loadEsName() {
  let result;
  try {
    result = await p1LoadParameters({ 'function-name': FUNCTION_NAME });
  } catch (error) {
    // Handle a rejection if p1LoadParameters fails outside its output contract.
    throw new FunctionError(error?.message || ERRORS.UNKNOWN_ERROR, { erroredFunction: LOAD_PARAMETERS_NAME, cause: error });
  }
  if (typeof result === 'string') {
    throw new FunctionError(result, { erroredFunction: LOAD_PARAMETERS_NAME });
  }
  // TODO: parameter-list holds string profile uuids instead of name/value pairs as in the spec (see issue 48)
  const esName = findParameterValue(result?.parameters, result?.['config-file'], ES_NAME_PARAMETER);
  if (esName === undefined) {
    throw new FunctionError(ERRORS.GENERAL_PROCESSING_ERROR, {
      cause: new Error(`parameter ${ES_NAME_PARAMETER} not found in the function profile of ${FUNCTION_NAME}`),
    });
  }
  return esName;
}

function findParameterValue(functionProfile, configFile, parameterName) {
  const resolvedParameters = Array.isArray(functionProfile?.parameter) ? functionProfile.parameter : [];
  const resolvedParameter = resolvedParameters.find(parameter => parameter?.['parameter-name'] === parameterName);
  if (typeof resolvedParameter?.value === 'string' && resolvedParameter.value !== '') {
    return resolvedParameter.value;
  }

  const parameterList = functionProfile?.['parameter-list'];
  const uuids = new Set(Array.isArray(parameterList) ? parameterList.map(entry => entry?.parameter) : []);
  const profiles = (configFile?.[CONTROL_CONSTRUCT] ?? configFile)?.['profile-collection']?.profile;
  if (!Array.isArray(profiles)) {
    return undefined;
  }
  const stringProfile = profiles.find(profile => uuids.has(profile?.uuid)
    && profile?.[STRING_PROFILE_PAC]?.['string-profile-capability']?.['string-name'] === parameterName);
  const value = stringProfile?.[STRING_PROFILE_PAC]['string-profile-configuration']?.['string-value'];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

async function findEsAddress(connector, esName) {
  const [esAddress] = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.EsAddress, {
    'es-name': { eq: esName },
  });
  if (esAddress === undefined) {
    throw new FunctionError(ERRORS.ES_CLIENT_NOT_FOUND, { cause: new Error(`es-name ${esName} not found`) });
  }
  return esAddress;
}

async function readDomainController(esAddress) {
  const { url, 'api-key': apiKey, 'index-alias': indexAlias } = esAddress;
  if (!isHttpUrl(url)) {
    throw new FunctionError(ERRORS.DATA_STORE_URL_INVALID, { cause: new Error(`url ${String(url)} of ${esAddress['es-name']}`) });
  }
  if (typeof indexAlias !== 'string' || indexAlias === '') {
    throw new FunctionError(ERRORS.GENERAL_PROCESSING_ERROR, { cause: new Error(`index-alias missing in ${esAddress['es-name']}`) });
  }

  const options = { node: url };
  if (typeof apiKey === 'string' && apiKey !== '') {
    options.auth = { apiKey };
  }
  let client;
  try {
    client = new Client(options);
  } catch (error) {
    throw new FunctionError(ERRORS.DATA_STORE_URL_INVALID, { cause: error });
  }

  let source;
  try {
    const response = await client.get({ index: indexAlias, id: DOMAIN_CONTROLLER_DOCUMENT_ID });
    source = response?.body?._source;
  } catch (error) {
    const message = error?.meta?.statusCode === 404 ? ERRORS.DOMAIN_CONTROLLER_NOT_FOUND : ERRORS.ES_READ_ERROR;
    throw new FunctionError(message, { cause: error });
  } finally {
    await client.close().catch(error => logger.warn({ err: error }, `${FUNCTION_NAME}: closing the ElasticSearch client failed`));
  }

  const domainController = source?.[DOMAIN_CONTROLLER_DOCUMENT_ID];
  if (!isPlainObject(domainController)) {
    throw new FunctionError(ERRORS.DOMAIN_CONTROLLER_NOT_FOUND, {
      cause: new Error(`document ${DOMAIN_CONTROLLER_DOCUMENT_ID} has no ${DOMAIN_CONTROLLER_DOCUMENT_ID} object`),
    });
  }
  return domainController;
}

// Everything is validated here, before writing anything
function extractContent(domainController) {
  const startup = Array.isArray(domainController['network-control-domain'])
    ? domainController['network-control-domain'].find(entry => entry?.storage === STARTUP_STORAGE)
    : undefined;
  if (!isPlainObject(startup)) {
    throw invalidDocument(`network-control-domain ${STARTUP_STORAGE} is missing`);
  }
  return {
    domainController: collectObjects(domainController, DOMAIN_CONTROLLER_TYPES_FROM_ES, 'domain-controller'),
    running: collectObjects(startup, STORAGE_TYPES, `network-control-domain ${STARTUP_STORAGE}`),
  };
}

function collectObjects(container, objectTypes, label) {
  const objectsByType = new Map();
  for (const objectType of objectTypes) {
    const list = container[objectType];
    if (!Array.isArray(list)) {
      throw invalidDocument(`${label}: ${objectType} is missing or is not a list`);
    }
    const objects = new Map();
    list.forEach((object, index) => {
      const objectId = objectIdOf(objectType, object);
      if (objectId === undefined) {
        throw invalidDocument(`${label}: ${objectType}[${index}] lacks the key field(s) ${KEY_FIELDS[objectType].join(', ')}`);
      }
      if (objects.has(objectId)) {
        throw invalidDocument(`${label}: ${objectType}[${index}] repeats the ID ${objectId}`);
      }
      objects.set(objectId, object);
    });
    objectsByType.set(objectType, objects);
  }
  return objectsByType;
}

function invalidDocument(reason) {
  return new FunctionError(ERRORS.GENERAL_PROCESSING_ERROR, { cause: new Error(`invalid DomainController document: ${reason}`) });
}

async function replaceDatastores(connector, content) {
  const runningLock = await connector.acquireLock(DatastoreName.Running);
  try {
    for (const [objectType, objects] of content.running) {
      await replaceObjects(connector, DatastoreName.Running, objectType, objects, runningLock);
    }
  } finally {
    await connector.releaseLock(runningLock);
  }
  // TODO: no lock on the DomainController (spec diagrams don't lock it either), to be confirmed
  for (const [objectType, objects] of content.domainController) {
    await replaceObjects(connector, DatastoreName.DomainController, objectType, objects);
  }
}

// TODO: revisit when the connector persists writes, every single delete/insert would be written
async function replaceObjects(connector, datastore, objectType, objects, lockId) {
  const existing = await connector.select(datastore, objectType, {});
  for (const object of existing) {
    await connector.delete(datastore, objectType, objectIdOf(objectType, object), lockId);
  }
  for (const [objectId, object] of objects) {
    await connector.insert(datastore, objectType, objectId, object, lockId);
  }
}

async function recordError(connector, erroredFunction, errorMessage) {
  const entry = {
    'errored-function': erroredFunction,
    'error-message': errorMessage,
    timestamp: new Date().toISOString(),
  };
  try {
    await connector.insert(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError,
      objectIdOf(DomainControllerObjectType.HistoricalError, entry), entry);
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: recording the error in the historical-error-list failed`);
  }
}

// Same ID as the connector: key values joined by ','
function objectIdOf(objectType, object) {
  if (!isPlainObject(object)) {
    return undefined;
  }
  const parts = [];
  for (const field of KEY_FIELDS[objectType]) {
    const value = object[field];
    if (!((typeof value === 'string' && value !== '') || typeof value === 'number')) {
      return undefined;
    }
    parts.push(String(value));
  }
  return parts.join(',');
}

function isHttpUrl(value) {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

module.exports = { run };
