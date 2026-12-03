'use strict';

/**
 * p1LoadEsAddresses 1.0.0
 * Loads ElasticSearch addresses from the configFile and makes them available at the DomainController.
 *
 * Spec: spec/Functions/Administrative/p1LoadEsAddresses/1.0.0
 *
 * Input: { configFile } content of the configFile, already read by the caller.
 *   Deviation from the spec (input: none): a Function never reads the configFile from disk,
 *   see spec/ALTERNATIVE_A_FUNCTION_PACKAGES.md §3 rule 2.
 * Output: 'ok'
 * Error: rejects with an Error whose message is one of ERRORS (ErrorsEnum.js);
 *   the error is also written to the historical error list of the DomainController.
 * Processing: p1LoadParameters, {resolveEsAddressFunctionName} for every esName
 */

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();

const ERRORS = require('./ErrorsEnum');
const p1LoadParameters = require('mw-sdn-p1-load-parameters');
const p1ResolveEsAddress = require('mw-sdn-p1-resolve-es-address');
const { toParameterTree } = require('./parameterTree');

const FUNCTION_NAME = 'p1LoadEsAddresses';
const LOAD_PARAMETERS_FUNCTION_NAME = 'p1LoadParameters';
const RESOLVE_ES_ADDRESS_PARAMETER = 'resolveEsAddressFunctionName';
const ES_NAME_PURPOSE = 'esName';

/**
 * Functions that can be configured as [resolveEsAddressFunctionName], by name.
 */
const RESOLVE_ES_ADDRESS_FUNCTIONS = {
  p1ResolveEsAddress,
};

const ES_ADDRESS_FIELDS = [
  'url',
  'api-key',
  'index-alias',
  'service-records-policy',
  'operational-state',
  'life-cycle-state',
];

/**
 * Error carrying the name of the Function it comes from,
 * to be written as errored-function to the historical error list.
 */
class FunctionError extends Error {
  constructor(erroredFunction, message) {
    super(message);
    this.erroredFunction = erroredFunction;
  }
}

function toKnownMessage(error, fallback) {
  const message = error?.message;
  return ERRORS.knownErrors.has(message) ? message : fallback;
}

function parameterList(parameters) {
  return Array.isArray(parameters?.parameter) ? parameters.parameter : [];
}

/**
 * [resolveEsAddressFunctionName] from [/parameters/parameter=resolveEsAddressFunctionName/value]
 */
function readResolveEsAddressFunctionName(parameters) {
  const entry = parameterList(parameters)
    .find((item) => item?.['parameter-name'] === RESOLVE_ES_ADDRESS_PARAMETER);
  if (typeof entry?.value !== 'string' || entry.value === '') {
    throw new FunctionError(FUNCTION_NAME, ERRORS.GENERAL_PROCESSING_ERROR);
  }
  return entry.value;
}

/**
 * [esName] from [/parameters/parameter=*\/value] IF [/parameters/parameter=*\/purpose]==esName
 */
function readEsNames(parameters) {
  return parameterList(parameters)
    .filter((item) => item?.purpose === ES_NAME_PURPOSE && typeof item.value === 'string' && item.value !== '')
    .map((item) => item.value);
}

/**
 * [/parameters/sub-function={resolveEsAddressFunctionName}]
 */
function readSubFunctionParameters(parameters, functionName) {
  const subFunctionList = Array.isArray(parameters?.['sub-function']) ? parameters['sub-function'] : [];
  const subFunction = subFunctionList.find((item) => item?.['function-name'] === functionName);
  if (!subFunction) {
    throw new FunctionError(FUNCTION_NAME, ERRORS.GENERAL_PROCESSING_ERROR);
  }
  return subFunction;
}

/**
 * Messages of mw-sdn-p1-load-parameters that differ from the error enum of this spec.
 * Messages already in the enum pass unchanged, all others become 'unknown error occurred'.
 */
const LOAD_PARAMETERS_ERRORS = {
  'config file not accessible': ERRORS.CONFIG_FILE_NOT_FOUND,
  'config file contains invalid JSON': ERRORS.CONFIG_FILE_NOT_VALID_JSON,
  'config file schema validation failed': ERRORS.CONFIG_FILE_INVALID_SCHEMA,
  'function profile not found': ERRORS.FUNCTION_NAME_NOT_FOUND,
};

const LOAD_PARAMETERS_KNOWN_ERRORS = new Set([
  ERRORS.CONFIG_FILE_NOT_FOUND,
  ERRORS.CONFIG_FILE_NOT_VALID_JSON,
  ERRORS.CONFIG_FILE_INVALID_SCHEMA,
  ERRORS.FUNCTION_NAME_NOT_FOUND,
  ERRORS.UNKNOWN_ERROR_OCCURRED,
]);

function toLoadParametersMessage(error) {
  const message = LOAD_PARAMETERS_ERRORS[error?.message] ?? error?.message;
  return LOAD_PARAMETERS_KNOWN_ERRORS.has(message) ? message : ERRORS.UNKNOWN_ERROR_OCCURRED;
}

async function loadParameters(inputConfigFile) {
  let result;
  try {
    result = await p1LoadParameters.run({ 'function-name': FUNCTION_NAME, configFile: inputConfigFile });
  } catch (error) {
    throw new FunctionError(LOAD_PARAMETERS_FUNCTION_NAME, toLoadParametersMessage(error));
  }

  const configFile = result?.['config-file'] ?? result?.configFile;
  if (!result?.parameters || typeof result.parameters !== 'object' || !configFile || typeof configFile !== 'object') {
    throw new FunctionError(LOAD_PARAMETERS_FUNCTION_NAME, ERRORS.UNKNOWN_ERROR_OCCURRED);
  }

  try {
    return { parameters: toParameterTree(result.parameters, configFile), configFile };
  } catch (error) {
    // The configFile references a profile that does not exist
    logger.error(`${FUNCTION_NAME}: parameters could not be resolved: ${error.message}`);
    throw new FunctionError(LOAD_PARAMETERS_FUNCTION_NAME, ERRORS.CONFIG_FILE_INVALID_SCHEMA);
  }
}

async function resolveEsAddress(resolveFunctionName, subFunctionParameters, configFile, esName) {
  const resolve = RESOLVE_ES_ADDRESS_FUNCTIONS[resolveFunctionName]?.run;
  if (typeof resolve !== 'function') {
    throw new FunctionError(FUNCTION_NAME, ERRORS.GENERAL_PROCESSING_ERROR);
  }
  try {
    const result = await resolve({ parameters: subFunctionParameters, configFile, esName });
    const esAddress = result?.esAddress ?? result?.['es-address'];
    if (!esAddress || typeof esAddress !== 'object') {
      throw new Error(ERRORS.UNKNOWN_ERROR_OCCURRED);
    }
    return esAddress;
  } catch (error) {
    throw new FunctionError(resolveFunctionName, toKnownMessage(error, ERRORS.UNKNOWN_ERROR_OCCURRED));
  }
}

/**
 * Creates the es-address instance of the DomainController from the resolved address.
 * service-records-policy is taken only if it exists.
 */
function toEsAddressEntry(esName, esAddress) {
  const entry = { 'es-name': esName };
  for (const field of ES_ADDRESS_FIELDS) {
    if (esAddress[field] !== undefined && esAddress[field] !== null) {
      entry[field] = esAddress[field];
    }
  }
  return entry;
}

async function writeEsAddress(connector, entry) {
  try {
    const { DomainController } = DatastoreName;
    const { EsAddress } = DomainControllerObjectType;
    const updated = await connector.update(DomainController, EsAddress, entry['es-name'], entry);
    if (!updated) {
      await connector.insert(DomainController, EsAddress, entry['es-name'], entry);
    }
  } catch (error) {
    logger.error(`${FUNCTION_NAME}: es-address ${entry['es-name']} could not be written: ${error.message}`);
    throw new FunctionError(FUNCTION_NAME, ERRORS.GENERAL_PROCESSING_ERROR);
  }
}

async function writeHistoricalError(erroredFunction, errorMessage) {
  const entry = {
    'errored-function': erroredFunction,
    'error-message': errorMessage,
    timestamp: new Date().toISOString(),
  };
  try {
    const connector = await DatastoreConnector.getInstance();
    await connector.insert(
      DatastoreName.DomainController,
      DomainControllerObjectType.HistoricalError,
      [entry['errored-function'], entry['error-message'], entry.timestamp].join(','),
      entry
    );
  } catch (error) {
    // The original error is returned to the requestor anyway
    logger.error(`${FUNCTION_NAME}: historical error could not be written: ${error.message}`);
  }
}

/**
 * @param {object} input
 * @param {object} input.configFile content of the configFile
 * @returns {Promise<'ok'>}
 * @throws {Error} with one of the messages in ErrorsEnum.js
 */
async function run(input) {
  try {
    const inputConfigFile = input?.configFile;
    if (!inputConfigFile || typeof inputConfigFile !== 'object' || Array.isArray(inputConfigFile)) {
      throw new FunctionError(FUNCTION_NAME, ERRORS.CONFIG_FILE_NOT_FOUND);
    }
    const connector = await getConnector();
    const { parameters, configFile } = await loadParameters(inputConfigFile);

    const resolveFunctionName = readResolveEsAddressFunctionName(parameters);
    const subFunctionParameters = readSubFunctionParameters(parameters, resolveFunctionName);

    for (const esName of readEsNames(parameters)) {
      const esAddress = await resolveEsAddress(resolveFunctionName, subFunctionParameters, configFile, esName);
      await writeEsAddress(connector, toEsAddressEntry(esName, esAddress));
    }
    return 'ok';
  } catch (error) {
    const erroredFunction = error instanceof FunctionError ? error.erroredFunction : FUNCTION_NAME;
    const errorMessage = error instanceof FunctionError ? error.message : ERRORS.GENERAL_PROCESSING_ERROR;
    logger.error(`${FUNCTION_NAME}: ${erroredFunction} failed: ${errorMessage}`);
    await writeHistoricalError(erroredFunction, errorMessage);
    throw new Error(errorMessage);
  }
}

async function getConnector() {
  try {
    return await DatastoreConnector.getInstance();
  } catch (error) {
    logger.error(`${FUNCTION_NAME}: DomainController not available: ${error.message}`);
    throw new FunctionError(FUNCTION_NAME, ERRORS.GENERAL_PROCESSING_ERROR);
  }
}

module.exports = { run };
