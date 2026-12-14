`use strict`;

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

/**
 * listUnknownDeviceModels: POST /list-unknown-device-models
 * Spec: spec/Services/listUnknownDeviceModels/1.0.0
 * 
 * Provides list of unknown DeviceModels
 *
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 **/
function listUnknownDeviceModels(user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const objType = StorageObjectType.DeviceModel;
            const deviceObjType = StorageObjectType.Device;

            const deviceModelList = await connector.select(runningDS, objType, {})
            const deviceList = await connector.select(runningDS, deviceObjType, {})

            // unknownDeviceModels: For each Device, deviceDeviceModel != any of [DeviceModel]
            // it become O(number of devices × number of device-models) if we use
            // loop for each Device and loop for [DeviceModel].
            // so used below approch: O(number of devices + number of device-models)
            const knownDeviceModels = new Set(
                deviceModelList.map((deviceModel) => deviceModel.name)
            );

            // used Set, since it contain unique values
            const unknownDeviceModels = new Set();
            
            // Identify unknown DeviceModels
            deviceList.forEach((device) => {
                const deviceDeviceModel = device["device-model"];
                if (
                    deviceDeviceModel != null &&
                    !knownDeviceModels.has(deviceDeviceModel)
                ) {
                    unknownDeviceModels.add(deviceDeviceModel);
                }
            });

            resolve([...unknownDeviceModels]);
        } catch (error) {
            reject(error);
        }
    });
}

module.exports = { listUnknownDeviceModels };