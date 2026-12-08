'use strict';

const { updateServer } = require('./updateServer');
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

describe('updateServer', () => {
    let mockConnector;

    beforeEach(() => {
        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn(),
            acquireLock: jest.fn(),
            copyDatastore: jest.fn(),
            update: jest.fn(),
            releaseLock: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    test('should update server successfully', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': 'old-user',
                password: 'old-password',
                'ssh-key': 'old-key'
            }
        ]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();
        mockConnector.update.mockResolvedValue(true);
        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            updateServer({
                'server-label': 'server1',
                'user-name': 'new-user',
                password: 'new-password',
                'ssh-key': 'new-key'
            })
        ).resolves.toBeUndefined();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {
                label: { eq: 'server1' }
            }
        );

        expect(mockConnector.update).toHaveBeenCalledWith(
            DatastoreName.Candidate,
            StorageObjectType.Server,
            'server1',
            {
                label: 'server1',
                'user-name': 'new-user',
                password: 'new-password',
                'ssh-key': 'new-key'
            },
            'candidate-lock'
        );

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('should throw 404 when server does not exist', async () => {
        mockConnector.select.mockResolvedValue([]);

        await expect(
            updateServer({
                'server-label': 'unknown-server'
            })
        ).rejects.toMatchObject({
            status: 404,
            message: 'Server does not exist'
        });

        expect(mockConnector.acquireLock).not.toHaveBeenCalled();
    });

    test('should throw 500 when update returns false', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1'
            }
        ]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();
        mockConnector.update.mockResolvedValue(false);
        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            updateServer({
                'server-label': 'server1'
            })
        ).rejects.toMatchObject({
            status: 500,
            message: 'Update failed'
        });

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('should update only user-name when provided', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': 'old-user',
                password: 'old-password',
                'ssh-key': 'old-key'
            }
        ]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();
        mockConnector.update.mockResolvedValue(true);
        mockConnector.releaseLock.mockResolvedValue();

        await updateServer({
            'server-label': 'server1',
            'user-name': 'new-user'
        });

        expect(mockConnector.update).toHaveBeenCalledWith(
            DatastoreName.Candidate,
            StorageObjectType.Server,
            'server1',
            {
                label: 'server1',
                'user-name': 'new-user',
                password: 'old-password',
                'ssh-key': 'old-key'
            },
            'candidate-lock'
        );
    });

    test('should release locks when update throws error', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1'
            }
        ]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockResolvedValue();

        mockConnector.update.mockRejectedValue(
            new Error('Update exception')
        );

        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            updateServer({
                'server-label': 'server1'
            })
        ).rejects.toThrow('Update exception');

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
        expect(mockConnector.releaseLock).toHaveBeenCalledWith('candidate-lock');
        expect(mockConnector.releaseLock).toHaveBeenCalledWith('running-lock');
    });

    test('should release locks when copyDatastore throws error', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1'
            }
        ]);

        mockConnector.acquireLock
            .mockResolvedValueOnce('running-lock')
            .mockResolvedValueOnce('candidate-lock');

        mockConnector.copyDatastore.mockRejectedValue(
            new Error('copy failed')
        );

        mockConnector.releaseLock.mockResolvedValue();

        await expect(
            updateServer({
                'server-label': 'server1'
            })
        ).rejects.toThrow('copy failed');

        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
    });
});