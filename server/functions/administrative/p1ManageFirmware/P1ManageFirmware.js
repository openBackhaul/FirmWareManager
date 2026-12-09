'use strict';

/**
 * p1ManageFirmware
 * Startup of the autonomous firmware management.
 */

const { DatastoreConnector } = require('@openbackhaul/datastore-connector');
const { run: p1LoadParameters } = require('mw-sdn-p1-load-parameters');
const { run: p1LoadEsAddresses } = require('mw-sdn-p1-load-es-addresses');
const { run: p1CreateDcFromStartupDS } = require('mw-sdn-p1-create-dc-from-startup-ds');
const logger = require('@openbackhaul/logging-service').getLogger();
const { ERRORS } = require('./ErrorsEnum');

const FUNCTION_NAME = 'p1ManageFirmware';

/**
 * @returns {Promise<void>}
 */
async function run() {
  try {
    // Only the first call loads the datastores, a restart keeps their state
    await DatastoreConnector.getInstance(
      async () => require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json')
    );

    // p1LoadEsAddresses expects the configFile from its caller
    const loadParametersResult = await p1LoadParameters({ 'function-name': FUNCTION_NAME });
    if (typeof loadParametersResult === 'string') {
      throw new Error(loadParametersResult);
    }
    const configFile = loadParametersResult?.['config-file'];
    if (!configFile || typeof configFile !== 'object' || Array.isArray(configFile)) {
      throw new Error('unknown error occurred');
    }
    await p1LoadEsAddresses({ configFile });

    await p1CreateDcFromStartupDS();

    // TODO: start p1Pulser once it is implemented
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: ${ERRORS.FIRMWARE_MANAGEMENT_STOPPED}`);
    // TODO: writeHistoricalError
    throw new Error(ERRORS.FIRMWARE_MANAGEMENT_STOPPED, { cause: error });
  }
}

module.exports = { run };
