'use strict';

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * deleteFirmwareResource: POST /delete-firmware-resource
 * Spec: spec/Services/deleteFirmwareResource/1.0.0
 *
 * Deletes an existing FirmwareResource
 *
 * body Deletefirmwareresource_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/

function deleteFirmwareResource(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            //extract input paramters from request body
            const {
                "firmware-resource-name": firmwareResourceName,
                "firmware-resource-version": firmwareResourceVersion
            } = body || {};

            // Validate key fields
            if (!firmwareResourceName.trim() ||
                !firmwareResourceVersion.trim()
            ) {
                logger.error('Required fields must not be empty');
                throw createHttpError(400, 'Required fields must not be empty');
            }
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const candidateDS = DatastoreName.Candidate;
            const objType = StorageObjectType.FirmwareResource;
            const fwrKey = `${firmwareResourceName},${firmwareResourceVersion}`;

            // Check FirmwareResource exist
            const firmwareResourceList = await connector.select(runningDS, objType,
                {
                    and: [{ name: { eq: firmwareResourceName } },
                    { version: { eq: firmwareResourceVersion } }]
                });
            if (!firmwareResourceList || firmwareResourceList.length === 0) {
                logger.error(`FirmwareResource does not exist with key: ${fwrKey}`);
                throw createHttpError(404, `FirmwareResource does not exist with key: ${fwrKey}`);
            }

            // Check the given firmwareResourceName and firmwareResourceVersion
            // referenced in DeviceGroup targetFirmwareList
            const deviceGroupObjType = StorageObjectType.DeviceGroup;
            const deviceGroupList = await connector.select(runningDS, deviceGroupObjType, {});
            const referenceObject = deviceGroupList.filter(
                (dg) =>
                    (dg["target-firmware-list"] || []).some(
                        (item) => item.resource === fwrKey
                    )
            )
                .map((dg) => ({
                    "device-group-label": dg.label
                }));

            if (referenceObject.length > 0) {
                logger.error(
                    `FirmwareResource with key: ${fwrKey} is referenced by ${JSON.stringify(referenceObject)}`);
                throw new createHttpError(
                    463,
                    `FirmwareResource with key: ${fwrKey} is referenced by ${JSON.stringify(referenceObject)}`
                );
            }

            let rLock;
            let cLock;

            try {
                rLock = await connector.acquireLock(runningDS);
                cLock = await connector.acquireLock(candidateDS);
                await connector.copyDatastore(runningDS, candidateDS, rLock, cLock);

                // Fetch Device Models
                const dmObjType = StorageObjectType.DeviceModel;
                const deviceModelList = await connector.select(candidateDS, dmObjType, {});

                // Check the given firmwareResourceName and firmwareResourceVersion combination
                // from DeviceModel approval array and remove the firmware resource key
                for (let i = 0; i < deviceModelList.length; i++) {
                    const deviceModel = structuredClone(deviceModelList[i]);

                    if (Array.isArray(deviceModel.approval) &&
                        deviceModel.approval.includes(fwrKey)) {
                        deviceModel.approval = deviceModel.approval.filter(
                            (approval) => approval !== fwrKey);

                        const updateResult = await connector.update(candidateDS, dmObjType,
                            deviceModel.name, deviceModel, cLock);
                        if (!updateResult) {
                            logger.error(
                                `DeviceModel update failed with key: ${deviceModel.name}`
                            );

                            throw createHttpError(
                                500,
                                `DeviceModel update failed with key: ${deviceModel.name}`
                            );
                        }

                        logger.info(
                            `FirmwareResource key: ${fwrKey} removed from DeviceModel: ${deviceModel.name}`);
                    }
                }

                // Delete FirmwareResource
                const result = await connector.delete(candidateDS, objType, fwrKey, cLock);
                if (!result) {
                    logger.error(`FirmwareResource delete failed with key: ${fwrKey}`);
                    throw createHttpError(500, `Delete failed with key: ${fwrKey}`);
                }

                // TODO: Add validation here in next release

                await connector.copyDatastore(candidateDS, runningDS, cLock, rLock);
                logger.info(`FirmwareResource delete successful with key: ${fwrKey}`);
            } catch (error) {
                logger.error(`Error while deleting FirmwareResource with key: ${fwrKey}`, error);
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

module.exports = { deleteFirmwareResource };