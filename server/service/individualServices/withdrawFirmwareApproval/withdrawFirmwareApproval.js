'use strict';

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * withdrawFirmwareApproval: POST /withdraw-firmware-approval
 * Spec: spec/Services/withdrawFirmwareApproval/1.0.0
 *
 * Withdraws a FirmwareApproval from a DeviceModel
 *
 * body Withdrawfirmwareapproval_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/

function withdrawFirmwareApproval(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            //extract input paramters from request body
            const {
                "device-model-name": deviceModelName,
                "firmware-resource-name": firmwareResourceName,
                "firmware-resource-version": firmwareResourceVersion
            } = body || {};

            // -----Validate input fields-----
            if (!deviceModelName.trim() || 
                !firmwareResourceName.trim() ||
                !firmwareResourceVersion.trim()) {
                logger.error("Invalid or missing mandatory input parameters");
                throw createHttpError(400, 
                    "Invalid or missing mandatory input parameters");
            }

            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const candidateDS = DatastoreName.Candidate;
            const dmObjType = StorageObjectType.DeviceModel;

            // Check DeviceModel exist
            const deviceModelList = await connector.select(runningDS, dmObjType,
                { name: { eq: deviceModelName } }
            );
            if (deviceModelList.length === 0) {
                logger.error(
                    `DeviceModel does not exist with name: ${deviceModelName}`);
                throw createHttpError(404,
                    `DeviceModel does not exist with name: ${deviceModelName}`);
            }

            const fwrKey = `${firmwareResourceName},${firmwareResourceVersion}`;

            // Check the given firmwareResourceName and firmwareResourceVersion combination
            //  is already approved for given DeviceModel
            const deviceModel = deviceModelList[0];
            if (!Array.isArray(deviceModel.approval) ||
                !deviceModel.approval.includes(fwrKey)) {
                logger.error(
                    `FirmwareResource key:${fwrKey} does not exist in DeviceModel: ${deviceModelName}`);
                throw createHttpError(404,
                    `FirmwareResource does not exist in DeviceModel: ${deviceModelName}`);
            }

            let rLock;
            let cLock;

            try {
                rLock = await connector.acquireLock(runningDS);
                cLock = await connector.acquireLock(candidateDS);
                await connector.copyDatastore(runningDS, candidateDS, rLock, cLock);

                // Fetch Device Model for candidateDS
                const deviceModelListCS = await connector.select(candidateDS, dmObjType,
                    { name: { eq: deviceModelName } }
                );
                if (deviceModelListCS.length === 0) {
                    logger.error(
                        `DeviceModel does not exist in candidateDS with name: ${deviceModelName}`);
                    throw createHttpError(404,
                        `DeviceModel does not exist in candidateDS with name: ${deviceModelName}`);
                }
                const deviceModelCS = structuredClone(deviceModelListCS[0]);
                if (!Array.isArray(deviceModelCS.approval)) {
                    deviceModelCS.approval = [];
                }

                // Check the given firmwareResourceName and firmwareResourceVersion combination
                // from DeviceModel approval array and remove the firmware resource key
                if (deviceModelCS.approval.includes(fwrKey)) {
                    deviceModelCS.approval = deviceModelCS.approval.filter(
                        (approval) => approval !== fwrKey);

                    const updateResult = await connector.update(candidateDS, dmObjType,
                        deviceModelCS.name, deviceModelCS, cLock
                    );
                    if (!updateResult) {
                        logger.error(
                            `DeviceModel update failed with key: ${deviceModelCS.name}`
                        );

                        throw createHttpError(
                            500,
                            `DeviceModel update failed with key: ${deviceModelCS.name}`
                        );
                    }

                    logger.info(
                        `FirmwareResource removed from DeviceModel: ${deviceModelCS.name}`
                    );
                }

                // Delete the given firmwareResourceName and firmwareResourceVersion
                // referenced in DeviceGroup targetFirmwareList and device firmwareList

                const dgObjType = StorageObjectType.DeviceGroup;
                const deviceObjType = StorageObjectType.Device;
                // Fetch all DeviceGroups
                const deviceGroupList = await connector.select(candidateDS, dgObjType, {});

                // Traverse DeviceGroups one by one
                for (let dgIndex = 0; dgIndex < deviceGroupList.length; dgIndex++) {
                    const deviceGroup = structuredClone(deviceGroupList[dgIndex]);

                    // Check whether target-firmware-list contains fwrKey
                    const targetFirmwareList = Array.isArray(
                                                    deviceGroup["target-firmware-list"]
                                                ) ? deviceGroup["target-firmware-list"] : [];
                    
                    // Remove fwrKey from target-firmware-list
                    const updatedTargetFirmwareList = targetFirmwareList.filter(
                        firmware => firmware?.resource !== fwrKey
                    );

                    // Update DeviceGroup with firmware resource and 
                    // skip update deviceGroup if firmware resource does not exist
                    if (updatedTargetFirmwareList.length < targetFirmwareList.length) {
                        // Remove fwrKey from target-firmware-list
                        deviceGroup["target-firmware-list"] = updatedTargetFirmwareList;

                        // Update DeviceGroup in Candidate datastore
                        const dgUpdateResult = await connector.update(candidateDS, dgObjType,
                            deviceGroup.label, deviceGroup, cLock
                        );
                        if (!dgUpdateResult) {
                            logger.error(
                                `["target-firmware-list"] update failed with label: ${deviceGroup.label}`
                            );

                            throw createHttpError(
                                500,
                                `DeviceGroup["target-firmware-list"] update failed`
                            );
                        }
                        logger.info(`FirmwareResource removed from DeviceGroup: ${deviceGroup.label}`);
                    }

                    // Fetch devices associated with this DeviceGroup
                    const deviceDgList = Array.isArray(deviceGroup.device)
                                        ? deviceGroup.device : [];
                    // Traverse each device and delete device ["firmware-list"] 
                    // if it matching firmwareResourceName and firmwareResourceVersion
                    for (let deviceIndex = 0; deviceIndex < deviceDgList.length; deviceIndex++) {
                        // Supports both string and object device references
                        const mountName = deviceDgList[deviceIndex];
                        if (!mountName) {
                            continue;
                        }

                        // Fetch Device based on mount-name
                        const deviceTemp = await connector.select(candidateDS, deviceObjType,
                            { "mount-name": { eq: mountName } }
                        );
                        if (deviceTemp.length === 0) {
                            logger.warn(`Device not found with mount-name: ${mountName}`);
                            continue;
                        }
                        const device = structuredClone(deviceTemp[0]);
                        const firmwareList = Array.isArray(
                                                            device["firmware-list"]
                                                        ) ? device["firmware-list"] : [];

                        // Remove matching firmwareResourceName and firmwareResourceVersion
                        const updatedFirmwareList = firmwareList.filter(
                            firmware =>
                                !(
                                    firmware?.name === firmwareResourceName &&
                                    firmware?.version === firmwareResourceVersion
                                )
                        );

                        // Skip update if firmware does not exist
                        if (updatedFirmwareList.length === firmwareList.length) {
                            continue;
                        }

                        device["firmware-list"] = updatedFirmwareList;

                        // Update Device in Candidate datastore
                        const deviceUpdateResult = await connector.update(candidateDS,
                            deviceObjType, device["mount-name"], device, cLock
                        );
                        if (!deviceUpdateResult) {
                            logger.error(
                                `device["firmware-list"] update failed with label: ${device["mount-name"]}`
                            );

                            throw createHttpError(
                                500,
                                `device["firmware-list"] update failed with mount-name: ${device["mount-name"]}`
                            );
                        }
                    }
                }

                // TODO: Trigger validation here in next release

                await connector.copyDatastore(candidateDS, runningDS, cLock, rLock);
                logger.info(
                    `withdrawFirmwareApproval, FirmwareResource: ${fwrKey} delete successful`);
            } catch (error) {
                logger.error(`Error while executing withdrawFirmwareApproval`, error);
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

module.exports = { withdrawFirmwareApproval };