'use strict';

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * deleteServer: POST /delete-server
 * Spec: spec/Services/deleteServer/1.0.0
 *
 * Deletes an existing Server
 *
 * body Deleteserver_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/
function deleteServer(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            // Extract request body
            const { "server-label": serverLabel } = body;

            // Validate key fields
            if (!serverLabel.trim()) {
                logger.error('server-label field must not be empty');
                throw createHttpError(400, 'server-label field must not be empty');
            }
            // Instantiate the connector
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const candidateDS = DatastoreName.Candidate;
            const objType = StorageObjectType.Server;

            // Check serverLabel
            const serverList = await connector.select(runningDS, objType, { label: { eq: serverLabel } });
            if (serverList.length === 0) {
                logger.error(`Server does not exist with label: ${serverLabel}`);
                throw createHttpError(404, 'Server does not exist');
            }

            // Check serverLabel exist in FirmwareResource
            const fwRObjType = StorageObjectType.FirmwareResource;
            const referenceObject = await connector.select(runningDS, fwRObjType,
                { server: { eq: serverLabel } });
            if (referenceObject.length > 0) {
                logger.error(
                    `Server label: ${serverLabel} found in firmware-resource: ${JSON.stringify(referenceObject)}`);
                throw new createHttpError(463,
                    `Server label found in firmware-resource: ${JSON.stringify(referenceObject)}`);
            }

            let rLock;
            let cLock;

            try {
                rLock = await connector.acquireLock(runningDS);
                cLock = await connector.acquireLock(candidateDS);
                await connector.copyDatastore(runningDS, candidateDS, rLock, cLock);

                // Delete record server based on serverLabel
                const result = await connector.delete(candidateDS, objType, serverLabel, cLock);
                if (!result) {
                    logger.error(`Delete server failed with label: ${serverLabel}`);
                    throw createHttpError(500, 'Delete server failed');
                }

                // TODO: Add validation here in next release

                await connector.copyDatastore(candidateDS, runningDS, cLock, rLock);
                logger.info(`Server delete successful with label: ${serverLabel}`);
            } catch (error) {
                logger.error(`Error while deleting server with label: ${serverLabel}`, error);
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
};

module.exports = { deleteServer };
