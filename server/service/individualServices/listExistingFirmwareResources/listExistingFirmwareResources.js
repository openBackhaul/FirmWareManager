`use strict`;

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

/**
 * listExistingFirmwareResources: POST /list-existing-firmware-resources
 * Spec: spec/Services/listExistingFirmwareResources/1.0.0
 * 
 * Provides list of FirmwareResource definitions
 *
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 **/
function listExistingFirmwareResources(user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const objType = StorageObjectType.FirmwareResource;
        
            const FirmwareResourceList = await connector.select(runningDS, objType, {})
            resolve(FirmwareResourceList);
        } catch (error) {
            reject(error);
        }
    });
}

module.exports = { listExistingFirmwareResources };