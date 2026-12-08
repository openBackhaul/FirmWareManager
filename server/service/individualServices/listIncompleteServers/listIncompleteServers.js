
'use strict';

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

/**
 * listIncompleteServers: POST /list-incomplete-servers
 * Spec: spec/Services/listIncompleteServers/1.0.0
 *
 * Provides list of incomplete Servers
 *
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]' 
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * returns List
 **/
function listIncompleteServers(user, originator, xCorrelator, traceIndicator, customerJourney) {
    return new Promise(async function (resolve, reject) {
        try {
            const connector = await DatastoreConnector.getInstance();
            const runningDS = DatastoreName.Running;
            const objType = StorageObjectType.Server;
        
            const serverList = await connector.select(runningDS, objType, {})
            
            // return server labels if any of [server] values are null or zero length
            // i.e. userName.length > 0, password.length > 0, sshKey.length > 0
            const returnObject = serverList
                .filter((server) => ![server['user-name'], server.password, server['ssh-key']
                ].every((value) => value != null && value.length > 0))
                .map((server) => server.label);
            
            resolve(returnObject);
        } catch (error) {
            reject(error);
        }

    });
}

module.exports = { listIncompleteServers };
