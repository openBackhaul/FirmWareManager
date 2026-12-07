'use strict';

const { listExistingServers } = require('./listExistingServers');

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

describe('listExistingServers', () => {
    let mockConnector;

    beforeEach(() => {
        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    test('should return list of servers', async () => {
        const serverList = [
            {
                label: 'server1',
                'user-name': 'admin1'
            },
            {
                label: 'server2',
                'user-name': 'admin2'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listExistingServers();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {}
        );

        expect(result).toEqual(serverList);
    });

    test('should return empty list when no servers exist', async () => {
        mockConnector.select.mockResolvedValue([]);

        const result = await listExistingServers();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {}
        );

        expect(result).toEqual([]);
    });

    test('should reject when getInstance throws error', async () => {
        DatastoreConnector.getInstance.mockRejectedValue(
            new Error('Failed to get connector')
        );

        await expect(
            listExistingServers()
        ).rejects.toThrow('Failed to get connector');
    });

    test('should reject when select throws error', async () => {
        mockConnector.select.mockRejectedValue(
            new Error('Database error')
        );

        await expect(
            listExistingServers()
        ).rejects.toThrow('Database error');

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.Server,
            {}
        );
    });
});