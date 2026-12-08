'use strict';

const { listDeviceModelsWithoutApprovals } = require('./listDeviceModelsWithoutApprovals');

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

  test('should return names of device models without approvals', async () => {
    mockConnector.select.mockResolvedValue([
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
    ]);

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
      'ALC_43%',
      'ALC_44%'
    ]);
  });

  test('should return empty array when all device models have approvals', async () => {
    mockConnector.select.mockResolvedValue([
      {
        name: 'ALC_42%',
        approval: ['HuaweiFirmware,1.2.3']
      },
      {
        name: 'ALC_43%',
        approval: ['test,1.2.3']
      }
    ]);

    const result = await listDeviceModelsWithoutApprovals(
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(result).toEqual([]);
  });

  test('should return name when approval property is missing', async () => {
    mockConnector.select.mockResolvedValue([
      {
        name: 'ALC_45%',
        'default-device-group': 'ALC_45%'
      }
    ]);

    const result = await listDeviceModelsWithoutApprovals(
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(result).toEqual(['ALC_45%']);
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

  test('should reject when connector.select throws an error', async () => {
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

  test('should return only device models with empty or missing approvals', async () => {
    mockConnector.select.mockResolvedValue([
      {
        name: 'DM-1',
        approval: ['fw1,1.0']
      },
      {
        name: 'DM-2',
        approval: []
      },
      {
        name: 'DM-3'
      },
      {
        name: 'DM-4',
        approval: ['fw2,2.0']
      }
    ]);

    const result = await listDeviceModelsWithoutApprovals(
      'user',
      'originator',
      'xCorrelator',
      'traceIndicator',
      'customerJourney'
    );

    expect(result).toEqual([
      'DM-2',
      'DM-3'
    ]);
  });
});