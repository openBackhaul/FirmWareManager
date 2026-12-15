'use strict';

/**
 * p1Pulser 1.0.0
 * Cyclically invokes functions of all categories.
 *
 * Spec: spec/Functions/Administrative/p1Pulser/1.0.0
 *
 * Input: none. The pulsers are read from the DomainController at every cycle.
 * Output: none while running. The returned promise resolves once the pulser is stopped
 *   through options.signal, and rejects with 'Pulser stopped' if the DomainController
 *   cannot be read or written.
 * Processing: {target-function} of every activated pulser whose next-time has been reached.
 *   A failing target function is logged and does not stop the pulser.
 *   TODO: record the errors in the historical-error-list (see recordError).
 */

const {
  DatastoreConnector,
  DatastoreName,
  DomainControllerObjectType,
} = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();
const ERRORS = require('./ErrorsEnum');

const FUNCTION_NAME = 'p1Pulser';
const DEFAULT_TICK_INTERVAL_MS = 1000;

/**
 * Default resolution of a target function: the workspace named after it,
 * e.g. p1MeasureDomain -> mw-sdn-p1-measure-domain, exporting run().
 * @returns {Function|undefined}
 */
function resolveTargetFunction(functionName) {
  const packageName = `mw-sdn-${functionName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`;
  try {
    const targetModule = require(packageName);
    return typeof targetModule?.run === 'function' ? targetModule.run : undefined;
  } catch (error) {
    logger.debug({ err: error }, `${FUNCTION_NAME}: ${packageName} could not be loaded`);
    return undefined;
  }
}

function isValidPulser(pulser) {
  return typeof pulser?.['target-function'] === 'string' && pulser['target-function'] !== ''
    && typeof pulser['is-activated'] === 'boolean'
    && Number.isInteger(pulser['period-length']) && pulser['period-length'] > 0;
}

/**
 * next-time is reached if it is missing or not a valid date, so the pulser gets a valid one.
 */
function isNextTimeReached(pulser, currentTime) {
  const nextTime = Date.parse(pulser['next-time']);
  return Number.isNaN(nextTime) || currentTime.getTime() >= nextTime;
}

async function readPulsers(connector) {
  return connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {});
}

/**
 * update replaces the complete object, so all other attributes of the pulser are kept.
 */
async function writeNextTime(connector, pulser, nextTime) {
  const updated = await connector.update(DatastoreName.DomainController, DomainControllerObjectType.Pulser,
    pulser['target-function'], { ...pulser, 'next-time': nextTime });
  if (!updated) {
    // removed meanwhile (e.g. by another service): nothing to do
    logger.warn(`${FUNCTION_NAME}: pulser ${pulser['target-function']} disappeared before next-time could be set`);
  }
  return updated;
}

/**
 * TODO: append { 'errored-function': 'p1Pulser', 'error-message', timestamp } to the
 *   historical-error-list, once the datastore-connector can append entries without an ID.
 *   Until then the errors are only logged by the callers.
 */
// eslint-disable-next-line no-unused-vars
async function recordError(connector, errorMessage) {}

async function callTargetFunction(connector, targetFunctionName, resolve) {
  const errorMessage = `${targetFunctionName} could not be reached`;
  const targetFunction = resolve(targetFunctionName);
  if (typeof targetFunction !== 'function') {
    logger.error(`${FUNCTION_NAME}: ${errorMessage} (not available)`);
    await recordError(connector, errorMessage);
    return;
  }
  try {
    await targetFunction();
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: ${errorMessage}`);
    await recordError(connector, errorMessage);
  }
}

/**
 * One pass over all pulsers.
 */
async function pulse(connector, { now, resolve, signal }) {
  for (const pulser of await readPulsers(connector)) {
    if (signal?.aborted) {
      return;
    }
    if (!isValidPulser(pulser)) {
      logger.warn(`${FUNCTION_NAME}: invalid pulser skipped: ${JSON.stringify(pulser)}`);
      continue;
    }
    if (!pulser['is-activated']) {
      continue;
    }
    const currentTime = now();
    if (!isNextTimeReached(pulser, currentTime)) {
      continue;
    }
    const nextTime = new Date(currentTime.getTime() + pulser['period-length'] * 1000).toISOString();
    if (!await writeNextTime(connector, pulser, nextTime)) {
      continue;
    }
    await callTargetFunction(connector, pulser['target-function'], resolve);
  }
}

function sleep(ms, signal) {
  return new Promise((resolvePromise) => {
    if (signal?.aborted) {
      resolvePromise();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolvePromise();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolvePromise();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] stops the endless loop
 * @param {number} [options.tickIntervalMs=1000] pause between two passes over the pulsers
 * @param {(functionName: string) => Function|undefined} [options.resolveTargetFunction]
 * @param {() => Date} [options.now] current system time
 * @returns {Promise<void>} resolves only once stopped through options.signal
 * @throws {Error} 'Pulser stopped'
 */
async function run(options = {}) {
  const {
    signal,
    tickIntervalMs = DEFAULT_TICK_INTERVAL_MS,
    resolveTargetFunction: resolve = resolveTargetFunction,
    now = () => new Date(),
  } = options;

  let connector;
  try {
    connector = await DatastoreConnector.getInstance();
    while (!signal?.aborted) {
      await pulse(connector, { now, resolve, signal });
      await sleep(tickIntervalMs, signal);
    }
  } catch (error) {
    logger.error({ err: error }, `${FUNCTION_NAME}: ${ERRORS.PULSER_STOPPED}`);
    if (connector) {
      await recordError(connector, ERRORS.PULSER_STOPPED);
    }
    throw new Error(ERRORS.PULSER_STOPPED, { cause: error });
  }
}

module.exports = { run };
