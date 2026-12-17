'use strict';

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType,
    DomainControllerObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require("http-errors");

/**
 * deleteDeviceModel: POST /delete-device-model
 * Spec: spec/Services/deleteDeviceModel/1.0.0
 *
 * Deletes an existing DeviceModel
 *
 * body Deletedevicemodel_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/

async function deleteDeviceModel(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            //extract input paramters from request body
            const {
                "device-model-name": deviceModelName
            } = body || {};

            // Validate key fields
            if (!deviceModelName.trim()) {
                logger.error('Required device-model-name field must not be empty');
                throw createHttpError(400, 'Required device-model-name field must not be empty');
            }
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const dmObjType = StorageObjectType.DeviceModel;

            // Check DeviceModel exist
            const deviceModelList = await connector.select(runningDS, dmObjType,
                { name: { eq: deviceModelName } }
            );
            if (deviceModelList.length === 0) {
                logger.error(`DeviceModel does not exist with name: ${deviceModelName}`);
                throw createHttpError(404, 'DeviceModel does not exist');
            }
            
            // Fetch Devices with device.deviceModel === deviceModelName
            const deviceObjType = StorageObjectType.Device;
            const deviceDmList = await connector.select(runningDS, deviceObjType, 
                                            {"device-model": {eq: deviceModelName}}
            );
            if (deviceDmList.length > 0) {
                const deviceName = deviceDmList[0]["mount-name"];
                logger.error(
                    `Device: ${deviceName} exist with DeviceModelName: ${deviceModelName}`);
                throw createHttpError(463, 
                    `Device: ${deviceName} exists with given DeviceModel Name`);
            }

            // ----- Start deleting DeviceModel and referencing DeviceGroups-----
            await deleteDeviceModelAndAssociatedDeviceGroups(connector, runningDS, deviceModelName);

            // Delete hardwareExtractionFunction if deviceModelName found
            const hwResult = await deleteHardwareExtractionFunction(connector, deviceModelName);
            if (hwResult) {
                logger.info(
                    `hardwareExtractionFunction instance deleted successfully with deviceModelName: ${deviceModelName}`);
            }
 
            // Delete firmwareExtractionFunction if deviceModelName found
            const fwResult = await deleteFirmwareExtractionFunction(connector, deviceModelName);
            if (fwResult) {
                logger.info(
                    `firmwareExtractionFunction instance deleted successfully with deviceModelName: ${deviceModelName}`);
            }

            resolve();
        } catch (error) {
            reject(error);
        }
    })
}

async function deleteDeviceModelAndAssociatedDeviceGroups(connector, runningDS, deviceModelName) {

    let rLock;
    let cLock;

    try {
        const candidateDS = DatastoreName.Candidate;
        const dmObjType = StorageObjectType.DeviceModel;
        const dgObjType = StorageObjectType.DeviceGroup;

        // Acquire RunningDS lock
        rLock = await connector.acquireLock(runningDS);

        // Acquire CandidateDS lock
        cLock = await connector.acquireLock(candidateDS);

        // Copy RunningDS to CandidateDS
        const copyToCandidateResult = await connector.copyDatastore(
            runningDS, candidateDS, rLock, cLock
        );
        if (copyToCandidateResult === false) {
            throw createHttpError(500, 'Failed to copy RunningDS to CandidateDS');
        }

        // Fetch DeviceGroups referencing the given DeviceModel
        const deviceGroupDmList = await connector.select(
            candidateDS, dgObjType, {"device-model": {eq: deviceModelName} }
        );

        // Delete associated DeviceGroups one after another
        for (let i = 0; i < deviceGroupDmList.length; i++) {

            const deviceGroupLabel = deviceGroupDmList[i].label;

            const dgDeleteResult = await connector.delete(
                candidateDS, dgObjType, deviceGroupLabel, cLock
            );
            if (!dgDeleteResult) {
                logger.error(
                    `DeviceGroup delete failed with label: ${deviceGroupLabel}`
                );
                throw createHttpError(500, 'DeviceGroup delete failed');
            }
        }

        // Delete DeviceModel
        const dmDeleteResult = await connector.delete(
            candidateDS, dmObjType, deviceModelName, cLock
        );
        if (!dmDeleteResult) {
            logger.error(
                `DeviceModel delete failed with name: ${deviceModelName}`
            );
            throw createHttpError(500, 'DeviceModel delete failed');
        }

        // TODO: Trigger validation here in next release

        // Copy CandidateDS to RunningDS
        const copyToRunningResult = await connector.copyDatastore(
            candidateDS, runningDS, cLock, rLock
        );
        if (copyToRunningResult === false) {
            throw createHttpError(
                500,
                'Failed to copy CandidateDS to RunningDS'
            );
        }

        logger.info(
            `DeviceModel deleted successfully with name: ${deviceModelName}`
        );

    } catch (error) {
        logger.error(
            `Error while deleting DeviceModel with name: ${deviceModelName}`, error
        );

        throw error;

    } finally {
        // Release CandidateDS lock
        if (cLock) {
            try {
                await connector.releaseLock(cLock);
            } catch (error) {
                logger.error('Failed to release CandidateDS lock', error);
            }
        }

        // Release RunningDS lock
        if (rLock) {
            try {
                await connector.releaseLock(rLock);
            } catch (error) {
                logger.error('Failed to release RunningDS lock', error);
            }
        }
    }
}

async function deleteHardwareExtractionFunction(connector, deviceModelName) {
    try {
        const domainControllerDS = DatastoreName.DomainController;
        const functionObjType = DomainControllerObjectType.Function;
        const currentFunctionName = "deleteDeviceModel";

        // Get deleteDeviceModel function data
        const cdmFunctions = await connector.select(domainControllerDS, functionObjType, 
                                                    {name: {eq: currentFunctionName} }
        );
        if (cdmFunctions.length === 0) {
            logger.error("deleteDeviceModel function not found");
            throw createHttpError(404, 'deleteDeviceModel function not found');
        }
        const cdmFunction = structuredClone(cdmFunctions[0]);

        // find updateHwFunction parameter value
        const updateHwFunctionParamValue = Array.isArray(cdmFunction.parameter)
            ? cdmFunction.parameter.find(
                parameter => parameter?.name === "updateHwFunction"
            )?.value : undefined;

        if (!updateHwFunctionParamValue) {
            logger.error("updateHwFunction parameter not found");
            throw createHttpError(404, 'updateHwFunction parameter not found');
        }

        // Get hardware measurement function data
        const hwMeasurementFunctions = await connector.select(domainControllerDS, functionObjType, 
                                                        {name: { eq: updateHwFunctionParamValue} }
        );

        if (hwMeasurementFunctions.length === 0) {
            logger.error("Hardware measurement function not found");
            throw createHttpError(404, 'Hardware measurement function not found');
        }

        const hwMeasurementFunction = structuredClone(hwMeasurementFunctions[0]);

        // Ensure hwMeasurementFunction.parameter is an array
        if (!Array.isArray(hwMeasurementFunction.parameter)) {
            logger.error("hardware extraction parameter not found");
            return true;
        }

        const originalLength = hwMeasurementFunction.parameter.length;
        if (originalLength === 0) {
            logger.error("No hwMeasurementFunction parameter found");
            return true;
        }
        hwMeasurementFunction.parameter = hwMeasurementFunction.parameter.filter(
            parameter => parameter?.name !== deviceModelName
        );

        if (hwMeasurementFunction.parameter.length < originalLength) {
            const hwFunctionUpdateResult = await connector.update(
                domainControllerDS,
                functionObjType,
                hwMeasurementFunction.name,
                hwMeasurementFunction
            );

            if (!hwFunctionUpdateResult) {
                logger.error(
                    `hardwareExtractionFunction delete failed for deviceModel: ${deviceModelName}`
                );
                throw createHttpError(500, 'hardwareExtractionFunction delete failed');
            }
        }
        
        return true;
    
    } catch (error) {
        logger.error(`Error in deleteHardwareExtractionFunction with name: ${deviceModelName}`, error);
        throw error;
    }
}

async function deleteFirmwareExtractionFunction(connector, deviceModelName) {
    try {
        const domainControllerDS = DatastoreName.DomainController;
        const functionObjType = DomainControllerObjectType.Function;
        const currentFunctionName = "deleteDeviceModel";

        // Get deleteDeviceModel function data
        const cdmFunctions = await connector.select(domainControllerDS, functionObjType, 
                                                    {name: { eq: currentFunctionName} }
        );
        if (cdmFunctions.length === 0) {
            logger.error("deleteDeviceModel function not found");
            throw createHttpError(404, 'deleteDeviceModel function not found');
        }
        const cdmFunction = structuredClone(cdmFunctions[0]);

        // find updateFwFunction parameter value
        const updateFwFunctionParamValue = Array.isArray(cdmFunction.parameter)
            ? cdmFunction.parameter.find(
                parameter => parameter?.name === "updateFwFunction"
            )?.value : undefined;

        if (!updateFwFunctionParamValue) {
            logger.error("updateFwFunction parameter not found");
            throw createHttpError(404, 'updateFwFunction parameter not found');
        }

        // Get firmware measurement function data
        const fwMeasurementFunctions = await connector.select(domainControllerDS,
            functionObjType, { name: { eq: updateFwFunctionParamValue } }
        );

        if (fwMeasurementFunctions.length === 0) {
            logger.error("Firmware measurement function not found");
            throw createHttpError(404, 'Firmware measurement function not found');
        }

        const fwMeasurementFunction = structuredClone(fwMeasurementFunctions[0]);

        // Ensure fwMeasurementFunction.parameter is an array
        if (!Array.isArray(fwMeasurementFunction.parameter)) {
            logger.error("fwMeasurementFunction parameter not found");
            return true;
        }

        // Check deviceModelName exists in firmwareExtractionFunction
        const originalLength = fwMeasurementFunction.parameter.length;
        if (originalLength === 0) {
            logger.error("firmware extraction parameter not found");
            return true;
        }

        fwMeasurementFunction.parameter = fwMeasurementFunction.parameter.filter(
            parameter => parameter?.name !== deviceModelName
        );

        if (fwMeasurementFunction.parameter.length < originalLength) {
            const fwFunctionUpdateResult = await connector.update(
                domainControllerDS, functionObjType,
                fwMeasurementFunction.name, fwMeasurementFunction
            );
            if (!fwFunctionUpdateResult) {
                logger.error(
                    `firmwareExtractionFunction delete failed for deviceModel: ${deviceModelName}`
                );
                throw createHttpError(500, 'firmwareExtractionFunction delete failed');
            }
        }
        return true;
    
    } catch (error) {
        logger.error(`Error in deleteFirmwareExtractionFunction with name: ${deviceModelName}`, error);
        throw error;
    }
}

module.exports = { deleteDeviceModel };