'use strict';

// Mock datastore connector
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

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');

const {
    listIncompleteServers
} = require('./listIncompleteServers');

describe('listIncompleteServers', () => {

    let mockConnector;

    const runningDS = DatastoreName.Running;
    const serverObjType = StorageObjectType.Server;

    beforeEach(() => {

        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    // ---------------------------------------------------------
    // Test 1: Empty user-name
    // ---------------------------------------------------------

    test('should return Server label when user-name is empty', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': '',
                password: 'password123',
                'ssh-key': 'ssh123'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 2: Empty password
    // ---------------------------------------------------------

    test('should return Server label when password is empty', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': 'admin',
                password: '',
                'ssh-key': 'ssh123'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 3: Empty ssh-key
    // ---------------------------------------------------------

    test('should return Server label when ssh-key is empty', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': 'admin',
                password: 'password123',
                'ssh-key': ''
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 4: Null user-name
    // ---------------------------------------------------------

    test('should return Server label when user-name is null', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': null,
                password: 'password123',
                'ssh-key': 'ssh123'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 5: Null password
    // ---------------------------------------------------------

    test('should return Server label when password is null', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': 'admin',
                password: null,
                'ssh-key': 'ssh123'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 6: Null ssh-key
    // ---------------------------------------------------------

    test('should return Server label when ssh-key is null', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': 'admin',
                password: 'password123',
                'ssh-key': null
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 7: Undefined required fields
    // ---------------------------------------------------------

    test.each([
        'user-name',
        'password',
        'ssh-key'
    ])('should return Server label when %s is undefined', async (field) => {

        const server = {
            label: 'Server1',
            'user-name': 'admin',
            password: 'password123',
            'ssh-key': 'ssh123'
        };

        delete server[field];

        mockConnector.select.mockResolvedValue([server]);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 8: Multiple incomplete Servers
    // ---------------------------------------------------------

    test('should return multiple incomplete Server labels', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': '',
                password: 'password123',
                'ssh-key': 'ssh123'
            },
            {
                label: 'Server2',
                'user-name': 'admin',
                password: '',
                'ssh-key': 'ssh123'
            },
            {
                label: 'Server3',
                'user-name': 'admin',
                password: 'password123',
                'ssh-key': ''
            },
            {
                label: 'Server4',
                'user-name': 'admin',
                password: 'password123',
                'ssh-key': 'ssh123'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual([
            'Server1',
            'Server2',
            'Server3'
        ]);

        expect(result).toHaveLength(3);
    });

    // ---------------------------------------------------------
    // Test 9: All Servers complete
    // ---------------------------------------------------------

    test('should return empty array when all Servers are complete', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': 'admin',
                password: 'password123',
                'ssh-key': 'ssh123'
            },
            {
                label: 'Server2',
                'user-name': 'user',
                password: 'password456',
                'ssh-key': 'ssh456'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual([]);

        expect(result).toHaveLength(0);
    });

    // ---------------------------------------------------------
    // Test 10: No Servers exist
    // ---------------------------------------------------------

    test('should return empty array when no Servers exist', async () => {

        mockConnector.select.mockResolvedValue([]);

        const result = await listIncompleteServers();

        expect(result).toEqual([]);

        expect(result).toHaveLength(0);
    });

    // ---------------------------------------------------------
    // Test 11: Verify datastore select parameters
    // ---------------------------------------------------------

    test('should select Servers from Running datastore', async () => {

        mockConnector.select.mockResolvedValue([]);

        await listIncompleteServers();

        expect(mockConnector.select).toHaveBeenCalledWith(
            runningDS,
            serverObjType,
            {}
        );

        expect(mockConnector.select).toHaveBeenCalledTimes(1);
    });

    // ---------------------------------------------------------
    // Test 12: Return only Server labels
    // ---------------------------------------------------------

    test('should return only Server labels', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': '',
                password: 'password123',
                'ssh-key': 'ssh123',
                description: 'Test Server'
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);

        expect(typeof result[0]).toBe('string');

        expect(result[0]).toBe('Server1');
    });

    // ---------------------------------------------------------
    // Test 13: Connector initialization failure
    // ---------------------------------------------------------

    test('should reject when DatastoreConnector initialization fails', async () => {

        DatastoreConnector.getInstance.mockRejectedValueOnce(
            new Error('Connector initialization failed')
        );

        await expect(
            listIncompleteServers()
        ).rejects.toThrow('Connector initialization failed');

        expect(mockConnector.select).not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 14: Datastore select failure
    // ---------------------------------------------------------

    test('should reject when datastore select fails', async () => {

        mockConnector.select.mockRejectedValue(
            new Error('Datastore select failed')
        );

        await expect(
            listIncompleteServers()
        ).rejects.toThrow('Datastore select failed');

        expect(mockConnector.select).toHaveBeenCalledTimes(1);
    });

    // ---------------------------------------------------------
    // Test 15: Datastore returns null
    // ---------------------------------------------------------

    test('should reject when datastore returns null', async () => {

        mockConnector.select.mockResolvedValue(null);

        await expect(
            listIncompleteServers()
        ).rejects.toThrow(TypeError);
    });

    // ---------------------------------------------------------
    // Test 16: Connector initialized once
    // ---------------------------------------------------------

    test('should initialize DatastoreConnector only once', async () => {

        mockConnector.select.mockResolvedValue([]);

        await listIncompleteServers();

        expect(DatastoreConnector.getInstance)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.select)
            .toHaveBeenCalledTimes(1);
    });

    // ---------------------------------------------------------
    // Test 17: Multiple missing fields
    // ---------------------------------------------------------

    test('should return Server label when multiple fields are empty', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': '',
                password: '',
                'ssh-key': ''
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1']);
    });

    // ---------------------------------------------------------
    // Test 18: Mixed null and empty fields
    // ---------------------------------------------------------

    test('should return Server label when fields contain null and empty values', async () => {

        const serverList = [
            {
                label: 'Server1',
                'user-name': null,
                password: '',
                'ssh-key': 'ssh123'
            },
            {
                label: 'Server2',
                'user-name': 'admin',
                password: null,
                'ssh-key': ''
            }
        ];

        mockConnector.select.mockResolvedValue(serverList);

        const result = await listIncompleteServers();

        expect(result).toEqual(['Server1', 'Server2']);
    });

});