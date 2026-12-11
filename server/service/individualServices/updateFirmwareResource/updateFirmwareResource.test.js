'use strict';

const { updateFirmwareResource } = require('./updateFirmwareResource');
const { DatastoreConnector, DatastoreName, StorageObjectType } = require('@openbackhaul/datastore-connector');

jest.mock('@openbackhaul/datastore-connector');
jest.mock('@openbackhaul/logging-service', () => ({
  getLogger: () => ({
    info: jest.fn(),
    error: jest.fn()
  })
}));

describe('updateFirmwareResource', () => {
  let mockConnector;

  const body = {
    'firmware-resource-name': 'HuaweiFirmware',
    'firmware-resource-version': '1.2.3',
    'server-label': 'Server1',
    'source-uri': '/firmware',
    'file-name': 'fw.bin'
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockConnector = {
      select: jest.fn(),
      acquireLock: jest.fn(),
      releaseLock: jest.fn(),
      copyDatastore: jest.fn(),
      update: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

    DatastoreName.Running = 'Running';
    DatastoreName.Candidate = 'Candidate';

    StorageObjectType.FirmwareResource = 'FirmwareResource';
    StorageObjectType.Server = 'Server';
  });

  it('should update firmware resource successfully', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3',
          server: 'OldServer',
          'source-uri': '/old',
          'file-name': 'old.bin'
        }
      ])
      .mockResolvedValueOnce([
        {
          label: 'Server1'
        }
      ])
      .mockResolvedValueOnce([]);

    mockConnector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    mockConnector.update.mockResolvedValue(true);

    await expect(
      updateFirmwareResource(body)
    ).resolves.toBeUndefined();

    expect(mockConnector.update).toHaveBeenCalledWith(
      'Candidate',
      'FirmwareResource',
      'HuaweiFirmware,1.2.3',
      {
        name: 'HuaweiFirmware',
        version: '1.2.3',
        server: 'Server1',
        'source-uri': '/firmware',
        'file-name': 'fw.bin'
      },
      'candidate-lock'
    );
  });

  it('should throw 404 when firmware resource does not exist', async () => {
    mockConnector.select.mockResolvedValueOnce([]);

    await expect(
      updateFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 404
    });
  });

  it('should throw 404 when server does not exist', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([]);

    await expect(
      updateFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 404
    });
  });

  it('should throw 422 when combination already exists', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3',
          server: 'Server1',
          'source-uri': '/firmware',
          'file-name': 'fw.bin'
        }
      ])
      .mockResolvedValueOnce([
        {
          label: 'Server1'
        }
      ])
      .mockResolvedValueOnce([
        {
          name: 'AnotherFirmware',
          version: '2.0.0'
        }
      ]);

    await expect(
      updateFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 422
    });
  });

  it('should update only source-uri when provided', async () => {
    const request = {
      'firmware-resource-name': 'HuaweiFirmware',
      'firmware-resource-version': '1.2.3',
      'source-uri': '/new-uri'
    };

    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3',
          server: 'Server1',
          'source-uri': '/old-uri',
          'file-name': 'fw.bin'
        }
      ])
      .mockResolvedValueOnce([]);

    mockConnector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    mockConnector.update.mockResolvedValue(true);

    await updateFirmwareResource(request);

    expect(mockConnector.update).toHaveBeenCalledWith(
      'Candidate',
      'FirmwareResource',
      'HuaweiFirmware,1.2.3',
      {
        name: 'HuaweiFirmware',
        version: '1.2.3',
        server: 'Server1',
        'source-uri': '/new-uri',
        'file-name': 'fw.bin'
      },
      'candidate-lock'
    );
  });

  it('should throw 500 when update returns false', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3',
          server: 'Server1',
          'source-uri': '/old',
          'file-name': 'old.bin'
        }
      ])
      .mockResolvedValueOnce([
        {
          label: 'Server1'
        }
      ])
      .mockResolvedValueOnce([]);

    mockConnector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    mockConnector.update.mockResolvedValue(false);

    await expect(
      updateFirmwareResource(body)
    ).rejects.toMatchObject({
      status: 500
    });
  });

  it('should release locks when update throws error', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3',
          server: 'Server1',
          'source-uri': '/old',
          'file-name': 'old.bin'
        }
      ])
      .mockResolvedValueOnce([
        {
          label: 'Server1'
        }
      ])
      .mockResolvedValueOnce([]);

    mockConnector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    mockConnector.update.mockRejectedValue(
      new Error('Update failure')
    );

    await expect(
      updateFirmwareResource(body)
    ).rejects.toThrow('Update failure');

    expect(mockConnector.releaseLock).toHaveBeenCalledWith('candidate-lock');
    expect(mockConnector.releaseLock).toHaveBeenCalledWith('running-lock');
  });

  it('should release only acquired lock when second lock acquisition fails', async () => {
    mockConnector.select
      .mockResolvedValueOnce([
        {
          name: 'HuaweiFirmware',
          version: '1.2.3'
        }
      ])
      .mockResolvedValueOnce([
        {
          label: 'Server1'
        }
      ])
      .mockResolvedValueOnce([]);

    mockConnector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockRejectedValueOnce(new Error('Lock error'));

    await expect(
      updateFirmwareResource(body)
    ).rejects.toThrow('Lock error');

    expect(mockConnector.releaseLock).toHaveBeenCalledWith('running-lock');
  });
});