jest.mock('mw-sdn-p1-load-parameters', () => ({ run: jest.fn() }));
jest.mock('mw-sdn-p1-resolve-es-address', () => ({ run: jest.fn() }));

jest.mock('@openbackhaul/logging-service', () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  return { getLogger: () => logger };
});

jest.mock('@openbackhaul/datastore-connector', () => {
  const connector = { insert: jest.fn(), update: jest.fn() };
  return {
    DatastoreConnector: { getInstance: jest.fn(async () => connector) },
    DatastoreName: { DomainController: 'DomainController' },
    DomainControllerObjectType: { EsAddress: 'es-address', HistoricalError: 'historical-error-list' },
    __connector: connector,
  };
});

const ERRORS = require('./ErrorsEnum');
const p1LoadParameters = require('mw-sdn-p1-load-parameters');
const datastore = require('@openbackhaul/datastore-connector');
const moduleUnderTest = require('./P1LoadEsAddresses.js');

const connector = datastore.__connector;
const resolve = require('mw-sdn-p1-resolve-es-address').run;

const resolveSubFunction = {
  'function-name': 'p1ResolveEsAddress',
  parameter: [
    { 'parameter-name': 'domainControllerEsClient', value: 'es-uuid-dc' },
    { 'parameter-name': 'mwdiEsClient', value: 'es-uuid-mwdi' },
  ],
  'sub-function': [],
};

function buildParameters() {
  return {
    'function-name': 'p1LoadEsAddresses',
    parameter: [
      { 'parameter-name': 'resolveEsAddressFunctionName', purpose: 'functionName', value: 'p1ResolveEsAddress' },
      { 'parameter-name': 'domainControllerEsClient', purpose: 'esName', value: 'domainControllerEsClient' },
      { 'parameter-name': 'mwdiEsClient', purpose: 'esName', value: 'mwdiEsClient' },
    ],
    'sub-function': [resolveSubFunction],
  };
}

const configFile = { 'core-model-1-4:control-construct': { 'logical-termination-point': [] } };

function esAddressOf(esName) {
  return {
    uuid: `uuid-${esName}`,
    url: 'http://127.0.0.1:9200',
    'api-key': 'secret',
    'index-alias': esName,
    'operational-state': 'ENABLED',
    'life-cycle-state': 'PLANNED',
  };
}

function stringProfile(uuid, name, purpose, value) {
  return {
    uuid,
    'string-profile-1-0:string-profile-pac': {
      'string-profile-capability': { 'string-name': name, 'string-purpose': purpose },
      'string-profile-configuration': { 'string-value': value },
    },
  };
}

function functionProfile(uuid, name, parameterUuids, subFunctionUuids) {
  return {
    uuid,
    'function-profile-1-0:function-profile-pac': {
      'function-profile-capability': {
        'function-name': name,
        'function-description': name,
        'parameter-list': parameterUuids.map((parameter) => ({ parameter, owner: 'platform' })),
        'sub-function-list': subFunctionUuids,
      },
      'function-profile-configuration': { 'is-active': true },
    },
  };
}

function historicalErrorInserts() {
  return connector.insert.mock.calls.filter((call) => call[1] === 'historical-error-list');
}

function esAddressWrites(method) {
  return connector[method].mock.calls.filter((call) => call[1] === 'es-address');
}

describe('P1LoadEsAddresses', () => {

  beforeEach(() => {
    jest.clearAllMocks();
    p1LoadParameters.run.mockResolvedValue({ parameters: buildParameters(), 'config-file': configFile });
    resolve.mockImplementation(async ({ esName }) => ({ esAddress: esAddressOf(esName) }));
    connector.update.mockResolvedValue(false);
    connector.insert.mockResolvedValue(true);
  });

  describe('Module Structure', () => {
    test('should export only run', () => {
      expect(Object.keys(moduleUnderTest)).toEqual(['run']);
    });

    test('ErrorsEnum should contain every error of the spec', () => {
      expect([...ERRORS.knownErrors]).toHaveLength(18);
    });
  });

  describe('Input Validation', () => {
    test.each([
      ['no input', undefined],
      ['null input', null],
      ['no configFile', {}],
      ['configFile not an object', { configFile: 'config.json' }],
      ['configFile an array', { configFile: [] }],
    ])('should reject with configFile not found or not accessible on %s', async (_, input) => {
      await expect(moduleUnderTest.run(input)).rejects.toThrow(ERRORS.CONFIG_FILE_NOT_FOUND);
      expect(p1LoadParameters.run).not.toHaveBeenCalled();
      const entry = historicalErrorInserts()[0][3];
      expect(entry['errored-function']).toBe('p1LoadEsAddresses');
      expect(entry['error-message']).toBe(ERRORS.CONFIG_FILE_NOT_FOUND);
    });
  });

  describe('Happy Path', () => {
    test("should return 'ok'", async () => {
      await expect(moduleUnderTest.run({ configFile })).resolves.toBe('ok');
    });

    test('should call p1LoadParameters with its own function name', async () => {
      await moduleUnderTest.run({ configFile });
      expect(p1LoadParameters.run).toHaveBeenCalledWith({ 'function-name': 'p1LoadEsAddresses', configFile });
    });

    test('should call the resolve function once per esName with sub-function parameters and configFile', async () => {
      await moduleUnderTest.run({ configFile });
      expect(resolve).toHaveBeenCalledTimes(2);
      expect(resolve).toHaveBeenNthCalledWith(1, { parameters: resolveSubFunction, configFile, esName: 'domainControllerEsClient' });
      expect(resolve).toHaveBeenNthCalledWith(2, { parameters: resolveSubFunction, configFile, esName: 'mwdiEsClient' });
    });

    test('should ignore parameters whose purpose is not esName', async () => {
      await moduleUnderTest.run({ configFile });
      const esNames = resolve.mock.calls.map((call) => call[0].esName);
      expect(esNames).not.toContain('p1ResolveEsAddress');
    });

    test('should insert es-address instances without uuid, keyed by es-name', async () => {
      await moduleUnderTest.run({ configFile });
      const inserts = esAddressWrites('insert');
      expect(inserts).toHaveLength(2);
      expect(inserts[1]).toEqual([
        'DomainController',
        'es-address',
        'mwdiEsClient',
        {
          'es-name': 'mwdiEsClient',
          url: 'http://127.0.0.1:9200',
          'api-key': 'secret',
          'index-alias': 'mwdiEsClient',
          'operational-state': 'ENABLED',
          'life-cycle-state': 'PLANNED',
        },
      ]);
    });

    test('should update an existing es-address instead of inserting it', async () => {
      connector.update.mockResolvedValue(true);
      await moduleUnderTest.run({ configFile });
      expect(esAddressWrites('update')).toHaveLength(2);
      expect(esAddressWrites('insert')).toHaveLength(0);
    });

    test('should take service-records-policy if it exists', async () => {
      resolve.mockImplementation(async ({ esName }) => ({
        esAddress: { ...esAddressOf(esName), 'service-records-policy': 'policy-1' },
      }));
      await moduleUnderTest.run({ configFile });
      expect(esAddressWrites('insert')[0][3]['service-records-policy']).toBe('policy-1');
    });

    test('should accept configFile in camelCase from p1LoadParameters', async () => {
      p1LoadParameters.run.mockResolvedValue({ parameters: buildParameters(), configFile });
      await expect(moduleUnderTest.run({ configFile })).resolves.toBe('ok');
    });

    test("should return 'ok' and write nothing when no esName is configured", async () => {
      const parameters = buildParameters();
      parameters.parameter = parameters.parameter.filter((item) => item.purpose !== 'esName');
      p1LoadParameters.run.mockResolvedValue({ parameters, 'config-file': configFile });
      await expect(moduleUnderTest.run({ configFile })).resolves.toBe('ok');
      expect(resolve).not.toHaveBeenCalled();
      expect(connector.insert).not.toHaveBeenCalled();
    });

    test('should write no historical error on success', async () => {
      await moduleUnderTest.run({ configFile });
      expect(historicalErrorInserts()).toHaveLength(0);
    });
  });

  describe('Errors of p1LoadParameters', () => {
    test.each([
      ERRORS.CONFIG_FILE_NOT_FOUND,
      ERRORS.CONFIG_FILE_NOT_VALID_JSON,
      ERRORS.CONFIG_FILE_INVALID_SCHEMA,
      ERRORS.FUNCTION_NAME_NOT_FOUND,
      ERRORS.UNKNOWN_ERROR_OCCURRED,
    ])("should pass '%s' through and log it as p1LoadParameters error", async (message) => {
      p1LoadParameters.run.mockRejectedValue(new Error(message));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(message);

      const inserts = historicalErrorInserts();
      expect(inserts).toHaveLength(1);
      const [, , objectId, entry] = inserts[0];
      expect(entry['errored-function']).toBe('p1LoadParameters');
      expect(entry['error-message']).toBe(message);
      expect(entry.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
      expect(objectId).toBe(`p1LoadParameters,${message},${entry.timestamp}`);
      expect(resolve).not.toHaveBeenCalled();
    });

    test.each([
      ['config file not accessible', ERRORS.CONFIG_FILE_NOT_FOUND],
      ['config file contains invalid JSON', ERRORS.CONFIG_FILE_NOT_VALID_JSON],
      ['config file schema validation failed', ERRORS.CONFIG_FILE_INVALID_SCHEMA],
      ['function profile not found', ERRORS.FUNCTION_NAME_NOT_FOUND],
      ['function name not provided', ERRORS.UNKNOWN_ERROR_OCCURRED],
      ['general processing error', ERRORS.UNKNOWN_ERROR_OCCURRED],
    ])("should map the p1LoadParameters message '%s' to '%s'", async (message, expected) => {
      p1LoadParameters.run.mockRejectedValue(new Error(message));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(expected);
      const entry = historicalErrorInserts()[0][3];
      expect(entry['errored-function']).toBe('p1LoadParameters');
      expect(entry['error-message']).toBe(expected);
    });

    test('should map an unknown error message to unknown error occurred', async () => {
      p1LoadParameters.run.mockRejectedValue(new Error('ENOENT'));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test('should resolve a function-profile-capability against the configFile', async () => {
      const profileConfigFile = {
        'core-model-1-4:control-construct': {
          'profile-collection': {
            profile: [
              stringProfile('s-1', 'resolveEsAddressFunctionName', 'Name of the function', 'p1ResolveEsAddress'),
              stringProfile('s-2', 'esName#0', 'esName', 'mwdiEsClient'),
              stringProfile('s-3', 'mwdiEsClient', 'UUID of the MWDI ES client', 'es-uuid-mwdi'),
              functionProfile('f-1', 'p1LoadEsAddresses', ['s-1', 's-2'], ['f-2']),
              functionProfile('f-2', 'p1ResolveEsAddress', ['s-3'], []),
            ],
          },
        },
      };
      p1LoadParameters.run.mockResolvedValue({
        parameters: profileConfigFile['core-model-1-4:control-construct']['profile-collection'].profile[3]
          ['function-profile-1-0:function-profile-pac']['function-profile-capability'],
        configFile: profileConfigFile,
      });

      await expect(moduleUnderTest.run({ configFile })).resolves.toBe('ok');
      expect(resolve).toHaveBeenCalledTimes(1);
      const { parameters, esName } = resolve.mock.calls[0][0];
      expect(esName).toBe('mwdiEsClient');
      expect(parameters['function-name']).toBe('p1ResolveEsAddress');
      expect(parameters.parameter).toEqual([
        { 'parameter-name': 'mwdiEsClient', purpose: 'UUID of the MWDI ES client', owner: 'platform', value: 'es-uuid-mwdi' },
      ]);
    });

    test('should reject with configFile schema error when a referenced profile is missing', async () => {
      p1LoadParameters.run.mockResolvedValue({
        parameters: {
          'function-name': 'p1LoadEsAddresses',
          'parameter-list': [{ parameter: 'missing-uuid', owner: 'platform' }],
          'sub-function-list': [],
        },
        configFile: { 'core-model-1-4:control-construct': { 'profile-collection': { profile: [] } } },
      });
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.CONFIG_FILE_INVALID_SCHEMA);
      expect(historicalErrorInserts()[0][3]['errored-function']).toBe('p1LoadParameters');
    });

    test('should reject with unknown error occurred when the result is incomplete', async () => {
      p1LoadParameters.run.mockResolvedValue({ parameters: buildParameters() });
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
      expect(historicalErrorInserts()[0][3]['errored-function']).toBe('p1LoadParameters');
    });
  });

  describe('Errors of the resolve function', () => {
    test.each([
      ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS,
      ERRORS.ES_CLIENT_LTP_NOT_FOUND,
      ERRORS.URL_COULD_NOT_BE_RESOLVED,
      ERRORS.LIFE_CYCLE_STATE_COULD_NOT_BE_RESOLVED,
    ])("should pass '%s' through and log it as p1ResolveEsAddress error", async (message) => {
      resolve.mockRejectedValue(new Error(message));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(message);
      const entry = historicalErrorInserts()[0][3];
      expect(entry['errored-function']).toBe('p1ResolveEsAddress');
      expect(entry['error-message']).toBe(message);
    });

    test('should stop at the first failing esName', async () => {
      resolve
        .mockResolvedValueOnce({ esAddress: esAddressOf('domainControllerEsClient') })
        .mockRejectedValueOnce(new Error(ERRORS.URL_COULD_NOT_BE_RESOLVED));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.URL_COULD_NOT_BE_RESOLVED);
      expect(esAddressWrites('insert')).toHaveLength(1);
    });

    test('should map an unknown error message to unknown error occurred', async () => {
      resolve.mockRejectedValue(new TypeError('x is undefined'));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test('should reject with unknown error occurred when no esAddress is returned', async () => {
      resolve.mockResolvedValue({});
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });
  });

  describe('General processing errors', () => {
    test('should fail when resolveEsAddressFunctionName is missing', async () => {
      const parameters = buildParameters();
      parameters.parameter = parameters.parameter.filter((item) => item['parameter-name'] !== 'resolveEsAddressFunctionName');
      p1LoadParameters.run.mockResolvedValue({ parameters, 'config-file': configFile });
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.GENERAL_PROCESSING_ERROR);
      expect(historicalErrorInserts()[0][3]['errored-function']).toBe('p1LoadEsAddresses');
    });

    test('should fail when the sub-function of the resolve function is missing', async () => {
      const parameters = buildParameters();
      parameters['sub-function'] = [];
      p1LoadParameters.run.mockResolvedValue({ parameters, 'config-file': configFile });
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.GENERAL_PROCESSING_ERROR);
    });

    test('should fail when resolveEsAddressFunctionName is not p1ResolveEsAddress', async () => {
      const parameters = buildParameters();
      parameters.parameter[0].value = 'p2ResolveEsAddress';
      parameters['sub-function'][0] = { ...resolveSubFunction, 'function-name': 'p2ResolveEsAddress' };
      p1LoadParameters.run.mockResolvedValue({ parameters, 'config-file': configFile });
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.GENERAL_PROCESSING_ERROR);
    });

    test('should fail when the DomainController is not available', async () => {
      datastore.DatastoreConnector.getInstance.mockRejectedValueOnce(new Error('not initialized'));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.GENERAL_PROCESSING_ERROR);
      expect(p1LoadParameters.run).not.toHaveBeenCalled();
    });

    test('should fail when an es-address cannot be written', async () => {
      connector.update.mockRejectedValue(new Error('InvalidObjectError'));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.GENERAL_PROCESSING_ERROR);
      expect(historicalErrorInserts()[0][3]['errored-function']).toBe('p1LoadEsAddresses');
    });

    test('should still reject with the original error when the historical error cannot be written', async () => {
      p1LoadParameters.run.mockRejectedValue(new Error(ERRORS.CONFIG_FILE_NOT_FOUND));
      connector.insert.mockRejectedValue(new Error('PersistenceError'));
      await expect(moduleUnderTest.run({ configFile })).rejects.toThrow(ERRORS.CONFIG_FILE_NOT_FOUND);
    });
  });
});
