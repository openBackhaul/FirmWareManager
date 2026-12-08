'use strict';

jest.mock('@openbackhaul/datastore-connector', () => ({
  DatastoreConnector: {
    getInstance: jest.fn()
  },
  DatastoreName: {
    Running: 'Running'
  },
  StorageObjectType: {
    DeviceModel: 'DeviceModel'
  }
}));

jest.mock('@openbackhaul/logging-service', () => ({
  getLogger: jest.fn(() => ({
    error: jest.fn(),
    info: jest.fn(),
    debug: jest.fn()
  }))
}));

const createHttpError = require('http-errors');
const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

const {
  listExistingFirmwareApprovals
} = require('./listExistingFirmwareApprovals');

describe('listExistingFirmwareApprovals', () => {
  let mockConnector;

  beforeEach(() => {
    jest.clearAllMocks();

    mockConnector = {
      select: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
  });

  test('should return firmware approvals when device model exists', async () => {
    const approvals = [
      'FirmwareA,1.0.0',
      'FirmwareB,2.0.0'
    ];

    mockConnector.select.mockResolvedValue([
      {
        name: 'ALC_42%',
        approval: approvals
      }
    ]);

    const body = {
      'device-model-name': 'ALC_42%'
    };

    const result = await listExistingFirmwareApprovals(
      body,
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(result).toEqual(approvals);

    expect(mockConnector.select).toHaveBeenCalledWith(
      DatastoreName.Running,
      StorageObjectType.DeviceModel,
      {
        name: {
          eq: 'ALC_42%'
        }
      }
    );
  });

  test('should throw 404 when device model does not exist', async () => {
    mockConnector.select.mockResolvedValue([]);

    const body = {
      'device-model-name': 'UNKNOWN_MODEL'
    };

    await expect(
      listExistingFirmwareApprovals(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toMatchObject({
      status: 404,
      message: 'DeviceModel does not exist'
    });
  });

  test('should reject when connector.select throws an error', async () => {
    const selectError = new Error('Database error');

    mockConnector.select.mockRejectedValue(selectError);

    const body = {
      'device-model-name': 'ALC_42%'
    };

    await expect(
      listExistingFirmwareApprovals(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toThrow('Database error');
  });

  test('should reject when DatastoreConnector.getInstance throws an error', async () => {
    DatastoreConnector.getInstance.mockRejectedValue(
      new Error('Connection failed')
    );

    const body = {
      'device-model-name': 'ALC_42%'
    };

    await expect(
      listExistingFirmwareApprovals(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toThrow('Connection failed');
  });
});