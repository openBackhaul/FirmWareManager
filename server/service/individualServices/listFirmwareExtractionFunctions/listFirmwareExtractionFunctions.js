`use strict`;

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType
} = require('@openbackhaul/datastore-connector');

/**
 * listFirmwareExtractionFunctions: POST /list-firmware-extraction-functions
 * Spec: spec/Services/listFirmwareExtractionFunctions/1.0.0
 * 
 * Provides list of FirmwareExtractionFunctions
 *
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 **/
function listFirmwareExtractionFunctions(user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            const connector = await DatastoreConnector.getInstance();
            const domainControllerDS = DatastoreName.DomainController;
            const objType = DomainControllerObjectType.Function;
        
            const functionList = await connector.select(domainControllerDS, objType, {})
            if(functionList.length === 0) {
                logger.error('No functions found in DomainController');
                throw createHttpError(400, 'No functions found in DomainController');
            }
            const firmwareExtractionFunctionList = [
                ...new Set(
                    functionList
                        .flatMap(func =>
                            Array.isArray(func?.parameter) ? func.parameter : []
                        )
                        .filter(param =>
                            param?.description === 'firmwareExtractionFunction' &&
                            typeof param?.value === 'string' &&
                            param.value.trim() !== ''
                        )
                        .map(param => param.value.trim())
                )                
            ];
            resolve(firmwareExtractionFunctionList);
        } catch (error) {
            reject(error);
        }
    });
}

module.exports = { listFirmwareExtractionFunctions };