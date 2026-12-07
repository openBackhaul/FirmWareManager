'use strict';

const { listIncompleteServers } = require('./listIncompleteServers');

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
        Running: 'running'
    },
    StorageObjectType: {
        Server: 'server'
    }
}));

describe('listIncompleteServers', () => {
    let mockConnector;

    beforeEach(() => {
        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    test('should return empty array when all servers are complete', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': 'user1',
                password: 'password1',
                'ssh-key': 'ssh-key1'
            },
            {
                label: 'server2',
                'user-name': 'user2',
                password: 'password2',
                'ssh-key': 'ssh-key2'
            }
        ]);

        const result = await listIncompleteServers();

        expect(result).toEqual([]);

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {}
        );
    });

    test('should return labels of servers with missing user-name', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': '',
                password: 'password1',
                'ssh-key': 'ssh-key1'
            },
            {
                label: 'server2',
                'user-name': 'user2',
                password: 'password2',
                'ssh-key': 'ssh-key2'
            }
        ]);

        const result = await listIncompleteServers();

        expect(result).toEqual(['server1']);
    });

    test('should return labels of servers with missing password', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': 'user1',
                password: '',
                'ssh-key': 'ssh-key1'
            }
        ]);

        const result = await listIncompleteServers();

        expect(result).toEqual(['server1']);
    });

    test('should return labels of servers with missing ssh-key', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': 'user1',
                password: 'password1',
                'ssh-key': ''
            }
        ]);

        const result = await listIncompleteServers();

        expect(result).toEqual(['server1']);
    });

    test('should return labels of servers with null values', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': null,
                password: 'password1',
                'ssh-key': 'ssh-key1'
            },
            {
                label: 'server2',
                'user-name': 'user2',
                password: null,
                'ssh-key': 'ssh-key2'
            },
            {
                label: 'server3',
                'user-name': 'user3',
                password: 'password3',
                'ssh-key': null
            }
        ]);

        const result = await listIncompleteServers();

        expect(result).toEqual([
            'server1',
            'server2',
            'server3'
        ]);
    });

    test('should return labels of multiple incomplete servers', async () => {
        mockConnector.select.mockResolvedValue([
            {
                label: 'server1',
                'user-name': '',
                password: 'password1',
                'ssh-key': 'ssh-key1'
            },
            {
                label: 'server2',
                'user-name': 'user2',
                password: '',
                'ssh-key': 'ssh-key2'
            },
            {
                label: 'server3',
                'user-name': 'user3',
                password: 'password3',
                'ssh-key': 'ssh-key3'
            }
        ]);

        const result = await listIncompleteServers();

        expect(result).toEqual([
            'server1',
            'server2'
        ]);
    });

    test('should return empty array when no servers exist', async () => {
        mockConnector.select.mockResolvedValue([]);

        const result = await listIncompleteServers();

        expect(result).toEqual([]);
    });

    test('should reject when getInstance throws error', async () => {
        DatastoreConnector.getInstance.mockRejectedValue(
            new Error('Failed to get connector')
        );

        await expect(
            listIncompleteServers()
        ).rejects.toThrow('Failed to get connector');
    });

    test('should reject when select throws error', async () => {
        mockConnector.select.mockRejectedValue(
            new Error('Database error')
        );

        await expect(
            listIncompleteServers()
        ).rejects.toThrow('Database error');

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {}
        );
    });
});