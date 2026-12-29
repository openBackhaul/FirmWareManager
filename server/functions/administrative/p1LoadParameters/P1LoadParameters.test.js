'use strict';

const path = require('path');
const { run } = require('./P1LoadParameters');

describe('p1LoadParameters', () => {
  const defaultConfigPath = path.resolve(__dirname, '../../../database/config.json');
  const defaultConfig = () => JSON.parse(require('fs').readFileSync(defaultConfigPath, 'utf8'));

  test('loads parameters for existing function using default config', async () => {
    const result = await run({ 'function-name': 'p1LoadParameters' });
    expect(Object.keys(result)).toEqual(['parameters', 'config-file']);
    expect(result).toHaveProperty('parameters');
    expect(result).toHaveProperty('config-file');
    expect(result.parameters['function-name']).toBe('p1LoadParameters');
    expect(result['config-file']).toBeDefined();
  });

  test.each([
    ['missing', {}],
    ['camelCase alias', { functionName: 'p1LoadParameters' }],
  ])('returns unknown error when function-name is %s', async (_, request) => {
    await expect(run(request)).resolves.toBe('unknown error occurred');
  });

  test('returns configFile not found when the internal config cannot be read', async () => {
    const fs = require('fs');
    const readFileSync = jest.spyOn(fs, 'readFileSync').mockImplementation(() => {
      throw new Error('EACCES');
    });
    try {
      await expect(run({ 'function-name': 'p1LoadParameters' })).resolves.toBe(
        'configFile not found or not accessible'
      );
    } finally {
      readFileSync.mockRestore();
    }
  });

  test('returns configFile is not valid JSON when the internal config is invalid JSON', async () => {
    const fs = require('fs');
    const readFileSync = jest.spyOn(fs, 'readFileSync').mockReturnValue('{');
    try {
      await expect(run({ 'function-name': 'p1LoadParameters' })).resolves.toBe(
        'configFile is not valid JSON'
      );
    } finally {
      readFileSync.mockRestore();
    }
  });

  test('throws ERR_INVALID_SCHEMA when the internally loaded configFile is invalid', async () => {
    const fs = require('fs');
    const readFileSync = jest.spyOn(fs, 'readFileSync').mockReturnValue('{}');
    try {
      await expect(run({ 'function-name': 'p1LoadParameters' })).resolves.toBe(
        'configFile does not conform to the expected schema'
      );
    } finally {
      readFileSync.mockRestore();
    }
  });

  test('returns functionName not found when the function does not exist in config', async () => {
    await expect(run({ 'function-name': 'nonExistentFunction' })).resolves.toBe(
      'functionName not found in configFile'
    );
  });

  test.each(['configFile', 'config-file'])('ignores caller-provided %s', async (configKey) => {
    const result = await run({ 'function-name': 'p1LoadParameters', [configKey]: {} });
    expect(result.parameters['function-name']).toBe('p1LoadParameters');
    expect(result['config-file']).toEqual(defaultConfig());
  });

  test('loads default config from server/database/config.json', async () => {
    const result = await run({ 'function-name': 'p1ManageFirmware' });
    const expected = defaultConfig();
    expect(result['config-file']).toEqual(expected);
    expect(result.parameters['function-name']).toBe('p1ManageFirmware');
  });
});