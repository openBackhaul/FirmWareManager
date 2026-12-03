'use strict';

const { ERRORS } = require('./ErrorsEnum');
const { DatastoreConnector, DatastoreName, DomainControllerObjectType } = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
// TODO:using external packages:
// const { p1LoadEsAddresses: loadEsAddresses } = require('mw-sdn-p1-load-es-addresses');
// const { p1CreateDcFromStartupDs: createDcFromStartupDS } = require('mw-sdn-p1-create-dc-from-startup-ds');
// const { p1Pulser: startPulser } = require('mw-sdn-p1-pulser');



/**
 * Stub: loads ElasticSearch addresses and makes them available at the DomainController.
 * @returns {Promise<string>}
 */
async function p1LoadEsAddresses() {

  // Spec (interface.yaml): output success returns 'ok'
  return 'ok';
}

/**
 * Stub: builds up the DomainController data structure from ElasticSearch.
 * @returns {Promise<string>}
 */
async function p1CreateDcFromStartupDS() {
  // Stub implementation - to be replaced by the real mw-sdn-p1-create-dc-from-startup-ds package
  // Spec (interface.yaml): output success returns 'ok'
  return 'ok';
}

/**
 * Stub: cyclically invokes functions of all categories.
 * @returns {Promise<void>}
 */
async function p1Pulser() {
  // Stub implementation - to be replaced by the real mw-sdn-p1-pulser package.
  // In production this should keep running (never resolve) as it cycles through functions.
  return undefined;
}

/**
 * p1ManageFirmware 1.0.0
 * Startup of the autonomous firmware management
 *
 * Spec: spec/Functions/Administrative/p1ManageFirmware/1.0.0
 *
 * Input: none
 * Error: Firmware management stopped due to an error
 *   rejects with an Error whose message is one of ERRORS (ErrorsEnum.js)
 * Processing: p1LoadEsAddresses, p1CreateDcFromStartupDS, p1Pulser
 *
 * @param {object} [input] see Input above
 * @returns {Promise<*>} see the spec
 */
async function run(input) {
  let connector;
  try {
    connector = await DatastoreConnector.getInstance(
      async () => require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json')
    );

    // 1. Load ElasticSearch addresses
    await module.exports.p1LoadEsAddresses();

    // 2. Build DomainController from StartupDS
    await module.exports.p1CreateDcFromStartupDS();

    // TODOStart the pulser (cyclically invokes functions)

  } catch (error) {
      //// TODO: writeHistoricalError
    throw new Error(ERRORS.FIRMWARE_MANAGEMENT_STOPPED);
  }
}

module.exports = {
  run,
  p1LoadEsAddresses,
  p1CreateDcFromStartupDS,
  p1Pulser
};