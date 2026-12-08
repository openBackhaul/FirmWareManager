'use strict';

const { listDeviceModelsWithoutApprovals } = require('./listDeviceModelsWithoutApprovals');
const createHttpError = require('http-errors');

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
  getLogger: () => ({
    error: jest.fn(),
    info: jest.fn(),
    debug: jest.fn()
  })
}));

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

describe('listDeviceModelsWithoutApprovals', () => {
  let mockConnector;

  beforeEach(() => {
    jest.clearAllMocks();

    mockConnector = {
      select: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
  });

  test('should return only device models without approvals', async () => {
    const deviceModelList = [
      {
        name: 'ALC_42%',
        approval: ['HuaweiFirmware,1.2.3'],
        'default-device-group': 'ALC_42%'
      },
      {
        name: 'ALC_43%',
        approval: [],
        'default-device-group': 'ALC_43%'
      },
      {
        name: 'ALC_44%',
        'default-device-group': 'ALC_44%'
      }
    ];

    mockConnector.select.mockResolvedValue(deviceModelList);

    const result = await listDeviceModelsWithoutApprovals(
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(mockConnector.select).toHaveBeenCalledWith(
      DatastoreName.Running,
      StorageObjectType.DeviceModel,
      {}
    );

    expect(result).toEqual([
      {
        name: 'ALC_43%',
        approval: [],
        'default-device-group': 'ALC_43%'
      },
      {
        name: 'ALC_44%',
        'default-device-group': 'ALC_44%'
      }
    ]);
  });

  test('should return empty array when all device models have approvals', async () => {
    const deviceModelList = [
      {
        name: 'ALC_42%',
        approval: ['HuaweiFirmware,1.2.3']
      },
      {
        name: 'ALC_43%',
        approval: ['test,1.2.3']
      }
    ];

    mockConnector.select.mockResolvedValue(deviceModelList);

    const result = await listDeviceModelsWithoutApprovals(
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(result).toEqual([]);
  });

  test('should throw 404 when no device models exist', async () => {
    mockConnector.select.mockResolvedValue([]);

    await expect(
      listDeviceModelsWithoutApprovals(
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

  test('should reject when connector select throws error', async () => {
    const error = new Error('Database error');

    mockConnector.select.mockRejectedValue(error);

    await expect(
      listDeviceModelsWithoutApprovals(
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toThrow('Database error');
  });

  test('should include device models whose approval field is undefined', async () => {
    const deviceModelList = [
      {
        name: 'ALC_45%'
      }
    ];

    mockConnector.select.mockResolvedValue(deviceModelList);

    const result = await listDeviceModelsWithoutApprovals(
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(result).toEqual([
      {
        name: 'ALC_45%'
      }
    ]);
  });
});