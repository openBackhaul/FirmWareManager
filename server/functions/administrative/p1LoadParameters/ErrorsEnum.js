'use strict';

const errorValues = {
  ERR_UNKNOWN: 'general processing error',
  ERR_FUNCTION_NAME_NOT_PROVIDED: 'function name not provided',
  ERR_CONFIG_NOT_ACCESSIBLE: 'config file not accessible',
  ERR_INVALID_JSON: 'config file contains invalid JSON',
  ERR_INVALID_SCHEMA: 'config file schema validation failed',
  ERR_FUNCTION_NOT_FOUND: 'function profile not found'
};

const ERRORS = Object.freeze({
  ...errorValues,
  knownErrors: new Set(Object.values(errorValues))
});

module.exports = { ERRORS };