'use strict';

const errorValues = {
  ERR_UNKNOWN: 'unknown error occurred',
  ERR_FUNCTION_NAME_NOT_PROVIDED: 'function name not provided',
  ERR_CONFIG_NOT_ACCESSIBLE: 'configFile not found or not accessible',
  ERR_INVALID_JSON: 'configFile is not valid JSON',
  ERR_INVALID_SCHEMA: 'configFile does not conform to the expected schema',
  ERR_FUNCTION_NOT_FOUND: 'functionName not found in configFile'
};

const ERRORS = Object.freeze({ ...errorValues });

module.exports = { ERRORS };