'use strict';

const { createFirmwareResource } = require('./createFirmwareResource');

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
    Server: 'Server'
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

describe('createFirmwareResource', () => {
  let connector;

  const body = {
    'firmware-resource-name': 'HuaweiFirmware',
    'firmware-resource-version': '1.2.3',
    'server-label': 'Server1',
    'source-uri': '/firmware/huawei',
    'file-name': 'firmware.bin'
  };

  beforeEach(() => {
    jest.clearAllMocks();

    connector = {
      select: jest.fn(),
      acquireLock: jest.fn(),
      releaseLock: jest.fn(),
      copyDatastore: jest.fn(),
      insert: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(connector);

    connector.acquireLock
      .mockResolvedValueOnce('runningLock')
      .mockResolvedValueOnce('candidateLock');

    connector.releaseLock.mockResolvedValue(true);
    connector.copyDatastore.mockResolvedValue(true);
  });

  test('should create firmware resource successfully', async () => {
    connector.select
      // FirmwareResource exists check
      .mockResolvedValueOnce([])
      // Server exists check
      .mockResolvedValueOnce([
        { label: 'Server1' }
      ])
      // Duplicate combination check
      .mockResolvedValueOnce([]);

    connector.insert.mockResolvedValue(true);

    await expect(
      createFirmwareResource(body)
    ).resolves.toBeUndefined();

    expect(connector.insert).toHaveBeenCalledWith(
      DatastoreName.Candidate,
      StorageObjectType.FirmwareResource,
      'HuaweiFirmware,1.2.3',
      {
        name: 'HuaweiFirmware',
        version: '1.2.3',
        server: 'Server1',
        'source-uri': '/firmware/huawei',
        'file-name': 'firmware.bin'
      },
      'candidateLock'
    );

    expect(connector.copyDatastore).toHaveBeenCalledTimes(2);
  });

  test('should throw 409 when firmware resource already exists', async () => {
    connector.select.mockResolvedValueOnce([
      {
        name: 'HuaweiFirmware',
        version: '1.2.3'
      }
    ]);

    await expect(
      createFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 409
    });

    expect(connector.insert).not.toHaveBeenCalled();
  });

  test('should throw 404 when server does not exist', async () => {
    connector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await expect(
      createFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 404
    });

    expect(connector.insert).not.toHaveBeenCalled();
  });

  test('should throw 422 when server-label/source-uri/file-name combination already exists', async () => {
    connector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { label: 'Server1' }
      ])
      .mockResolvedValueOnce([
        {
          server: 'Server1',
          'source-uri': '/firmware/huawei',
          'file-name': 'firmware.bin'
        }
      ]);

    await expect(
      createFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 422
    });

    expect(connector.insert).not.toHaveBeenCalled();
  });

  test('should throw 500 when insert fails', async () => {
    connector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { label: 'Server1' }
      ])
      .mockResolvedValueOnce([]);

    connector.insert.mockResolvedValue(false);

    await expect(
      createFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 500
    });
  });

  test('should create firmware resource without optional fields', async () => {
    const minimalBody = {
      'firmware-resource-name': 'HuaweiFirmware',
      'firmware-resource-version': '1.2.3'
    };

    connector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { label: undefined }
      ])
      .mockResolvedValueOnce([]);

    connector.insert.mockResolvedValue(true);

    await expect(
      createFirmwareResource(minimalBody)
    ).resolves.toBeUndefined();

    expect(connector.insert).toHaveBeenCalledWith(
      DatastoreName.Candidate,
      StorageObjectType.FirmwareResource,
      'HuaweiFirmware,1.2.3',
      {
        name: 'HuaweiFirmware',
        version: '1.2.3'
      },
      'candidateLock'
    );
  });

  test('should release locks when error occurs after locks acquired', async () => {
    connector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { label: 'Server1' }
      ])
      .mockResolvedValueOnce([]);

    connector.insert.mockImplementation(() => {
      throw new Error('insert failed unexpectedly');
    });

    await expect(
      createFirmwareResource(body)
    ).rejects.toThrow('insert failed unexpectedly');

    expect(connector.releaseLock).toHaveBeenCalledWith('candidateLock');
    expect(connector.releaseLock).toHaveBeenCalledWith('runningLock');
  });

  test('should release locks when copyDatastore fails', async () => {
    connector.select
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { label: 'Server1' }
      ])
      .mockResolvedValueOnce([]);

    connector.copyDatastore.mockRejectedValue(
      new Error('copy datastore failed')
    );

    await expect(
      createFirmwareResource(body)
    ).rejects.toThrow('copy datastore failed');

    expect(connector.releaseLock).toHaveBeenCalledWith('candidateLock');
    expect(connector.releaseLock).toHaveBeenCalledWith('runningLock');
  });
});