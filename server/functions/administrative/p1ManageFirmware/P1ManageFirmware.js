'use strict';

/**
 * p1ManageFirmware 1.0.0
 * Startup of the autonomous firmware management.
 *
 * Spec: spec/Functions/Administrative/p1ManageFirmware/1.0.0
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
 * Runs one step; on failure writes errorMessage to the historical error list and rethrows.
 */
async function runStep(connector, step, errorMessage) {
  try {
    return await step();
  } catch (error) {
    try {
      await connector.pushErrorLog(FUNCTION_NAME, errorMessage);
    } catch (pushError) {
      // the original error is still thrown below
      logger.error({ err: pushError }, `${FUNCTION_NAME}: historical error could not be written`);
    }
    throw error;
  }
}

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

    await runStep(connector, p1LoadEsAddresses, ERRORS.ES_ADDRESSES_NOT_LOADED);

    await runStep(connector, p1CreateDcFromStartupDS, ERRORS.DOMAIN_CONTROLLER_NOT_LOADED);

    // Endless: only a rejection ('Pulser stopped') gets past it
    await p1Pulser();
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: ${ERRORS.FIRMWARE_MANAGEMENT_STOPPED}`);
    throw new Error(ERRORS.FIRMWARE_MANAGEMENT_STOPPED, { cause: error });
  }
}

module.exports = { run };
