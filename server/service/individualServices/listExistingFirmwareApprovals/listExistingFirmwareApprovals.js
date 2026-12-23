`use strict`;

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * listExistingFirmwareApprovals: POST /list-existing-firmware-approvals
 * Spec: spec/Services/listExistingFirmwareApprovals/1.0.0
 * 
 * Provides list of FirmwareApprovals
 *
 * body Listexistingfirmwareapprovals_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 **/
function listExistingFirmwareApprovals(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            // Extract request body
            const { "device-model-name": deviceModelName } = body;
             // -----Validate input fields-----
            if (!deviceModelName.trim()) {
                logger.error("Invalid device-model-name parameter");
                throw createHttpError(400, 
                    "Invalid device-model-name parameter");
            }

            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const objType = StorageObjectType.DeviceModel;
        
            const deviceModelList = await connector.select(runningDS, objType, 
                                                        {name: {eq: deviceModelName }});
            if(deviceModelList.length === 0) {
                logger.error(`DeviceModel does not exist with name: ${deviceModelName}`);
                throw createHttpError(404, 'DeviceModel does not exist');
            }

            const approvalList = Array.isArray(
                deviceModelList[0].approval
            ) ? deviceModelList[0].approval : [];

            const updatedApprovalList = [];
            for (let i = 0; i < approvalList.length; i++) {
                const approval = approvalList[i];
                // Validate approval type
                if (typeof approval !== "string") {
                    logger.warn(`Skipping invalid approval: ${approval}`);
                    continue;
                }

                const commaIndex = approval.indexOf(',');
                if (commaIndex <= 0 || commaIndex === approval.length - 1) {
                    logger.warn(`Skipping invalid approval: ${approval}`);
                    continue;
                }

                const firmwareResourceName = approval.slice(0, commaIndex);
                const firmwareResourceVersion = approval.slice(commaIndex + 1);

                updatedApprovalList.push({
                    "firmware-resource-name": firmwareResourceName,
                    "firmware-resource-version":firmwareResourceVersion})
            }

            resolve(updatedApprovalList);
        } catch (error) {
            reject(error);
        }
    });
}

module.exports = { listExistingFirmwareApprovals };