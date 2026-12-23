'use strict';

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * createServer: POST /create-server
 * Spec: spec/Services/createServer/1.0.0
 *
 * Creates a new Server
 *
 * body Createserver_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/
function createServer(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            // Extract request body
            const { "server-label": serverLabel, ...rest } = body;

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

            // Check serverLabel already exists
            const serverList = await connector.select(runningDS, objType, { label: { eq: serverLabel } });
            if (serverList.length > 0) {
                logger.error(`Server already exists with label: ${serverLabel}`);
                throw createHttpError(409, 'Server already exists');
            }

            let rLock;
            let cLock;

            try {
                rLock = await connector.acquireLock(runningDS);
                cLock = await connector.acquireLock(candidateDS);
                await connector.copyDatastore(runningDS, candidateDS, rLock, cLock);

                // Insert data
                const serverObj = { "label": serverLabel, ...rest }
                const result = await connector.insert(candidateDS, objType, serverLabel, serverObj, cLock);
                if (!result) {
                    logger.error(`Insert server failed with label: ${serverLabel}`);
                    throw createHttpError(500, 'Insert failed');
                }

                // TODO: Trigger validation here in next release

                await connector.copyDatastore(candidateDS, runningDS, cLock, rLock);
                logger.info(`Server insert successful with label: ${serverLabel}`);
            } catch (error) {
                logger.error(`Error while inserting server with label: ${serverLabel}`, error);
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

module.exports = { createServer };
