'use strict';

// --------------------------------------------------
// Mock logger
// --------------------------------------------------

jest.mock('@openbackhaul/logging-service', () => {

    const mockLogger = {
        error: jest.fn(),
        warn: jest.fn(),
        info: jest.fn(),
        debug: jest.fn()
    };

    return {
        getLogger: jest.fn(() => mockLogger)
    };
});

// --------------------------------------------------
// Mock datastore connector
// --------------------------------------------------

jest.mock('@openbackhaul/datastore-connector', () => ({
    DatastoreConnector: {
        getInstance: jest.fn()
    },
    DatastoreName: {
        Running: 'Running'
    },
    StorageObjectType: {
        DeviceModel: 'DeviceModel'
    }
}));

// --------------------------------------------------
// Import dependencies
// --------------------------------------------------

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');

const logger = require('@openbackhaul/logging-service').getLogger();

const {
    listExistingFirmwareApprovals
} = require('./listExistingFirmwareApprovals');

// --------------------------------------------------
// Test suite
// --------------------------------------------------

describe('listExistingFirmwareApprovals', () => {

    let mockConnector;
    let mockSelect;

    const user = 'testUser';
    const originator = 'testOriginator';
    const xCorrelator = 'testXCorrelator';
    const traceIndicator = '1';
    const customerJourney = 'testCustomerJourney';

    const callService = (body) => {
        return listExistingFirmwareApprovals(
            body,
            user,
            originator,
            xCorrelator,
            traceIndicator,
            customerJourney
        );
    };

    beforeEach(() => {

        jest.clearAllMocks();

        mockSelect = jest.fn();

        mockConnector = {
            select: mockSelect
        };

        DatastoreConnector.getInstance.mockResolvedValue(
            mockConnector
        );
    });

    // --------------------------------------------------
    // Test 1: Single firmware approval
    // --------------------------------------------------

    test('should return a single firmware approval', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: [
                    'HuaweiFirmware,1.2.3'
                ]
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([
            {
                'firmware-resource-name': 'HuaweiFirmware',
                'firmware-resource-version': '1.2.3'
            }
        ]);

        expect(mockSelect).toHaveBeenCalledTimes(1);
    });

    // --------------------------------------------------
    // Test 2: Multiple firmware approvals
    // --------------------------------------------------

    test('should return multiple firmware approvals', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: [
                    'HuaweiFirmware,1.2.3',
                    'NokiaFirmware,2.0.0',
                    'EricssonFirmware,3.1.0'
                ]
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([
            {
                'firmware-resource-name': 'HuaweiFirmware',
                'firmware-resource-version': '1.2.3'
            },
            {
                'firmware-resource-name': 'NokiaFirmware',
                'firmware-resource-version': '2.0.0'
            },
            {
                'firmware-resource-name': 'EricssonFirmware',
                'firmware-resource-version': '3.1.0'
            }
        ]);
    });

    // --------------------------------------------------
    // Test 3: Empty device-model-name
    // --------------------------------------------------

    test('should return 400 for empty device-model-name', async () => {

        await expect(
            callService({
                'device-model-name': ''
            })
        ).rejects.toMatchObject({
            status: 400,
            message: 'Invalid device-model-name parameter'
        });

        expect(logger.error).toHaveBeenCalledWith(
            'Invalid device-model-name parameter'
        );

        expect(DatastoreConnector.getInstance)
            .not.toHaveBeenCalled();
    });

    // --------------------------------------------------
    // Test 4: Whitespace device-model-name
    // --------------------------------------------------

    test('should return 400 for whitespace device-model-name', async () => {

        await expect(
            callService({
                'device-model-name': '   '
            })
        ).rejects.toMatchObject({
            status: 400,
            message: 'Invalid device-model-name parameter'
        });

        expect(logger.error).toHaveBeenCalledWith(
            'Invalid device-model-name parameter'
        );

        expect(mockSelect).not.toHaveBeenCalled();
    });

    // --------------------------------------------------
    // Test 5: DeviceModel does not exist
    // --------------------------------------------------

    test('should return 404 when DeviceModel does not exist', async () => {

        mockSelect.mockResolvedValue([]);

        await expect(
            callService({
                'device-model-name': 'UnknownDeviceModel'
            })
        ).rejects.toMatchObject({
            status: 404,
            message: 'DeviceModel does not exist'
        });

        expect(logger.error).toHaveBeenCalledWith(
            'DeviceModel does not exist with name: UnknownDeviceModel'
        );
    });

    // --------------------------------------------------
    // Test 6: Empty approval array
    // --------------------------------------------------

    test('should return empty array when approval list is empty', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: []
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([]);
    });

    // --------------------------------------------------
    // Test 7: Missing approval property
    // --------------------------------------------------

    test('should return empty array when approval property is missing', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%'
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([]);
    });

    // --------------------------------------------------
    // Test 8: Approval property is not an array
    // --------------------------------------------------

    test('should return empty array when approval is not an array', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: 'HuaweiFirmware,1.2.3'
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([]);
    });

    // --------------------------------------------------
    // Test 9: Skip non-string approval entries
    // --------------------------------------------------

    test('should skip non-string approval entries', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: [
                    'HuaweiFirmware,1.2.3',
                    null,
                    123,
                    {},
                    'NokiaFirmware,2.0.0'
                ]
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([
            {
                'firmware-resource-name': 'HuaweiFirmware',
                'firmware-resource-version': '1.2.3'
            },
            {
                'firmware-resource-name': 'NokiaFirmware',
                'firmware-resource-version': '2.0.0'
            }
        ]);

        expect(logger.warn).toHaveBeenCalledTimes(3);
    });

    // --------------------------------------------------
    // Test 10: Skip invalid approval formats
    // --------------------------------------------------

    test('should skip invalid approval formats', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: [
                    'HuaweiFirmware',
                    ',1.2.3',
                    'HuaweiFirmware,',
                    '',
                    'NokiaFirmware,2.0.0'
                ]
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([
            {
                'firmware-resource-name': 'NokiaFirmware',
                'firmware-resource-version': '2.0.0'
            }
        ]);

        expect(logger.warn).toHaveBeenCalledTimes(4);
    });

    // --------------------------------------------------
    // Test 11: Multiple commas in approval
    // --------------------------------------------------

    test('should split approval at the first comma', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: [
                    'HuaweiFirmware,1.2.3,build1'
                ]
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result).toEqual([
            {
                'firmware-resource-name': 'HuaweiFirmware',
                'firmware-resource-version': '1.2.3,build1'
            }
        ]);
    });

    // --------------------------------------------------
    // Test 12: Verify datastore parameters
    // --------------------------------------------------

    test('should call datastore select with correct parameters', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: []
            }
        ]);

        await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(DatastoreConnector.getInstance)
            .toHaveBeenCalledTimes(1);

        expect(mockSelect).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.DeviceModel,
            {
                name: {
                    eq: 'ALC_42%'
                }
            }
        );

        expect(mockSelect).toHaveBeenCalledTimes(1);
    });

    // --------------------------------------------------
    // Test 13: Datastore connection failure
    // --------------------------------------------------

    test('should reject when datastore connection fails', async () => {

        const error = new Error('Datastore connection failed');

        DatastoreConnector.getInstance.mockRejectedValue(error);

        await expect(
            callService({
                'device-model-name': 'ALC_42%'
            })
        ).rejects.toThrow('Datastore connection failed');

        expect(mockSelect).not.toHaveBeenCalled();
    });

    // --------------------------------------------------
    // Test 14: Datastore select failure
    // --------------------------------------------------

    test('should reject when datastore select fails', async () => {

        const error = new Error('Datastore select failed');

        mockSelect.mockRejectedValue(error);

        await expect(
            callService({
                'device-model-name': 'ALC_42%'
            })
        ).rejects.toThrow('Datastore select failed');
    });

    // --------------------------------------------------
    // Test 15: Preserve approval order
    // --------------------------------------------------

    test('should preserve firmware approval order', async () => {

        mockSelect.mockResolvedValue([
            {
                name: 'ALC_42%',
                approval: [
                    'FirmwareC,3.0',
                    'FirmwareA,1.0',
                    'FirmwareB,2.0'
                ]
            }
        ]);

        const result = await callService({
            'device-model-name': 'ALC_42%'
        });

        expect(result.map(
            item => item['firmware-resource-name']
        )).toEqual([
            'FirmwareC',
            'FirmwareA',
            'FirmwareB'
        ]);
    });

});