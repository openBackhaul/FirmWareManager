/**
 * p1TrimHistoricalErrorList
 * Manages the length of historicalErrorList by removing oldest entries
 *
 * @returns {Promise<string>} 'ok' on success
 */
'use strict';

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType, getObjectId
} = require('@openbackhaul/datastore-connector');

const FUNCTION_NAME = 'p1TrimHistoricalErrorList';

const logger = require('@openbackhaul/logging-service').getLogger();

/**
 * @param {object} functionProfile - The function entry from the DomainController
 * @returns {number} The validated maximumLength parameter
 */
function getValidatedMaximumLengthParameter(functionProfile) {
  if (!Array.isArray(functionProfile?.parameter)) {
    throw new Error('Invalid function profile');
  }

  const param = functionProfile.parameter.find(
    p => p?.name === 'maximumLength'
  );

  const rawValue = param?.value;

  if (
    typeof rawValue !== 'string' ||
    !/^[0-9]{1,4}$/.test(rawValue)
  ) {
    throw new Error('Invalid or missing maximumLength parameter');
  }

  return Number(rawValue);
}

/**
 * Removes oldest entries from historicalErrorList
 * until the list no longer exceeds the configured maximumLength.
 *@returns {Promise<string>} 'ok' on success
 */
async function run() {
  try {
    const connector = await DatastoreConnector.getInstance();

    // Load the function profile to get the maximumLength parameter
    const [functionProfile] = await connector.select(
      DatastoreName.DomainController,
      DomainControllerObjectType.Function,
      { name: { eq: FUNCTION_NAME } }
    );

    if (!functionProfile) {
      throw new Error(`Function profile not found: ${FUNCTION_NAME}`);
    }

    //checking maximumLength
    const maximumLength = getValidatedMaximumLengthParameter(functionProfile);
    logger.info(`${FUNCTION_NAME}/maximumLength loaded: ${maximumLength}`);

    //reading historicalErrorList
    const historicalErrors = await connector.select(
      DatastoreName.DomainController,
      DomainControllerObjectType.HistoricalError,
      {}
    );

    const currentLength = historicalErrors.length;
    const numberOfEntriesToRemove = Math.max(0, currentLength - maximumLength);

    if (numberOfEntriesToRemove === 0) {
      logger.info(`${FUNCTION_NAME}: no removal needed - list within limit`);
      return 'ok';
    }
    // Sort historical errors by timestamp (oldest first)
    const sortedErrors = [...historicalErrors].sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
    );
    //removing oldest entries
    const entriesToRemove = sortedErrors.slice(0, numberOfEntriesToRemove);
    for (const entry of entriesToRemove) {
      const objectId = getObjectId(
        DatastoreName.DomainController,
        DomainControllerObjectType.HistoricalError,
        entry
      );
      // if bad ID ...
      if (!objectId) {
        throw new Error(
          `${FUNCTION_NAME}: cannot build objectId for an entry – missing key fields`
        );
      }
      await connector.delete(
        DatastoreName.DomainController,
        DomainControllerObjectType.HistoricalError,
        objectId
      );
    }

    logger.info(`${FUNCTION_NAME}: removed ${entriesToRemove.length} old errors from the list`);
    return 'ok';

  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: unexpected error`);
    throw error;
  }
}

module.exports = { run };
