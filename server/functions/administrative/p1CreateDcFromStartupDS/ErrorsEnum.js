'use strict';

// TODO: the configFile and functionName messages are unused, p1LoadParameters errors are passed through.
const ERRORS = Object.freeze({
  CONFIG_FILE_NOT_ACCESSIBLE: 'configFile not found or not accessible',
  CONFIG_FILE_INVALID_JSON: 'configFile is not valid JSON',
  CONFIG_FILE_INVALID_SCHEMA: 'configFile does not conform to the expected schema',
  FUNCTION_NAME_NOT_FOUND: 'functionName not found in configFile',
  UNKNOWN_ERROR: 'unknown error occurred',
  ES_CLIENT_NOT_FOUND: 'ElasticSearchClient not found in DomainController',
  DATA_STORE_URL_INVALID: 'dataStoreUrl invalid',
  ES_READ_ERROR: 'ElasticSearch read error',
  DOMAIN_CONTROLLER_NOT_FOUND: 'DomainController data not found in ElasticSearch',
  GENERAL_PROCESSING_ERROR: 'general processing error',
});

module.exports = { ERRORS };
