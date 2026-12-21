'use strict';

const { run } = require('./P1TrimHistoricalErrorList');

jest.mock('@openbackhaul/logging-service', () => {
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
  return { getLogger: () => logger };
});

jest.mock('@openbackhaul/datastore-connector', () => ({
  DatastoreConnector: { getInstance: jest.fn() },
  DatastoreName: { DomainController: 'DomainController' },
  DomainControllerObjectType: { Function: 'function', HistoricalError: 'historical-error' },
  getObjectId: (datastore, objectType, object) => {
    // Simple ID generation mimicking the real function;
    // expects object with key fields errored-function, error-message, timestamp
    if (object && object['errored-function'] && object['error-message'] && object.timestamp) {
      return `${object['errored-function']},${object['error-message']},${object.timestamp}`;
    }
    return undefined;
  },
}));

const { DatastoreConnector } = require('@openbackhaul/datastore-connector');
const logger = require('@openbackhaul/logging-service').getLogger();

function functionWithMaximumLength(value) {
  return {
    name: 'p1TrimHistoricalErrorList',
    parameter: [{ name: 'maximumLength', value: String(value) }]
  };
}

function createMockConnector(functionProfile, errorEntries) {
  return {
    select: jest.fn()
      .mockResolvedValueOnce([functionProfile])
      .mockResolvedValueOnce(errorEntries),
    delete: jest.fn().mockResolvedValue('ok')
  };
}

describe('p1TrimHistoricalErrorList', () => {

  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('returns ok when list is within maximumLength limit', async () => {
    const errorEntries = [
      {
        'errored-function': 'func1',
        'error-message': 'err1',
        timestamp: '2024-01-01T00:00:00Z'
      },
      {
        'errored-function': 'func2',
        'error-message': 'err2',
        timestamp: '2024-01-01T00:01:00Z'
      }
    ];

    const mockConnector = createMockConnector(functionWithMaximumLength(5), errorEntries);
    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

    const result = await run();

    expect(result).toBe('ok');
    expect(mockConnector.delete).not.toHaveBeenCalled();
  });

  test('returns ok when no errors in the list', async () => {
    const mockConnector = createMockConnector(functionWithMaximumLength(5), []);
    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

    const result = await run();

    expect(result).toBe('ok');
    expect(mockConnector.delete).not.toHaveBeenCalled();
  });

  test('trims the list when excess entries exist', async () => {
    const errorEntries = [
      { 'errored-function': 'func1', 'error-message': 'err1', timestamp: '2024-01-01T00:00:00Z' },
      { 'errored-function': 'func2', 'error-message': 'err2', timestamp: '2024-01-01T00:01:00Z' },
      { 'errored-function': 'func3', 'error-message': 'err3', timestamp: '2024-01-01T00:02:00Z' }
    ];

    const mockConnector = createMockConnector(functionWithMaximumLength(2), errorEntries);
    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

    const result = await run();
    expect(result).toBe('ok');
    expect(mockConnector.delete).toHaveBeenCalledWith(
      'DomainController',
      'historical-error',
      'func1,err1,2024-01-01T00:00:00Z'
    );
  });

  test('throws error when maximumLength parameter is missing', async () => {
    const functionProfile = { name: 'p1TrimHistoricalErrorList', parameter: [] };
    const mockConnector = {
      select: jest.fn().mockResolvedValueOnce([functionProfile]),
      delete: jest.fn()
    };
    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

    const error = new Error('Invalid or missing maximumLength parameter');
    await expect(run()).rejects.toThrow(error.message);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: expect.objectContaining({ message: error.message })
      }),
      'p1TrimHistoricalErrorList: unexpected error'
    );
  });

  test('throws error when the DomainController connector cannot be loaded', async () => {
    const error = new Error('Datastore unavailable');
    DatastoreConnector.getInstance.mockRejectedValue(error);

    await expect(run()).rejects.toThrow(error.message);
    expect(logger.error).toHaveBeenCalledWith(
      { err: error },
      'p1TrimHistoricalErrorList: unexpected error'
    );
  });
});