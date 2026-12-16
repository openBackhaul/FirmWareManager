`use strict`;

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * listDeviceModelsWithoutApprovals: POST /list-device-models-without-approvals
 * Spec: spec/Services/listDeviceModelsWithoutApprovals/1.0.0
 * 
 * Provides list of DeviceModels that do not have any Approvals
 *
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 **/
function listDeviceModelsWithoutApprovals(user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const objType = StorageObjectType.DeviceModel;
        
            const deviceModelList = await connector.select(runningDS, objType, {});
            if(deviceModelList.length === 0) {
                logger.error("DeviceModel does not exist");
                throw createHttpError(404, 'DeviceModel does not exist');
            }

            const deviceModelsWithoutApproval = deviceModelList.filter(
                    (deviceModel) => !Array.isArray(deviceModel.approval) ||
                        deviceModel.approval.length === 0
                ).map((deviceModel) => deviceModel.name);    

            resolve(deviceModelsWithoutApproval);
        } catch (error) {
            reject(error);
        }
    });
}

module.exports = { listDeviceModelsWithoutApprovals };