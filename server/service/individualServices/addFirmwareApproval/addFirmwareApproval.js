'use strict';

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * addFirmwareApproval: POST /add-firmware-approval
 * Spec: spec/Services/addFirmwareApproval/1.0.0
 *
 * Adds a FirmwareApproval to a DeviceModel
 *
 * body Addfirmwareapproval_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/

function addFirmwareApproval(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            //extract input paramters from request body
            const {
                "device-model-name": deviceModelName,
                "firmware-resource-name": firmwareResourceName,
                "firmware-resource-version": firmwareResourceVersion
            } = body || {};

            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const candidateDS = DatastoreName.Candidate;
            const dmObjType = StorageObjectType.DeviceModel;
        
            // Check DeviceModel exist
            const deviceModelList = await connector.select(runningDS, dmObjType, 
                                                        {name: {eq: deviceModelName }});
            if(deviceModelList.length === 0) {
                logger.error(
                    `DeviceModel does not exist with name: ${deviceModelName}`);
                throw createHttpError(404, 
                    `DeviceModel does not exist with name: ${deviceModelName}`);
            }
            
            const fwrObjType = StorageObjectType.FirmwareResource;
            const fwrKey = `${firmwareResourceName},${firmwareResourceVersion}`;

            // Check FirmwareResource exist
            const firmwareResourceList = await connector.select(runningDS, fwrObjType, 
                {and:[{ name: { eq: firmwareResourceName }},
                { version: { eq: firmwareResourceVersion }}]}
            )
            if(firmwareResourceList.length === 0) {
                logger.error(`FirmwareResource does not exist with key: ${fwrKey}`);
                throw new createHttpError(404, `FirmwareResource does not exist with key: ${fwrKey}`);
            }
            
            // Check the given firmwareResourceName and firmwareResourceVersion combination
            //  is already approved for given DeviceModel
            const deviceModel = deviceModelList[0]
            if (Array.isArray(deviceModel.approval) &&
                deviceModel.approval.includes(fwrKey)) {
                logger.error(
                        `FirmwareResource already approved for DeviceModel name: ${deviceModelName}`);
                resolve();
                return;
            }

            let rLock;
            let cLock;
            
            try {
                rLock = await connector.acquireLock(runningDS);
                cLock = await connector.acquireLock(candidateDS);
                await connector.copyDatastore(runningDS, candidateDS, rLock, cLock);

                // Fetch Device Model for candidateDS
                const deviceModelListCS = await connector.select(candidateDS, dmObjType, 
                                                                {name: {eq: deviceModelName }});
                if(deviceModelListCS.length === 0) {
                    logger.error(
                        `DeviceModel does not exist in candidateDS with name: ${deviceModelName}`);
                    throw createHttpError(404, 
                        `DeviceModel does not exist in candidateDS with name: ${deviceModelName}`);
                }
                // Appends combination of firmwareResourceName and firmwareResourceVersion
                // to [approval] at the given DeviceModel
                const deviceModelCS = structuredClone(deviceModelListCS[0]);
                
                if (!Array.isArray(deviceModelCS.approval)) {
                    deviceModelCS.approval = [];
                }

                if (!deviceModelCS.approval.includes(fwrKey)) {
                    deviceModelCS.approval.push(fwrKey);
                    const updateResult = await connector.update(candidateDS,dmObjType,
                                                deviceModelCS.name, deviceModelCS, cLock);
                    if (!updateResult) {
                        logger.error(
                            `DeviceModel update failed with key: ${deviceModelCS.name}`
                        );

                        throw createHttpError(
                            500,
                            `DeviceModel update failed with key: ${deviceModelCS.name}`
                        );
                    }
                }
                
                // TODO: Trigger validation here in next release

                await connector.copyDatastore(candidateDS, runningDS, cLock, rLock);
                logger.info(
                    `FirmwareResource: ${fwrKey} added to [approval] of DeviceModel: ${deviceModelName}`);
            } catch (error) {
                logger.error(`Error while adding ${fwrKey} in DeviceModel approval`, error);
                throw error;
            }
            finally {
                if (cLock) {
                    await connector.releaseLock(cLock);
                }
                if (rLock) {
                    await connector.releaseLock(rLock);
                }
            }

            resolve();
        } catch (error) {
            reject(error);
        }
    })
}

module.exports = { addFirmwareApproval };