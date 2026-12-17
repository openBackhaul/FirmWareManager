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
 * updateDeviceModel: POST /update-device-model
 * Spec: spec/Services/updateDeviceModel/1.0.0
 *
 * Updates an existing DeviceModel
 *
 * body Updatedevicemodel_body 
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation
 **/

async function updateDeviceModel(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            //extract input paramters from request body
            const {
                "device-model-name": deviceModelName,
                "hardware-extraction-function": hardwareExtractionFunction,
                "firmware-extraction-function": firmwareExtractionFunction
            } = body || {};

            // Validate key fields
            if (!deviceModelName.trim()) {
                logger.error('Required device-model-name field must not be empty');
                throw createHttpError(400, 'Required device-model-name field must not be empty');
            }
            if (hardwareExtractionFunction !== undefined) {
                if (!hardwareExtractionFunction.trim()) {     
                    logger.error("Invalid hardware-extraction-function");
                    throw createHttpError(400, 'Invalid hardware-extraction-function');
                }
            }
            if (firmwareExtractionFunction !== undefined) {
                if (!firmwareExtractionFunction.trim()) {     
                    logger.error("Invalid firmware-extraction-function");
                    throw createHttpError(400, 'Invalid firmware-extraction-function');
                }
            }

            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const dmObjType = StorageObjectType.DeviceModel;

            // Check DeviceModel exist
            const deviceModelList = await connector.select(runningDS, dmObjType,
                                                        {name: {eq: deviceModelName} }
            );
            if (deviceModelList.length === 0) {
                logger.error(`DeviceModel does not exist with name: ${deviceModelName}`);
                throw createHttpError(404, 'DeviceModel does not exist');
            }

            // Update hardwareExtractionFunction 
            if (hardwareExtractionFunction !== undefined) {
                const result = await updateHardwareExtractionFunction(connector, deviceModelName, 
                                                                        hardwareExtractionFunction);
                if (result) {
                    logger.info(
                        `hardwareExtractionFunction updated successfully with deviceModelName: ${deviceModelName}`);
                }
            }

            // Update firmwareExtractionFunction
            if (firmwareExtractionFunction !== undefined) {
                const result = await updateFirmwareExtractionFunction(connector, deviceModelName, 
                                                                        firmwareExtractionFunction);
                if (result) {
                    logger.info(
                        `firmwareExtractionFunction updated successfully with deviceModelName: ${deviceModelName}`);
                }
            }
            resolve();
        } catch (error) {
            reject(error);
        }
    })
}

async function updateHardwareExtractionFunction(connector, deviceModelName, hardwareExtractionFunction) {
    try {
        const domainControllerDS = DatastoreName.DomainController;
        const functionObjType = DomainControllerObjectType.Function;
        const currentFunctionName = "createDeviceModel";

        // Get createDeviceModel function data
        const cdmFunctions = await connector.select(domainControllerDS, functionObjType,
                                                    {name: {eq: currentFunctionName} }
        );
        if (cdmFunctions.length === 0) {
            logger.error("createDeviceModel function not found");
            throw createHttpError(404, 'createDeviceModel function not found');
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
                                                        {name: {eq: updateHwFunctionParamValue} }
        );

        if (hwMeasurementFunctions.length === 0) {
            logger.error("Hardware measurement function not found");
            throw createHttpError(404, 'Hardware measurement function not found');
        }

        const hwMeasurementFunction = structuredClone(hwMeasurementFunctions[0]);

        // Ensure hwMeasurementFunction.parameter is an array
        if (!Array.isArray(hwMeasurementFunction.parameter)) {
            logger.error("hwMeasurementFunction parameter not array type");
            throw createHttpError(404, 'hwMeasurementFunction parameter not array type');
        }

        // Check whether deviceModelName already exists
        const parameterResult = hwMeasurementFunction.parameter.find(
            parameter => parameter?.name === deviceModelName
        );

        if (parameterResult) {
            // Update existing parameter object
            parameterResult.value = hardwareExtractionFunction;
        } else {
            // Add new parameter object
            hwMeasurementFunction.parameter.push({
                name: deviceModelName,
                description: "hardwareExtractionFunction",
                value: hardwareExtractionFunction
            });
        }

        // Update hardware measurement function
        const hwFunctionUpdateResult = await connector.update(
            domainControllerDS, functionObjType,
            hwMeasurementFunction.name, hwMeasurementFunction
        );
        if (!hwFunctionUpdateResult) {
            logger.error(
                `hardwareExtractionFunction update failed for deviceModel: ${deviceModelName}`
            );

            throw createHttpError(
                500,
                'hardwareExtractionFunction update failed'
            );
        }
        return true;
    
    } catch (error) {
        logger.error(`Error in updateHardwareExtractionFunction with name: ${deviceModelName}`, error);
        throw error;
    }
}

async function updateFirmwareExtractionFunction(connector, deviceModelName, firmwareExtractionFunction) {
    try {
        const domainControllerDS = DatastoreName.DomainController;
        const functionObjType = DomainControllerObjectType.Function;
        const currentFunctionName = "createDeviceModel";

        // Get createDeviceModel function data
        const cdmFunctions = await connector.select(domainControllerDS,
            functionObjType, { name: { eq: currentFunctionName } }
        );
        if (cdmFunctions.length === 0) {
            logger.error("createDeviceModel function not found");
            throw createHttpError(404, 'createDeviceModel function not found');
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
            logger.error("fwMeasurementFunction parameter not array type");
            throw createHttpError(404, 'fwMeasurementFunction parameter not array type');
        }

        // Check whether deviceModelName already exists
        const parameterResult = fwMeasurementFunction.parameter.find(
            parameter => parameter?.name === deviceModelName
        );

        if (parameterResult) {
            // Update existing parameter object
            parameterResult.value = firmwareExtractionFunction;
        } else {
            // Add new parameter object
            fwMeasurementFunction.parameter.push({
                name: deviceModelName,
                description: "firmwareExtractionFunction",
                value: firmwareExtractionFunction
            });
        }

        // Update firmware measurement function
        const fwFunctionUpdateResult = await connector.update(
            domainControllerDS, functionObjType,
            fwMeasurementFunction.name, fwMeasurementFunction
        );
        if (!fwFunctionUpdateResult) {
            logger.error(
                `firmwareExtractionFunction update failed for deviceModel: ${deviceModelName}`
            );

            throw createHttpError(
                500,
                'firmwareExtractionFunction update failed'
            );
        }
        return true;
    
    } catch (error) {
        logger.error(`Error in updateFirmwareExtractionFunction with name: ${deviceModelName}`, error);
        throw error;
    }
}

module.exports = { updateDeviceModel };