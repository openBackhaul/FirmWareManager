'use strict';

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * updateFirmwareResource: POST /update-firmware-resource
 * Spec: spec/Services/updateFirmwareResource/1.0.0
 *
 * Updates an existing FirmwareResource
 *
 * body Updatefirmwareresource_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/

function updateFirmwareResource(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            //extract input paramters from request body
            const {
                "firmware-resource-name": firmwareResourceName,
                "firmware-resource-version": firmwareResourceVersion,
                "server-label": serverLabel,
                "source-uri": sourceUri,
                "file-name": fileName
            } = body || {};

            // Validate key fields
            if (!firmwareResourceName.trim() ||
                !firmwareResourceVersion.trim()
            ) {
                logger.error('Required fields must not be empty');
                throw createHttpError(400, 'Required field must not be empty');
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
                }
            )
            if (firmwareResourceList.length === 0) {
                logger.error(`FirmwareResource does not exist with key: ${fwrKey}`);
                throw new createHttpError(404, `FirmwareResource does not exist with key: ${fwrKey}`);
            }

            // Check serverLabel exist
            if (serverLabel !== undefined) {
                const serverObjType = StorageObjectType.Server;
                const serverList = await connector.select(runningDS, serverObjType,
                    { label: { eq: serverLabel } })
                if (serverList.length === 0) {
                    logger.error(`Server does not exist with label: ${serverLabel}`);
                    throw new createHttpError(404, 'Server does not exist');
                }
            }

            // if server-label, source-uri, file-name not provided then take it from DB
            let firmwareResourceObj = structuredClone(firmwareResourceList[0]);
            const serverLabelTemp = serverLabel ?? firmwareResourceObj["server"];
            const sourceUriTemp = sourceUri ?? firmwareResourceObj["source-uri"];
            const fileNameTemp = fileName ?? firmwareResourceObj["file-name"];

            // Check combination exist in any FirmwareResource
            const combinationExist = await connector.select(runningDS, objType,
                {
                    and: [{ server: { eq: serverLabelTemp } },
                    { "source-uri": { eq: sourceUriTemp } },
                    { "file-name": { eq: fileNameTemp } }]
                }
            )
            if (combinationExist.length > 0) {
                //logger.error(`server-label: ${serverLabelTemp}, source-uri: ${sourceUriTemp},
                //    file-name: ${fileNameTemp} combination already documented`);
                logger.error(
                    `combination already documented in FirmwareResource: ${JSON.stringify(combinationExist)}`);
                throw new createHttpError(
                    422,
                    'server-label, source-uri, file-name combination already documented');
            }

            let rLock;
            let cLock;

            try {
                rLock = await connector.acquireLock(runningDS);
                cLock = await connector.acquireLock(candidateDS);
                await connector.copyDatastore(runningDS, candidateDS, rLock, cLock);

                if (serverLabel !== undefined) {
                    firmwareResourceObj["server"] = serverLabel;
                }
                if (sourceUri !== undefined) {
                    firmwareResourceObj["source-uri"] = sourceUri;
                }
                if (fileName !== undefined) {
                    firmwareResourceObj["file-name"] = fileName;
                }

                const result = await connector.update(candidateDS, objType, fwrKey,
                    firmwareResourceObj, cLock);
                if (!result) {
                    logger.error(`FirmwareResource Update failed with key: ${fwrKey}`);
                    throw createHttpError(500, `Update failed with key: ${fwrKey}`);
                }

                // TODO: Add validation here in next release

                await connector.copyDatastore(candidateDS, runningDS, cLock, rLock);
                logger.info(`FirmwareResource update successful with key: ${fwrKey}`);
            } catch (error) {
                logger.error(`Error while updating FirmwareResource with key: ${fwrKey}`, error);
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

module.exports = { updateFirmwareResource };