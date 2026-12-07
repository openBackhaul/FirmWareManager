'use strict';

const { createServer } = require('./createServer');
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
        Running: 'running',
        Candidate: 'candidate'
    },
    StorageObjectType: {
        Server: 'server'
    }
}));

jest.mock('@openbackhaul/logging-service', () => ({
    getLogger: () => ({
        info: jest.fn(),
        error: jest.fn()
    })
}));

describe('createServer', () => {
    let mockConnector;

    beforeEach(() => {
        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn(),
            acquireLock: jest.fn(),
            copyDatastore: jest.fn(),
            insert: jest.fn(),
            releaseLock: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    test('should create server successfully', async () => {
        mockConnector.select.mockResolvedValue([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();
        mockConnector.insert.mockResolvedValue(true);
        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            createServer({
                'server-label': 'server1',
                'user-name': 'admin',
                password: 'password',
                'ssh-key': 'ssh-key-data'
            })
        ).resolves.toBeUndefined();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {
                label: { eq: 'server1' }
            }
        );

        expect(mockConnector.insert).toHaveBeenCalledWith(
            DatastoreName.Candidate,
            StorageObjectType.Server,
            'server1',
            {
                label: 'server1',
                'user-name': 'admin',
                password: 'password',
                'ssh-key': 'ssh-key-data'
            },
            'candidate-lock'
        );

        expect(mockConnector.copyDatastore).toHaveBeenCalledTimes(2);
        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('should throw 409 when server already exists', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1'
            }
        ]);

        await expect(
            createServer({
                'server-label': 'server1',
                'user-name': 'admin'
            })
        ).rejects.toMatchObject({
            status: 409,
            message: 'Server already exists'
        });

        expect(mockConnector.acquireLock).not.toHaveBeenCalled();
        expect(mockConnector.insert).not.toHaveBeenCalled();
    });

    test('should throw 500 when insert returns false', async () => {
        mockConnector.select.mockResolvedValue([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();

        mockConnector.insert.mockResolvedValue(false);

        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            createServer({
                'server-label': 'server1',
                'user-name': 'admin'
            })
        ).rejects.toMatchObject({
            status: 500,
            message: 'Insert failed'
        });

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('should insert only mandatory field', async () => {
        mockConnector.select.mockResolvedValue([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();
        mockConnector.insert.mockResolvedValue(true);
        mockConnector.releaseLock.mockResolvedValue();

        await createServer({
            'server-label': 'server1'
        });

        expect(mockConnector.insert).toHaveBeenCalledWith(
            DatastoreName.Candidate,
            StorageObjectType.Server,
            'server1',
            {
                label: 'server1'
            },
            'candidate-lock'
        );
    });

    test('should release locks when insert throws error', async () => {
        mockConnector.select.mockResolvedValue([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();

        mockConnector.insert.mockRejectedValue(
            new Error('Insert exception')
        );

        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            createServer({
                'server-label': 'server1'
            })
        ).rejects.toThrow('Insert exception');

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
        expect(mockConnector.releaseLock).toHaveBeenCalledWith('candidate-lock');
        expect(mockConnector.releaseLock).toHaveBeenCalledWith('running-lock');
    });

    test('should release locks when copyDatastore throws error', async () => {
        mockConnector.select.mockResolvedValue([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockRejectedValue(
            new Error('copy failed')
        );

        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            createServer({
                'server-label': 'server1'
            })
        ).rejects.toThrow('copy failed');

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
        expect(mockConnector.insert).not.toHaveBeenCalled();
    });

    test('should release only running lock when candidate lock acquisition fails', async () => {
        mockConnector.select.mockResolvedValue([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockRejectedValueOnce(new Error('candidate lock failed'));

        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            createServer({
                'server-label': 'server1'
            })
        ).rejects.toThrow('candidate lock failed');

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(1);
        expect(mockConnector.releaseLock).toHaveBeenCalledWith('running-lock');
    });
});