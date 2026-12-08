'use strict';

const { listUnknownDeviceModels } = require('./listUnknownDeviceModels');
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
    DeviceModel: 'DeviceModel',
    Device: 'Device'
  }
}));

describe('listUnknownDeviceModels', () => {
  let mockConnector;

  beforeEach(() => {
    mockConnector = {
      select: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

    jest.clearAllMocks();
  });

  test('should return empty list when all device models are known', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        { name: 'ALC_42%' },
        { name: 'Huawei' }
      ])
      .mockResolvedValueOnce([
        { 'device-model': 'ALC_42%' },
        { 'device-model': 'Huawei' }
      ]);

    const result = await listUnknownDeviceModels();

    expect(result).toEqual([]);
  });

  test('should return single unknown device model', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        { name: 'ALC_42%' }
      ])
      .mockResolvedValueOnce([
        { 'device-model': 'ALC_42%' },
        { 'device-model': 'UNKNOWN_MODEL' }
      ]);

    const result = await listUnknownDeviceModels();

    expect(result).toEqual(['UNKNOWN_MODEL']);
  });

  test('should return multiple unknown device models', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        { name: 'ALC_42%' },
        { name: 'Huawei' }
      ])
      .mockResolvedValueOnce([
        { 'device-model': 'UNKNOWN_1' },
        { 'device-model': 'Huawei' },
        { 'device-model': 'UNKNOWN_2' }
      ]);

    const result = await listUnknownDeviceModels();

    expect(result).toEqual(
      expect.arrayContaining([
        'UNKNOWN_1',
        'UNKNOWN_2'
      ])
    );

    expect(result).toHaveLength(2);
  });

  test('should return unique unknown device models only', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        { name: 'ALC_42%' }
      ])
      .mockResolvedValueOnce([
        { 'device-model': 'UNKNOWN_1' },
        { 'device-model': 'UNKNOWN_1' },
        { 'device-model': 'UNKNOWN_1' }
      ]);

    const result = await listUnknownDeviceModels();

    expect(result).toEqual(['UNKNOWN_1']);
  });

  test('should return unknown device model when device model list is empty', async () => {
    mockConnector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { 'device-model': 'UNKNOWN_1' },
        { 'device-model': 'UNKNOWN_2' }
      ]);

    const result = await listUnknownDeviceModels();

    expect(result).toEqual(
      expect.arrayContaining([
        'UNKNOWN_1',
        'UNKNOWN_2'
      ])
    );
  });

  test('should return empty array when no devices exist', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        { name: 'ALC_42%' }
      ])
      .mockResolvedValueOnce([]);

    const result = await listUnknownDeviceModels();

    expect(result).toEqual([]);
  });

  test('should call connector.select with correct parameters', async () => {
    mockConnector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await listUnknownDeviceModels();

    expect(mockConnector.select).toHaveBeenNthCalledWith(
      1,
      DatastoreName.Running,
      StorageObjectType.DeviceModel,
      {}
    );

    expect(mockConnector.select).toHaveBeenNthCalledWith(
      2,
      DatastoreName.Running,
      StorageObjectType.Device,
      {}
    );
  });

  test('should reject when getInstance throws error', async () => {
    DatastoreConnector.getInstance.mockRejectedValue(
      new Error('Connection failed')
    );

    await expect(
      listUnknownDeviceModels()
    ).rejects.toThrow('Connection failed');
  });

  test('should reject when select throws error', async () => {
    mockConnector.select.mockRejectedValue(
      new Error('Select failed')
    );

    await expect(
      listUnknownDeviceModels()
    ).rejects.toThrow('Select failed');
  });
});