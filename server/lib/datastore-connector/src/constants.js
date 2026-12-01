'use strict';

const DatastoreName = Object.freeze({
  DomainController: 'DomainController',
  Running: 'RunningDS',
  Candidate: 'CandidateDS',
  Operational: 'OperationalDS'
});

// The values are the names of the collections in the DomainController data model
const DomainControllerObjectType = Object.freeze({
  EsAddress: 'es-address',
  HistoricalError: 'historical-error-list',
  Function: 'function',
  ValidationSequence: 'validation-sequence',
  Pulser: 'pulser',
  ToDoCode: 'to-do-code',
  ToDo: 'to-do'
});

// The values are the names of the collections in a network-control-domain entry
const StorageObjectType = Object.freeze({
  Server: 'server',
  FirmwareResource: 'firmware-resource',
  DeviceGroup: 'device-group',
  Device: 'device',
  DeviceModel: 'device-model'
});

module.exports = { DatastoreName, DomainControllerObjectType, StorageObjectType };
