'use strict';

/**
 * p1ManageFirmware 1.0.0
 * Startup of the autonomous firmware management.
 *
 * Input: none.
 * Output: none while running. The promise ends in the endless p1Pulser and rejects with
 *   'Firmware management stopped' if a step fails.
 * Processing: instantiates the DomainController, then p1LoadEsAddresses, p1CreateDcFromStartupDS
 *   and p1Pulser. A failure of p1LoadEsAddresses or p1CreateDcFromStartupDS is written to the
 *   historical error list of the DomainController.
 */

const { DatastoreConnector } = require('@openbackhaul/datastore-connector');
const { run: p1LoadEsAddresses } = require('mw-sdn-p1-load-es-addresses');
const { run: p1CreateDcFromStartupDS } = require('mw-sdn-p1-create-dc-from-startup-ds');
const { run: p1Pulser } = require('mw-sdn-p1-pulser');
const logger = require('@openbackhaul/logging-service').getLogger();
const ERRORS = require('./ErrorsEnum');

const FUNCTION_NAME = 'p1ManageFirmware';

/**
 * @returns {Promise<void>} does not resolve while p1Pulser is running
 * @throws {Error} 'Firmware management stopped'
 */
async function run() {
  try {
    // Only the first call loads the datastores, a restart keeps their state
    const connector = await DatastoreConnector.getInstance(
      async () => require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json')
    );

    try {
      await p1LoadEsAddresses();
    } catch (error) {
      await connector.pushErrorLog(FUNCTION_NAME, 'firmware management stopped as ElasticSearch addresses could not be loaded');
      throw error;
    }

    try {
      await p1CreateDcFromStartupDS();
    } catch (error) {
      await connector.pushErrorLog(FUNCTION_NAME, 'firmware management stopped as initial DomainController data or StartupDS could not be loaded');
      throw error;
    }

    await p1Pulser();
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: ${ERRORS.FIRMWARE_MANAGEMENT_STOPPED}`);
    throw new Error(ERRORS.FIRMWARE_MANAGEMENT_STOPPED, { cause: error });
  }
}

module.exports = { run };
