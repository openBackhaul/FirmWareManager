const ERRORS = require("./ErrorsEnum");

const CONTROL_CONSTRUCT = 'core-model-1-4:control-construct';
const ES_PAC = 'elasticsearch-client-interface-1-0:elasticsearch-client-interface-pac';
const TCP_PAC = 'tcp-client-interface-1-0:tcp-client-interface-pac';

function findLtp(configFile, uuid) {
  const controlConstruct = configFile?.[CONTROL_CONSTRUCT] || configFile;
  const ltpList = controlConstruct?.['logical-termination-point'];
  return Array.isArray(ltpList) ? ltpList.find((ltp) => ltp?.uuid === uuid) : undefined;
}

function getPac(ltp, pacName) {
  return ltp['layer-protocol']?.[0]?.[pacName] || {};
}

function required(value, error) {
  if (value === undefined || value === null || value === '') {
    throw new Error(error);
  }
  return value;
}

/**
 * Composes the ElasticSearch address from the LTP chain
 * es-client -> http-client -> tcp-client.
 * Reads only the given configFile, never the one on disk.
 *
 * @param {object} configFile content of the configFile (or its control-construct)
 * @param {string} esClientUuid uuid of the ElasticSearch client LTP
 * @returns {object} esAddress
 * @throws {Error} with one of the messages in ErrorsEnum.js
 */
function readEsAddress(configFile, esClientUuid) {
  required(esClientUuid, ERRORS.ES_CLIENT_UUID_COULD_NOT_BE_RESOLVED);
  const esClient = required(findLtp(configFile, esClientUuid), ERRORS.ES_CLIENT_LTP_NOT_FOUND);

  const httpClientUuid = required(esClient['server-ltp']?.[0], ERRORS.HTTP_CLIENT_UUID_COULD_NOT_BE_RESOLVED);
  const httpClient = required(findLtp(configFile, httpClientUuid), ERRORS.HTTP_CLIENT_LTP_NOT_FOUND);

  const tcpClientUuid = required(httpClient['server-ltp']?.[0], ERRORS.TCP_CLIENT_UUID_COULD_NOT_BE_RESOLVED);
  const tcpClient = required(findLtp(configFile, tcpClientUuid), ERRORS.TCP_CLIENT_LTP_NOT_FOUND);

  const tcpConfig = getPac(tcpClient, TCP_PAC)['tcp-client-interface-configuration'] || {};
  const remoteAddress = tcpConfig['remote-address'] || {};
  const remoteProtocol = tcpConfig['remote-protocol'];
  if (typeof remoteProtocol !== 'string' || remoteProtocol === '') {
    throw new Error(ERRORS.URL_COULD_NOT_BE_RESOLVED);
  }
  const protocol = remoteProtocol.split('PROTOCOL_TYPE_').pop().toLowerCase();
  const host = remoteAddress['ip-address']?.['ipv-4-address'] || remoteAddress['domain-name'];
  if (typeof host !== 'string' || host === '') {
    throw new Error(ERRORS.URL_COULD_NOT_BE_RESOLVED);
  }
  const port = tcpConfig['remote-port'];
  if (!Number.isInteger(port) && !(typeof port === 'string' && /^\d+$/.test(port))) {
    throw new Error(ERRORS.URL_COULD_NOT_BE_RESOLVED);
  }

  const esPac = getPac(esClient, ES_PAC);
  const esConfig = esPac['elasticsearch-client-interface-configuration'] || {};
  const esStatus = esPac['elasticsearch-client-interface-status'] || {};

  // An empty api-key is accepted, as in DPMDP: only a missing one is an error.
  const apiKey = esConfig.auth?.['api-key'];
  if (apiKey === undefined || apiKey === null) {
    throw new Error(ERRORS.API_KEY_COULD_NOT_BE_RESOLVED);
  }

  return {
    uuid: esClientUuid,
    url: `${protocol}://${host}:${port}`,
    'index-alias': required(esConfig['index-alias'], ERRORS.INDEX_ALIAS_COULD_NOT_BE_RESOLVED),
    'api-key': apiKey,
    'operational-state': required(esStatus['operational-state'], ERRORS.OPERATIONAL_STATE_COULD_NOT_BE_RESOLVED),
    'life-cycle-state': required(esStatus['life-cycle-state'], ERRORS.LIFE_CYCLE_STATE_COULD_NOT_BE_RESOLVED),
  };
}

/**
 * Request:
 * {
 *   parameters: <function-tree>,
 *   configFile: <control-construct>,
 *   esName: "mwdiEsClient"
 * }
 *
 * Response:
 * {
 *   esAddress: {
 *     uuid,
 *     url,
 *     "index-alias",
 *     "api-key",
 *     "operational-state",
 *     "life-cycle-state"
 *   }
 * }
 */
async function run(request) {
  if (!request || typeof request !== "object") {
    throw new Error(ERRORS.UNKNOWN_ERROR_OCCURRED);
  }

  const { parameters, configFile, esName } = request;

  if (
    parameters === undefined || parameters === null ||
    configFile === undefined || configFile === null ||
    typeof esName !== "string" || esName.trim() === ""
  ) {
    throw new Error(ERRORS.UNKNOWN_ERROR_OCCURRED);
  }

  const parameterList = Array.isArray(parameters.parameter) ? parameters.parameter : [];
  const parameterEntry = parameterList.find(
    (item) => item?.["parameter-name"] === esName
  );

  if (!parameterEntry) {
    throw new Error(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
  }

  try {
    const esAddress = readEsAddress(configFile, parameterEntry.value);
    return { esAddress };
  } catch (error) {
    if (Object.values(ERRORS).includes(error?.message)) {
      throw error;
    }
    throw new Error(ERRORS.UNKNOWN_ERROR_OCCURRED);
  }
}

module.exports = { run };