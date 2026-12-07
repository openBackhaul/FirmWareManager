'use strict';

jest.mock('@openbackhaul/datastore-connector', () => ({
  DatastoreConnector: {
    getInstance: jest.fn()
  },
  DatastoreName: {
    Running: 'Running',
    Candidate: 'Candidate'
  },
  StorageObjectType: {
    Server: 'Server',
    FirmwareResource: 'FirmwareResource'
  }
}));

jest.mock('@openbackhaul/logging-service', () => ({
  getLogger: () => ({
    info: jest.fn(),
    error: jest.fn()
  })
}));

const createHttpError = require('http-errors');

const {
  DatastoreConnector,
  DatastoreName,
  StorageObjectType
} = require('@openbackhaul/datastore-connector');

const { deleteServer } = require('./deleteServer');

describe('deleteServer', () => {
  let connector;

  const body = {
    'server-label': 'SERVER_1'
  };

  beforeEach(() => {
    jest.clearAllMocks();

    connector = {
      select: jest.fn(),
      acquireLock: jest.fn(),
      releaseLock: jest.fn(),
      copyDatastore: jest.fn(),
      delete: jest.fn()
    };

    DatastoreConnector.getInstance.mockResolvedValue(connector);
  });

  test('should delete server successfully', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          label: 'SERVER_1'
        }
      ])
      .mockResolvedValueOnce([]);

    connector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    connector.delete.mockResolvedValue(true);

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).resolves.toBeUndefined();

    expect(connector.select).toHaveBeenCalledWith(
      DatastoreName.Running,
      StorageObjectType.Server,
      { label: { eq: 'SERVER_1' } }
    );

    expect(connector.delete).toHaveBeenCalledWith(
      DatastoreName.Candidate,
      StorageObjectType.Server,
      'SERVER_1',
      'candidate-lock'
    );

    expect(connector.releaseLock).toHaveBeenCalledTimes(2);
  });

  test('should throw 404 when server does not exist', async () => {
    connector.select.mockResolvedValueOnce([]);

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toMatchObject({
      status: 404,
      message: 'Server does not exist'
    });

    expect(connector.delete).not.toHaveBeenCalled();
  });

  test('should throw 463 when server is referenced by firmware resource', async () => {
    const firmwareReference = [
      {
        name: 'FW_1',
        server: 'SERVER_1'
      }
    ];

    connector.select
      .mockResolvedValueOnce([
        {
          label: 'SERVER_1'
        }
      ])
      .mockResolvedValueOnce(firmwareReference);

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toMatchObject({
      status: 463
    });

    expect(connector.delete).not.toHaveBeenCalled();
  });

  test('should throw 500 when datastore delete returns false', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          label: 'SERVER_1'
        }
      ])
      .mockResolvedValueOnce([]);

    connector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    connector.delete.mockResolvedValue(false);

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toMatchObject({
      status: 500,
      message: 'Delete server failed'
    });

    expect(connector.releaseLock).toHaveBeenCalledTimes(2);
  });

  test('should release locks when delete throws error', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          label: 'SERVER_1'
        }
      ])
      .mockResolvedValueOnce([]);

    connector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockResolvedValueOnce('candidate-lock');

    connector.delete.mockRejectedValue(
      new Error('Datastore delete failed')
    );

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toThrow('Datastore delete failed');

    expect(connector.releaseLock).toHaveBeenCalledWith('candidate-lock');
    expect(connector.releaseLock).toHaveBeenCalledWith('running-lock');
  });

  test('should release only running lock when candidate lock acquisition fails', async () => {
    connector.select
      .mockResolvedValueOnce([
        {
          label: 'SERVER_1'
        }
      ])
      .mockResolvedValueOnce([]);

    connector.acquireLock
      .mockResolvedValueOnce('running-lock')
      .mockRejectedValueOnce(new Error('Candidate lock failed'));

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toThrow('Candidate lock failed');

    expect(connector.releaseLock).toHaveBeenCalledWith('running-lock');
  });

  test('should fail when getInstance throws error', async () => {
    DatastoreConnector.getInstance.mockRejectedValue(
      new Error('Connector initialization failed')
    );

    await expect(
      deleteServer(
        body,
        'user',
        'originator',
        'xCorrelator',
        'traceIndicator',
        'customerJourney'
      )
    ).rejects.toThrow('Connector initialization failed');
  });
});