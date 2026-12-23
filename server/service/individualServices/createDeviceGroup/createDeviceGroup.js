'use strict';

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const createHttpError = require('http-errors');

/**
 * createDeviceGroup: POST /create-device-group
 * Spec: spec/Services/createDeviceGroup/1.0.0
 *
 * Creates a new DeviceGroup
 *
 * body Object { device-group-label, device-model-name, purge-date (optional) }
 * user String User identifier from the system starting the service call
 * originator String 'Identification for the system consuming the API, as defined in  [/core-model-1-4:control-construct/logical-termination-point={uuid}/layer-protocol=0/http-client-interface-1-0:http-client-interface-pac/http-client-interface-configuration/application-name]'
 * xCorrelator String UUID for the service execution flow that allows to correlate requests and responses
 * traceIndicator String Sequence of request numbers along the flow
 * customerJourney String Holds information supporting customer’s journey to which the execution applies
 * no response value expected for this operation (204)
 **/
async function createDeviceGroup(body, user, originator, xCorrelator, traceIndicator, customerJourney) {
  try {
    await createDeviceGroupInDatastores(body);
  } catch (error) {
    // HTTP errors are logged where they are raised. Any other error (e.g. NotInitializedError,
    // DatastoreLockedError) is answered with a generic 500 by the controller, so its cause is logged here.
    // instanceof instead of isHttpError, which the hoisted http-errors 1.7.2 does not provide
    if (!(error instanceof createHttpError.HttpError)) {
      logger.error({ err: error }, `createDeviceGroup: unexpected error: ${error && error.message}`);
    }
    throw error;
  }
}

async function createDeviceGroupInDatastores(body) {
  const {
    'device-group-label': deviceGroupLabel,
    'device-model-name': deviceModelName,
    'purge-date': purgeDate
  } = body || {};

  // Empty keys would be rejected by the connector as invalid object IDs
  if (typeof deviceGroupLabel !== 'string' || !deviceGroupLabel.trim()) {
    logger.error('createDeviceGroup: device-group-label must not be empty');
    throw createHttpError(400, 'device-group-label must not be empty');
  }
  if (typeof deviceModelName !== 'string' || !deviceModelName.trim()) {
    logger.error('createDeviceGroup: device-model-name must not be empty');
    throw createHttpError(400, 'device-model-name must not be empty');
  }

  const connector = await DatastoreConnector.getInstance();

  // Checks whether given deviceGroupLabel exists
  const existingDeviceGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {
    label: { eq: deviceGroupLabel }
  });
  if (existingDeviceGroups.length > 0) {
    logger.error(`createDeviceGroup: DeviceGroup '${deviceGroupLabel}' already exists`);
    throw createHttpError(409, `DeviceGroup '${deviceGroupLabel}' already exists`);
  }

  // Checks whether given deviceModelName exists
  const existingDeviceModels = await connector.select(DatastoreName.Running, StorageObjectType.DeviceModel, {
    name: { eq: deviceModelName }
  });
  if (existingDeviceModels.length === 0) {
    logger.error(`createDeviceGroup: DeviceModel '${deviceModelName}' not found`);
    throw createHttpError(404, `DeviceModel '${deviceModelName}' not found`);
  }

  // Checks whether potentially given purgeDate is reasonable
  if (purgeDate !== undefined) {
    const purgeTime = Date.parse(purgeDate);
    if (Number.isNaN(purgeTime) || purgeTime < Date.now()) {
      logger.error(`createDeviceGroup: purge-date '${purgeDate}' is invalid or already in the past`);
      throw createHttpError(422, 'purge-date is invalid or already in the past');
    }
  }

  // New DeviceGroup; purge-date only if given, as undefined is not allowed in the datastores
  const deviceGroup = {
    'label': deviceGroupLabel,
    'device-model': deviceModelName,
    'target-firmware-list': [],
    'device': []
  };
  if (purgeDate !== undefined) {
    deviceGroup['purge-date'] = purgeDate;
  }

  const runningLock = await connector.acquireLock(DatastoreName.Running);
  try {
    const candidateLock = await connector.acquireLock(DatastoreName.Candidate);
    try {
      // Overwrites CandidateDS with RunningDS
      await connector.copyDatastore(DatastoreName.Running, DatastoreName.Candidate, runningLock, candidateLock);

      // Creates new DeviceGroup; checked again, as another request could have created it meanwhile
      const created = await connector.insert(DatastoreName.Candidate, StorageObjectType.DeviceGroup,
        deviceGroupLabel, deviceGroup, candidateLock);
      if (!created) {
        logger.error(`createDeviceGroup: DeviceGroup '${deviceGroupLabel}' already exists`);
        throw createHttpError(409, `DeviceGroup '${deviceGroupLabel}' already exists`);
      }

      // TODO: insert the call to p1ValidationManager (not implemented yet) with
      // trigger-function 'createDeviceGroup'. If it answers result == 'failed', answer
      // 462 with its reason, e.g. throw createHttpError(462, validation.reason).
      // The finally blocks below unlock both datastores.

      // Overwrites RunningDS with CandidateDS
      await connector.copyDatastore(DatastoreName.Candidate, DatastoreName.Running, candidateLock, runningLock);
      logger.info(`createDeviceGroup: DeviceGroup '${deviceGroupLabel}' created`);
    } finally {
      await connector.releaseLock(candidateLock);
    }
  } finally {
    await connector.releaseLock(runningLock);
  }
}

module.exports = { createDeviceGroup };
