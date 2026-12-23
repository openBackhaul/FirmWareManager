'use strict';
const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

/**
 * listExistingDeviceGroups: POST /list-existing-device-groups
 * Spec: spec/Services/listExistingDeviceGroups/1.0.0
 *
 * Provides list of DeviceGroups
 *
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]'
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 *
 * Generated stub. Replace it with the implementation.
 **/
async function listExistingDeviceGroups(user, originator, xCorrelator, traceIndicator, customerJourney) {
  const connector = await DatastoreConnector.getInstance(
    async () => require('../../../lib/datastore-connector/test/fixtures/initial-datastores.json')
  );
  const deviceGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {});
  return deviceGroups.map(deviceGroup => ({
    'device-group-label': deviceGroup.label,
    'device-model-name': deviceGroup['device-model'],
  }));
}

module.exports = { listExistingDeviceGroups };
