'use strict';

jest.mock('@openbackhaul/datastore-connector', () => ({
    DatastoreConnector: {
        getInstance: jest.fn()
    },
    DatastoreName: {
        Running: 'running',
        Candidate: 'candidate'
    },
    StorageObjectType: {
        FirmwareResource: 'firmware-resource',
        Server: 'server'
    }
}));

jest.mock('@openbackhaul/logging-service', () => ({
    getLogger: jest.fn(() => ({
        info: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
        debug: jest.fn()
    }))
}));

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');

const { createFirmwareResource } = require('./createFirmwareResource');

describe('createFirmwareResource', () => {

    let mockConnector;
    let requestBody;

    const runningDS = DatastoreName.Running;
    const candidateDS = DatastoreName.Candidate;

    const firmwareResourceObjType = StorageObjectType.FirmwareResource;
    const serverObjType = StorageObjectType.Server;

    const rLock = 'running-lock';
    const cLock = 'candidate-lock';

    beforeEach(() => {

        jest.clearAllMocks();

        requestBody = {
            'firmware-resource-name': 'HuaweiFirmware',
            'firmware-resource-version': '1.2.3',
            'server-label': 'Server1',
            'source-uri': 'https://example.com/firmware',
            'file-name': 'firmware.bin'
        };

        mockConnector = {
            select: jest.fn(),
            acquireLock: jest.fn(),
            copyDatastore: jest.fn(),
            insert: jest.fn(),
            releaseLock: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

        // Default select responses:
        // 1. FirmwareResource does not exist
        // 2. Server exists
        // 3. Combination does not exist
        mockConnector.select
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ label: 'Server1' }])
            .mockResolvedValueOnce([]);

        mockConnector.acquireLock
            .mockResolvedValueOnce(rLock)
            .mockResolvedValueOnce(cLock);

        mockConnector.copyDatastore.mockResolvedValue(true);

        mockConnector.insert.mockResolvedValue(true);

        mockConnector.releaseLock.mockResolvedValue(true);
    });

    // ---------------------------------------------------------
    // Test 1: Successful FirmwareResource creation
    // ---------------------------------------------------------

    test('should create FirmwareResource successfully', async () => {

        await expect(
            createFirmwareResource(requestBody)
        ).resolves.toBeUndefined();

        expect(DatastoreConnector.getInstance)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.select)
            .toHaveBeenCalledTimes(3);

        expect(mockConnector.acquireLock)
            .toHaveBeenCalledTimes(2);

        expect(mockConnector.copyDatastore)
            .toHaveBeenCalledTimes(2);

        expect(mockConnector.insert)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledTimes(2);
    });

    // ---------------------------------------------------------
    // Test 2: Validate FirmwareResource existence query
    // ---------------------------------------------------------

    test('should check whether FirmwareResource already exists', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.select).toHaveBeenNthCalledWith(
            1,
            runningDS,
            firmwareResourceObjType,
            {
                and: [
                    {
                        name: {
                            eq: 'HuaweiFirmware'
                        }
                    },
                    {
                        version: {
                            eq: '1.2.3'
                        }
                    }
                ]
            }
        );
    });

    // ---------------------------------------------------------
    // Test 3: Validate Server existence query
    // ---------------------------------------------------------

    test('should check whether Server exists', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.select).toHaveBeenNthCalledWith(
            2,
            runningDS,
            serverObjType,
            {
                label: {
                    eq: 'Server1'
                }
            }
        );
    });

    // ---------------------------------------------------------
    // Test 4: Validate combination existence query
    // ---------------------------------------------------------

    test('should check server, source-uri and file-name combination', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.select).toHaveBeenNthCalledWith(
            3,
            runningDS,
            firmwareResourceObjType,
            {
                and: [
                    {
                        server: {
                            eq: 'Server1'
                        }
                    },
                    {
                        'source-uri': {
                            eq: 'https://example.com/firmware'
                        }
                    },
                    {
                        'file-name': {
                            eq: 'firmware.bin'
                        }
                    }
                ]
            }
        );
    });

    // ---------------------------------------------------------
    // Test 5: Validate FirmwareResource insert
    // ---------------------------------------------------------

    test('should insert FirmwareResource into Candidate datastore', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.insert).toHaveBeenCalledWith(
            candidateDS,
            firmwareResourceObjType,
            'HuaweiFirmware,1.2.3',
            {
                name: 'HuaweiFirmware',
                version: '1.2.3',
                server: 'Server1',
                'source-uri': 'https://example.com/firmware',
                'file-name': 'firmware.bin'
            },
            cLock
        );
    });

    // ---------------------------------------------------------
    // Test 6: Empty FirmwareResource name
    // ---------------------------------------------------------

    test('should return 400 when firmware-resource-name is empty', async () => {

        requestBody['firmware-resource-name'] = '';

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 400,
            message: 'Required fields must not be empty'
        });

        expect(DatastoreConnector.getInstance)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 7: Empty FirmwareResource version
    // ---------------------------------------------------------

    test('should return 400 when firmware-resource-version is empty', async () => {

        requestBody['firmware-resource-version'] = '';

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 400,
            message: 'Required fields must not be empty'
        });
    });

    // ---------------------------------------------------------
    // Test 8: Empty Server label
    // ---------------------------------------------------------

    test('should return 400 when server-label is empty', async () => {

        requestBody['server-label'] = '';

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 400,
            message: 'Required fields must not be empty'
        });
    });

    // ---------------------------------------------------------
    // Test 9: Whitespace-only mandatory fields
    // ---------------------------------------------------------

    test.each([
        'firmware-resource-name',
        'firmware-resource-version',
        'server-label'
    ])('should return 400 when %s contains only spaces', async (field) => {

        requestBody[field] = '   ';

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 400,
            message: 'Required fields must not be empty'
        });
    });

    // ---------------------------------------------------------
    // Test 10: FirmwareResource already exists
    // ---------------------------------------------------------

    test('should return 409 when FirmwareResource already exists', async () => {

        mockConnector.select.mockReset();

        mockConnector.select.mockResolvedValueOnce([
            {
                name: 'HuaweiFirmware',
                version: '1.2.3'
            }
        ]);

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 409,
            message: 'FirmwareResource already exists'
        });

        expect(mockConnector.select)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.acquireLock)
            .not.toHaveBeenCalled();

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 11: Server does not exist
    // ---------------------------------------------------------

    test('should return 404 when Server does not exist', async () => {

        mockConnector.select.mockReset();

        mockConnector.select
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 404,
            message: 'Server does not exist'
        });

        expect(mockConnector.select)
            .toHaveBeenCalledTimes(2);

        expect(mockConnector.acquireLock)
            .not.toHaveBeenCalled();

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 12: Combination already exists
    // ---------------------------------------------------------

    test('should return 422 when combination already exists', async () => {

        mockConnector.select.mockReset();

        mockConnector.select
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ label: 'Server1' }])
            .mockResolvedValueOnce([
                {
                    server: 'Server1',
                    'source-uri': 'https://example.com/firmware',
                    'file-name': 'firmware.bin'
                }
            ]);

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 422,
            message: 'server-label, source-uri, file-name combination already documented'
        });

        expect(mockConnector.select)
            .toHaveBeenCalledTimes(3);

        expect(mockConnector.acquireLock)
            .not.toHaveBeenCalled();

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 13: Running datastore lock failure
    // ---------------------------------------------------------

    test('should reject when Running datastore lock acquisition fails', async () => {

        mockConnector.acquireLock.mockReset();

        mockConnector.acquireLock.mockRejectedValueOnce(
            new Error('Running lock failed')
        );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Running lock failed');

        expect(mockConnector.releaseLock)
            .not.toHaveBeenCalled();

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 14: Candidate datastore lock failure
    // ---------------------------------------------------------

    test('should release Running lock when Candidate lock acquisition fails', async () => {

        mockConnector.acquireLock.mockReset();

        mockConnector.acquireLock
            .mockResolvedValueOnce(rLock)
            .mockRejectedValueOnce(
                new Error('Candidate lock failed')
            );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Candidate lock failed');

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledWith(rLock);

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 15: Running to Candidate copy failure
    // ---------------------------------------------------------

    test('should reject when Running to Candidate copy fails', async () => {

        mockConnector.copyDatastore.mockReset();

        mockConnector.copyDatastore.mockRejectedValueOnce(
            new Error('Datastore copy failed')
        );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Datastore copy failed');

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledTimes(2);
    });

    // ---------------------------------------------------------
    // Test 16: FirmwareResource insert failure
    // ---------------------------------------------------------

    test('should return 500 when insert returns false', async () => {

        mockConnector.insert.mockResolvedValue(false);

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toMatchObject({
            status: 500,
            message: 'FirmwareResource Insert failed'
        });

        expect(mockConnector.copyDatastore)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledTimes(2);
    });

    // ---------------------------------------------------------
    // Test 17: Insert throws an exception
    // ---------------------------------------------------------

    test('should reject when insert throws an exception', async () => {

        mockConnector.insert.mockRejectedValue(
            new Error('Database insert error')
        );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Database insert error');

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledTimes(2);
    });

    // ---------------------------------------------------------
    // Test 18: Candidate to Running copy failure
    // ---------------------------------------------------------

    test('should reject when Candidate to Running copy fails', async () => {

        mockConnector.copyDatastore.mockReset();

        mockConnector.copyDatastore
            .mockResolvedValueOnce(true)
            .mockRejectedValueOnce(
                new Error('Commit failed')
            );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Commit failed');

        expect(mockConnector.insert)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.releaseLock)
            .toHaveBeenCalledTimes(2);
    });

    // ---------------------------------------------------------
    // Test 19: Validate datastore copy order
    // ---------------------------------------------------------

    test('should copy Running to Candidate and Candidate to Running', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.copyDatastore).toHaveBeenNthCalledWith(
            1,
            runningDS,
            candidateDS,
            rLock,
            cLock
        );

        expect(mockConnector.copyDatastore).toHaveBeenNthCalledWith(
            2,
            candidateDS,
            runningDS,
            cLock,
            rLock
        );
    });

    // ---------------------------------------------------------
    // Test 20: Validate lock acquisition order
    // ---------------------------------------------------------

    test('should acquire Running lock before Candidate lock', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.acquireLock).toHaveBeenNthCalledWith(
            1,
            runningDS
        );

        expect(mockConnector.acquireLock).toHaveBeenNthCalledWith(
            2,
            candidateDS
        );
    });

    // ---------------------------------------------------------
    // Test 21: Validate lock release order
    // ---------------------------------------------------------

    test('should release Candidate lock before Running lock', async () => {

        await createFirmwareResource(requestBody);

        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(
            1,
            cLock
        );

        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(
            2,
            rLock
        );
    });

    // ---------------------------------------------------------
    // Test 22: Optional source-uri is undefined
    // ---------------------------------------------------------

    test('should not include source-uri when undefined', async () => {

        delete requestBody['source-uri'];

        await createFirmwareResource(requestBody);

        const insertedObject = mockConnector.insert.mock.calls[0][3];

        expect(insertedObject).not.toHaveProperty('source-uri');

        expect(insertedObject).toHaveProperty(
            'name',
            'HuaweiFirmware'
        );
    });

    // ---------------------------------------------------------
    // Test 23: Optional file-name is undefined
    // ---------------------------------------------------------

    test('should not include file-name when undefined', async () => {

        delete requestBody['file-name'];

        await createFirmwareResource(requestBody);

        const insertedObject = mockConnector.insert.mock.calls[0][3];

        expect(insertedObject).not.toHaveProperty('file-name');

        expect(insertedObject).toHaveProperty(
            'version',
            '1.2.3'
        );
    });

    // ---------------------------------------------------------
    // Test 24: Datastore select failure
    // ---------------------------------------------------------

    test('should reject when FirmwareResource select fails', async () => {

        mockConnector.select.mockReset();

        mockConnector.select.mockRejectedValueOnce(
            new Error('Datastore select failed')
        );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Datastore select failed');

        expect(mockConnector.acquireLock)
            .not.toHaveBeenCalled();

        expect(mockConnector.insert)
            .not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 25: Connector initialization failure
    // ---------------------------------------------------------

    test('should reject when DatastoreConnector initialization fails', async () => {

        DatastoreConnector.getInstance.mockRejectedValueOnce(
            new Error('Connector initialization failed')
        );

        await expect(
            createFirmwareResource(requestBody)
        ).rejects.toThrow('Connector initialization failed');

        expect(mockConnector.select)
            .not.toHaveBeenCalled();
    });

});