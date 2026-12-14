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
        DeviceModel: 'device-model'
    }
}));

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');

const {
    listExistingDeviceModels
} = require('./listExistingDeviceModels');

describe('listExistingDeviceModels', () => {

    let mockConnector;

    const runningDS = DatastoreName.Running;
    const deviceModelObjType = StorageObjectType.DeviceModel;

    beforeEach(() => {

        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    // ---------------------------------------------------------
    // Test 1: Successfully retrieve a single DeviceModel
    // ---------------------------------------------------------

    test('should return a single DeviceModel successfully', async () => {

        const deviceModelList = [
            {
                name: 'ALC_42%',
                approval: ['HuaweiFirmware,1.2.3'],
                'default-device-group': 'ALC_42%'
            }
        ];

        mockConnector.select.mockResolvedValue(deviceModelList);

        const result = await listExistingDeviceModels();

        expect(result).toEqual([
            {
                name: 'ALC_42%',
                'default-device-group': 'ALC_42%'
            }
        ]);

        expect(result).toHaveLength(1);
    });

    // ---------------------------------------------------------
    // Test 2: Successfully retrieve multiple DeviceModels
    // ---------------------------------------------------------

    test('should return multiple DeviceModels successfully', async () => {

        const deviceModelList = [
            {
                name: 'ALC_42%',
                approval: ['HuaweiFirmware,1.2.3'],
                'default-device-group': 'ALC_42%'
            },
            {
                name: 'Huawei_123',
                approval: [],
                'default-device-group': 'Huawei_Group'
            },
            {
                name: 'Nokia_456',
                approval: ['NokiaFirmware,2.0'],
                'default-device-group': 'Nokia_Group'
            }
        ];

        mockConnector.select.mockResolvedValue(deviceModelList);

        const result = await listExistingDeviceModels();

        expect(result).toEqual([
            {
                name: 'ALC_42%',
                'default-device-group': 'ALC_42%'
            },
            {
                name: 'Huawei_123',
                'default-device-group': 'Huawei_Group'
            },
            {
                name: 'Nokia_456',
                'default-device-group': 'Nokia_Group'
            }
        ]);

        expect(result).toHaveLength(3);
    });

    // ---------------------------------------------------------
    // Test 3: No DeviceModels exist
    // ---------------------------------------------------------

    test('should return an empty array when no DeviceModels exist', async () => {

        mockConnector.select.mockResolvedValue([]);

        const result = await listExistingDeviceModels();

        expect(result).toEqual([]);

        expect(result).toHaveLength(0);
    });

    // ---------------------------------------------------------
    // Test 4: Verify datastore select parameters
    // ---------------------------------------------------------

    test('should select DeviceModels from Running datastore', async () => {

        mockConnector.select.mockResolvedValue([]);

        await listExistingDeviceModels();

        expect(mockConnector.select).toHaveBeenCalledWith(
            runningDS,
            deviceModelObjType,
            {}
        );

        expect(mockConnector.select).toHaveBeenCalledTimes(1);
    });

    // ---------------------------------------------------------
    // Test 5: Verify only required fields are returned
    // ---------------------------------------------------------

    test('should return only name and default-device-group', async () => {

        const deviceModelList = [
            {
                name: 'ALC_42%',
                approval: ['HuaweiFirmware,1.2.3'],
                'default-device-group': 'ALC_42%',
                description: 'Test DeviceModel',
                status: 'active'
            }
        ];

        mockConnector.select.mockResolvedValue(deviceModelList);

        const result = await listExistingDeviceModels();

        expect(result[0]).toEqual({
            name: 'ALC_42%',
            'default-device-group': 'ALC_42%'
        });

        expect(result[0]).not.toHaveProperty('approval');
        expect(result[0]).not.toHaveProperty('description');
        expect(result[0]).not.toHaveProperty('status');
    });

    // ---------------------------------------------------------
    // Test 6: Missing default-device-group
    // ---------------------------------------------------------

    test('should handle missing default-device-group', async () => {

        const deviceModelList = [
            {
                name: 'ALC_42%',
                approval: []
            }
        ];

        mockConnector.select.mockResolvedValue(deviceModelList);

        const result = await listExistingDeviceModels();

        expect(result).toEqual([
            {
                name: 'ALC_42%',
                'default-device-group': undefined
            }
        ]);

        expect(result[0]).toHaveProperty('default-device-group');
    });

    // ---------------------------------------------------------
    // Test 7: Empty default-device-group
    // ---------------------------------------------------------

    test('should handle empty default-device-group', async () => {

        const deviceModelList = [
            {
                name: 'ALC_42%',
                approval: [],
                'default-device-group': ''
            }
        ];

        mockConnector.select.mockResolvedValue(deviceModelList);

        const result = await listExistingDeviceModels();

        expect(result).toEqual([
            {
                name: 'ALC_42%',
                'default-device-group': ''
            }
        ]);
    });

    // ---------------------------------------------------------
    // Test 8: Connector initialization failure
    // ---------------------------------------------------------

    test('should reject when DatastoreConnector initialization fails', async () => {

        DatastoreConnector.getInstance.mockRejectedValueOnce(
            new Error('Connector initialization failed')
        );

        await expect(
            listExistingDeviceModels()
        ).rejects.toThrow('Connector initialization failed');

        expect(mockConnector.select).not.toHaveBeenCalled();
    });

    // ---------------------------------------------------------
    // Test 9: Datastore select failure
    // ---------------------------------------------------------

    test('should reject when datastore select fails', async () => {

        mockConnector.select.mockRejectedValue(
            new Error('Datastore select failed')
        );

        await expect(
            listExistingDeviceModels()
        ).rejects.toThrow('Datastore select failed');

        expect(mockConnector.select).toHaveBeenCalledTimes(1);
    });

    // ---------------------------------------------------------
    // Test 10: Datastore returns null
    // ---------------------------------------------------------

    test('should reject when datastore returns null', async () => {

        mockConnector.select.mockResolvedValue(null);

        await expect(
            listExistingDeviceModels()
        ).rejects.toThrow(TypeError);
    });

    // ---------------------------------------------------------
    // Test 11: Verify connector initialization
    // ---------------------------------------------------------

    test('should initialize DatastoreConnector only once', async () => {

        mockConnector.select.mockResolvedValue([]);

        await listExistingDeviceModels();

        expect(DatastoreConnector.getInstance)
            .toHaveBeenCalledTimes(1);

        expect(mockConnector.select)
            .toHaveBeenCalledTimes(1);
    });

});