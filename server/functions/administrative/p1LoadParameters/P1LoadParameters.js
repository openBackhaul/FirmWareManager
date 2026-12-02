'use strict';

const fs = require('fs');
const path = require('path');
const { ERRORS } = require('./ErrorsEnum');

let logger;
try {
  logger = require('../../../service/LoggingService.js').getLogger();
} catch (e) {
  // Fallback if pino/LoggingService is not available
  logger = {
    error: (...args) => console.error('[p1LoadParameters]', ...args),
    info: (...args) => console.info('[p1LoadParameters]', ...args)
  };
}

/**
 * Validates that the configFile has the expected schema.
 * It must contain `core-model-1-4:control-construct` with
 * `profile-collection.profile` as an array.
 *
 * @param {object} configFile - Control-construct object to validate
 * @returns {boolean} `true` if the schema is valid, `false` otherwise
 */
function isConfigSchemaValid(configFile) {
  if (!configFile || typeof configFile !== "object") {
    return false;
  }
  const controlConstruct = configFile["core-model-1-4:control-construct"] || configFile;
  const profileCollection = (controlConstruct || {})["profile-collection"] || {};
  return Array.isArray(profileCollection.profile);
}

/**
 * Extracts the parameters of the requested function from the configFile.
 * Searches in `profile-collection.profile` for the profile whose
 * `function-profile-capability.function-name` matches `functionName`.
 *
 * @param {object} configFile - Valid control-construct object
 * @param {string} functionName - Name of the function to look for
 * @returns {object} The `function-profile-capability` object of the found function
 * @throws {Error} With message 'Function profile not found' if the profile does not exist
 */
function loadFunctionParameters(configFile, functionName) {
  if (!configFile || typeof configFile !== "object") {
    throw new Error('Function profile not found');
  }
  const controlConstruct = configFile["core-model-1-4:control-construct"] || configFile;
  const profileCollection = (controlConstruct || {})["profile-collection"] || {};
  const profiles = Array.isArray(profileCollection.profile) ? profileCollection.profile : [];

  const profile = profiles.find((p) => {
    const capability =
      p && p["function-profile-1-0:function-profile-pac"]
        ? p["function-profile-1-0:function-profile-pac"]["function-profile-capability"]
        : undefined;
    return capability && capability["function-name"] === functionName;
  });

  if (!profile) {
    throw new Error('Function profile not found');
  }

  return profile["function-profile-1-0:function-profile-pac"]["function-profile-capability"];
}

/**
 * Loads the default configuration file from the path
 * `server/database/config.json` relative to the package.
 *
 * @returns {object} Parsed JSON object of the default config
 * @throws {Error} If the file does not exist or contains invalid JSON
 */
function loadDefaultConfig() {
  const configPath = path.resolve(__dirname, '../../../database/config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw);
}

/**
 * Loads the parameters of a function from the configFile.
 *
 * Request:
 * {
 *   functionName: "p1StreamPmData",
 *   configFile?: <control-construct object>
 * }
 *
 * Response:
 * {
 *   parameters: <function-profile-capability>,
 *   configFile: <control-construct>
 * }
 *
 * @param {object} request - Request object
 * @param {string} request.functionName - Name of the function (or key "function-name")
 * @param {object} [request.configFile] - Optional configFile; if omitted, server/database/config.json is used
 * @returns {Promise<{parameters: object, configFile: object}>} Function parameters and the configFile used
 * @throws {Error} 'function name not provided' if functionName is missing
 * @throws {Error} 'config file not accessible' if the default config cannot be read
 * @throws {Error} 'config file contains invalid JSON' if the default config has invalid JSON
 * @throws {Error} 'config file schema validation failed' if the schema is invalid
 * @throws {Error} 'function profile not found' if the function does not exist in the config
 * @throws {Error} 'general processing error' for unexpected errors
 */
async function run(request) {
  try {
    if (!request || typeof request !== "object") {
      throw new Error(ERRORS.ERR_UNKNOWN);
    }
    const functionName = request.functionName || request["function-name"];

    if (!functionName) {
      logger.error("functionName is not provided in the request");
      throw new Error(ERRORS.ERR_FUNCTION_NAME_NOT_PROVIDED);
    }

    let configFile = request.configFile || request["config-file"];

    if (!configFile) {
      try {
        configFile = loadDefaultConfig();
      } catch (error) {
        if (error instanceof SyntaxError) {
          logger.error("Config file contains invalid JSON:", error);
          throw new Error(ERRORS.ERR_INVALID_JSON);
        }
        logger.error("Error occurred while loading config file:", error);
        throw new Error(ERRORS.ERR_CONFIG_NOT_ACCESSIBLE);
      }
    }

    if (!isConfigSchemaValid(configFile)) {
      logger.error("Config file schema validation failed. Expected 'core-model-1-4:control-construct' with 'profile-collection.profile' array.");
      throw new Error(ERRORS.ERR_INVALID_SCHEMA);
    }

    let parameters;
    try {
      parameters = loadFunctionParameters(configFile, functionName);
    } catch (error) {
      const message = String((error && error.message) || "");
      if (message.includes("Function profile not found")) {
        logger.error(`Function profile not found for functionName: ${functionName}, error: ${message}`);
        throw new Error(ERRORS.ERR_FUNCTION_NOT_FOUND);
      }
      logger.error("Unexpected error occurred while loading function parameters:", error);
      throw new Error(ERRORS.ERR_UNKNOWN);
    }

    return {
      parameters,
      configFile
    };
  } catch (error) {
    const message = String((error && error.message) || "");
    if (ERRORS.knownErrors.has(message)) {
      logger.error(`Error in p1LoadParameters: ${message}`);
      throw new Error(message);
    }
    logger.error("Unexpected error in p1LoadParameters:", error);
    throw new Error(ERRORS.ERR_UNKNOWN);
  }
}

module.exports = { run };