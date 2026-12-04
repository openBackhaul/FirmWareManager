'use strict';

const path = require('path');
const { run } = require('./P1LoadParameters');

describe('p1LoadParameters', () => {
  const defaultConfigPath = path.resolve(__dirname, '../../../database/config.json');

  test('loads parameters for existing function using default config', async () => {
    const result = await run({ functionName: 'p1LoadParameters' });
    expect(result).toHaveProperty('parameters');
    expect(result).toHaveProperty('configFile');
    expect(result.parameters['function-name']).toBe('p1LoadParameters');
    expect(result.configFile).toBeDefined();
  });

  test('throws ERR_FUNCTION_NAME_NOT_PROVIDED when functionName is missing', async () => {
    await expect(run({})).rejects.toThrow('function name not provided');
  });

  test('throws ERR_INVALID_SCHEMA when configFile is invalid', async () => {
    await expect(run({ functionName: 'p1LoadParameters', configFile: {} })).rejects.toThrow(
      'config file schema validation failed'
    );
  });

  test('throws ERR_FUNCTION_NOT_FOUND when function does not exist in config', async () => {
    await expect(run({ functionName: 'nonExistentFunction' })).rejects.toThrow(
      'function profile not found'
    );
  });

  test('uses explicit configFile when provided', async () => {
    const configFile = {
      'core-model-1-4:control-construct': {
        'profile-collection': {
          'profile': [
            {
              'function-profile-1-0:function-profile-pac': {
                'function-profile-capability': {
                  'function-name': 'testFunction',
                  'parameter-list': []
                }
              }
            }
          ]
        }
      }
    };
    const result = await run({ functionName: 'testFunction', configFile });
    expect(result.parameters['function-name']).toBe('testFunction');
    expect(result.configFile).toBe(configFile);
  });

  test('loads default config from server/database/config.json', async () => {
    const fs = require('fs');
    const expected = JSON.parse(fs.readFileSync(defaultConfigPath, 'utf8'));
    const result = await run({ functionName: 'p1ManageFirmware' });
    expect(result.configFile).toEqual(expected);
    expect(result.parameters['function-name']).toBe('p1ManageFirmware');
  });
});