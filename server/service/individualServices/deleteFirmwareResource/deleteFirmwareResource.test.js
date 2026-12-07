'use strict';

const { deleteFirmwareResource } = require('./deleteFirmwareResource');
const createHttpError = require('http-errors');

jest.mock('@openbackhaul/datastore-connector', () => ({
  DatastoreConnector: {
    getInstance: jest.fn()
  },
  DatastoreName: {
    Running: 'Running',
    Candidate: 'Candidate'
  },
  StorageObjectType: {
    FirmwareResource: 'FirmwareResource',
    DeviceGroup: 'DeviceGroup',
    DeviceModel: 'DeviceModel'
  }
}));

jest.mock('@openbackhaul/logging-service', () => ({
  getLogger: () => ({
    info: jest.fn(),
    error: jest.fn()
  })
}));

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

describe('deleteFirmwareResource', () => {
  let connector;

  const body = {
    'firmware-resource-name': 'HuaweiFirmware',
    'firmware-resource-version': '1.2.3'
  };

  beforeEach(() => {
    jest.clearAllMocks();

    connector = {
      select: jest.fn(),
      acquireLock: jest.fn(),
      releaseLock: jest.fn(),
      copyDatastore: jest.fn(),
      update: jest.fn(),
      delete: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(connector);

    connector.acquireLock
      .mockResolvedValueOnce('runningLock')
      .mockResolvedValueOnce('candidateLock');

    connector.releaseLock.mockResolvedValue(true);
    connector.copyDatastore.mockResolvedValue(true);
  });

  test('should delete firmware resource successfully', async () => {
    connector.select
      // FirmwareResource exists
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      // DeviceGroup check
      .mockResolvedValueOnce([])
      // DeviceModel list
      .mockResolvedValueOnce([
        {
          name: 'ALC_42%',
          approval: ['HuaweiFirmware,1.2.3', 'OtherFirmware,1.0.0']
        }
      ]);

    connector.update.mockResolvedValue(true);
    connector.delete.mockResolvedValue(true);

    await expect(
      deleteFirmwareResource(body)
    ).resolves.toBeUndefined();

    expect(connector.update).toHaveBeenCalledWith(
      DatastoreName.Candidate,
      StorageObjectType.DeviceModel,
      'ALC_42%',
      {
        name: 'ALC_42%',
        approval: ['OtherFirmware,1.0.0']
      },
      'candidateLock'
    );

    expect(connector.delete).toHaveBeenCalledWith(
      DatastoreName.Candidate,
      StorageObjectType.FirmwareResource,
      'HuaweiFirmware,1.2.3',
      'candidateLock'
    );
  });

  test('should throw 404 when firmware resource does not exist', async () => {
    connector.select.mockResolvedValueOnce([]);

    await expect(
      deleteFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 404
    });

    expect(connector.delete).not.toHaveBeenCalled();
  });

  test('should throw 463 when firmware resource is referenced by device group', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([
        {
          label: 'DG1',
          'target-firmware-list': [
            {
              resource: 'HuaweiFirmware,1.2.3'
            }
          ]
        }
      ]);

    await expect(
      deleteFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 463
    });

    expect(connector.delete).not.toHaveBeenCalled();
  });

  test('should delete firmware resource when no device model contains approval', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          name: 'ALC_42%',
          approval: ['OtherFirmware,1.0.0']
        }
      ]);

    connector.delete.mockResolvedValue(true);

    await expect(
      deleteFirmwareResource(body)
    ).resolves.toBeUndefined();

    expect(connector.update).not.toHaveBeenCalled();
    expect(connector.delete).toHaveBeenCalled();
  });

  test('should throw 500 when device model update fails', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          name: 'ALC_42%',
          approval: ['HuaweiFirmware,1.2.3']
        }
      ]);

    connector.update.mockResolvedValue(false);

    await expect(
      deleteFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 500
    });

    expect(connector.delete).not.toHaveBeenCalled();
  });

  test('should throw 500 when firmware resource delete fails', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    connector.delete.mockResolvedValue(false);

    await expect(
      deleteFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 500
    });
  });

  test('should release locks when error occurs', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([]);

    connector.copyDatastore.mockRejectedValue(
      new Error('copy datastore failed')
    );

    await expect(
      deleteFirmwareResource(body)
    ).rejects.toThrow('copy datastore failed');

    expect(connector.releaseLock).toHaveBeenCalledWith('candidateLock');
    expect(connector.releaseLock).toHaveBeenCalledWith('runningLock');
  });
});