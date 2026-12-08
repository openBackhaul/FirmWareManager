'use strict';

const { listExistingDeviceModels } = require('./listExistingDeviceModels');
const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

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

describe('listExistingDeviceModels', () => {
  let mockConnector;

  beforeEach(() => {
    jest.clearAllMocks();

    mockConnector = {
      select: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
  });

  test('should return device model list successfully', async () => {
    const deviceModelList = [
      {
        name: 'DeviceModel1',
        approval: ['Firmware1,1.0.0']
      },
      {
        name: 'DeviceModel2',
        approval: ['Firmware2,2.0.0']
      }
    ];

    mockConnector.select.mockResolvedValue(deviceModelList);

    const result = await listExistingDeviceModels(
      'test-user',
      'test-originator',
      'test-correlation-id',
      '1',
      'test-journey'
    );

    expect(DatastoreConnector.getInstance).toHaveBeenCalledTimes(1);

    expect(mockConnector.select).toHaveBeenCalledWith(
      DatastoreName.Running,
      StorageObjectType.DeviceModel,
      {}
    );

    expect(result).toEqual(deviceModelList);
  });

  test('should return empty list when no device models exist', async () => {
    mockConnector.select.mockResolvedValue([]);

    const result = await listExistingDeviceModels(
      'test-user',
      'test-originator',
      'test-correlation-id',
      '1',
      'test-journey'
    );

    expect(result).toEqual([]);
  });

  test('should reject when connector.select throws an error', async () => {
    const error = new Error('Select failed');

    mockConnector.select.mockRejectedValue(error);

    await expect(
      listExistingDeviceModels(
        'test-user',
        'test-originator',
        'test-correlation-id',
        '1',
        'test-journey'
      )
    ).rejects.toThrow('Select failed');
  });

  test('should reject when DatastoreConnector.getInstance throws an error', async () => {
    const error = new Error('Connection failed');

    DatastoreConnector.getInstance.mockRejectedValue(error);

    await expect(
      listExistingDeviceModels(
        'test-user',
        'test-originator',
        'test-correlation-id',
        '1',
        'test-journey'
      )
    ).rejects.toThrow('Connection failed');
  });
});