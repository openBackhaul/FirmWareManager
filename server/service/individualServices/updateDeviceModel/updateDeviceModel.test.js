'use strict';

// ============================================================
// MOCK DEPENDENCIES
// ============================================================

jest.mock('@openbackhaul/datastore-connector', () => ({
    DatastoreConnector: {
        getInstance: jest.fn()
    },
    DatastoreName: {
        Running: 'Running',
        Candidate: 'Candidate',
        DomainController: 'DomainController'
    },
    StorageObjectType: {
        DeviceModel: 'DeviceModel'
    },
    DomainControllerObjectType: {
        Function: 'Function'
    }
}));

jest.mock('@openbackhaul/logging-service', () => {
    const mockLogger = {
        info: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
        debug: jest.fn()
    };

    return {
        getLogger: jest.fn(() => mockLogger)
    };
});

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType,
    DomainControllerObjectType
} = require('@openbackhaul/datastore-connector');

const logger = require('@openbackhaul/logging-service').getLogger();

const { updateDeviceModel } = require('./updateDeviceModel');

// ============================================================
// TEST SUITE
// ============================================================

describe('updateDeviceModel', () => {

    const deviceModelName = 'ALC_42%';

    const runningDS = DatastoreName.Running;
    const domainControllerDS = DatastoreName.DomainController;

    const dmObjType = StorageObjectType.DeviceModel;
    const functionObjType = DomainControllerObjectType.Function;

    const validBody = {
        'device-model-name': deviceModelName,
        'hardware-extraction-function': 'extractHardware',
        'firmware-extraction-function': 'extractFirmware'
    };

    let connector;

    // ========================================================
    // HELPER FUNCTIONS
    // ========================================================

    const callService = (body = validBody) => {
        return updateDeviceModel(
            body,
            'test-user',
            'test-originator',
            'test-correlator',
            'test-trace',
            'test-journey'
        );
    };

    const createDeviceModelFunction = () => ({
        name: 'createDeviceModel',
        parameter: [
            {
                name: 'updateHwFunction',
                value: 'hardwareMeasurement'
            },
            {
                name: 'updateFwFunction',
                value: 'firmwareMeasurement'
            }
        ]
    });

    const createHardwareMeasurementFunction = () => ({
        name: 'hardwareMeasurement',
        parameter: [
            {
                name: deviceModelName,
                description: 'hardwareExtractionFunction',
                value: 'oldHardwareFunction'
            },
            {
                name: 'OTHER_MODEL',
                description: 'hardwareExtractionFunction',
                value: 'otherHardwareFunction'
            }
        ]
    });

    const createFirmwareMeasurementFunction = () => ({
        name: 'firmwareMeasurement',
        parameter: [
            {
                name: deviceModelName,
                description: 'firmwareExtractionFunction',
                value: 'oldFirmwareFunction'
            },
            {
                name: 'OTHER_MODEL',
                description: 'firmwareExtractionFunction',
                value: 'otherFirmwareFunction'
            }
        ]
    });

    // ========================================================
    // BEFORE EACH TEST
    // ========================================================

    beforeEach(() => {

        jest.clearAllMocks();

        connector = {
            select: jest.fn(),
            update: jest.fn().mockResolvedValue(true)
        };

        DatastoreConnector.getInstance.mockResolvedValue(connector);

        connector.select.mockImplementation(
            async (datastore, objectType, filter) => {

                // RunningDS DeviceModel
                if (
                    datastore === runningDS &&
                    objectType === dmObjType
                ) {
                    return [{
                        name: deviceModelName,
                        'default-device-group': deviceModelName
                    }];
                }

                // DomainController functions
                if (
                    datastore === domainControllerDS &&
                    objectType === functionObjType
                ) {
                    const functionName = filter?.name?.eq;

                    if (functionName === 'createDeviceModel') {
                        return [createDeviceModelFunction()];
                    }

                    if (functionName === 'hardwareMeasurement') {
                        return [createHardwareMeasurementFunction()];
                    }

                    if (functionName === 'firmwareMeasurement') {
                        return [createFirmwareMeasurementFunction()];
                    }
                }

                return [];
            }
        );
    });

    // ========================================================
    // 1. INPUT VALIDATION
    // ========================================================

    describe('Input validation', () => {

        test('should reject empty device-model-name with HTTP 400', async () => {

            await expect(
                callService({
                    'device-model-name': ''
                })
            ).rejects.toMatchObject({
                status: 400,
                message: 'Required device-model-name field must not be empty'
            });

            expect(DatastoreConnector.getInstance).not.toHaveBeenCalled();
        });

        test('should reject whitespace-only device-model-name', async () => {

            await expect(
                callService({
                    'device-model-name': '   '
                })
            ).rejects.toMatchObject({
                status: 400
            });
        });

        test('should reject missing device-model-name with TypeError', async () => {

            await expect(
                callService({})
            ).rejects.toThrow(TypeError);
        });

        test('should reject null device-model-name with TypeError', async () => {

            await expect(
                callService({
                    'device-model-name': null
                })
            ).rejects.toThrow(TypeError);
        });

        test('should reject numeric device-model-name with TypeError', async () => {

            await expect(
                callService({
                    'device-model-name': 123
                })
            ).rejects.toThrow(TypeError);
        });

        test('should reject empty hardware-extraction-function with HTTP 400', async () => {

            await expect(
                callService({
                    'device-model-name': deviceModelName,
                    'hardware-extraction-function': ''
                })
            ).rejects.toMatchObject({
                status: 400,
                message: 'Invalid hardware-extraction-function'
            });
        });

        test('should reject whitespace-only hardware-extraction-function', async () => {

            await expect(
                callService({
                    'device-model-name': deviceModelName,
                    'hardware-extraction-function': '   '
                })
            ).rejects.toMatchObject({
                status: 400
            });
        });

        test('should reject empty firmware-extraction-function with HTTP 400', async () => {

            await expect(
                callService({
                    'device-model-name': deviceModelName,
                    'firmware-extraction-function': ''
                })
            ).rejects.toMatchObject({
                status: 400,
                message: 'Invalid firmware-extraction-function'
            });
        });

        test('should reject whitespace-only firmware-extraction-function', async () => {

            await expect(
                callService({
                    'device-model-name': deviceModelName,
                    'firmware-extraction-function': '   '
                })
            ).rejects.toMatchObject({
                status: 400
            });
        });

        test('should allow optional extraction functions to be omitted', async () => {

            await expect(
                callService({
                    'device-model-name': deviceModelName
                })
            ).resolves.toBeUndefined();

            expect(connector.update).not.toHaveBeenCalled();
        });
    });

    // ========================================================
    // 2. DEVICE MODEL VALIDATION
    // ========================================================

    describe('DeviceModel validation', () => {

        test('should return HTTP 404 when DeviceModel does not exist', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === runningDS &&
                        objectType === dmObjType
                    ) {
                        return [];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).rejects.toMatchObject({
                status: 404,
                message: 'DeviceModel does not exist'
            });

            expect(connector.update).not.toHaveBeenCalled();
        });

        test('should check DeviceModel existence using correct filter', async () => {

            await callService({
                'device-model-name': deviceModelName
            });

            expect(connector.select).toHaveBeenCalledWith(
                runningDS,
                dmObjType,
                {
                    name: {
                        eq: deviceModelName
                    }
                }
            );
        });
    });

    // ========================================================
    // 3. HARDWARE EXTRACTION FUNCTION
    // ========================================================

    describe('Hardware extraction function', () => {

        const hardwareBody = {
            'device-model-name': deviceModelName,
            'hardware-extraction-function': 'extractHardware'
        };

        test('should update existing hardware extraction parameter', async () => {

            await expect(
                callService(hardwareBody)
            ).resolves.toBeUndefined();

            expect(connector.update).toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'hardwareMeasurement',
                {
                    name: 'hardwareMeasurement',
                    parameter: [
                        {
                            name: deviceModelName,
                            description: 'hardwareExtractionFunction',
                            value: 'extractHardware'
                        },
                        {
                            name: 'OTHER_MODEL',
                            description: 'hardwareExtractionFunction',
                            value: 'otherHardwareFunction'
                        }
                    ]
                }
            );

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should add new hardware extraction parameter when not found', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'hardwareMeasurement'
                    ) {
                        return [{
                            name: 'hardwareMeasurement',
                            parameter: []
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await callService(hardwareBody);

            expect(connector.update).toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'hardwareMeasurement',
                {
                    name: 'hardwareMeasurement',
                    parameter: [{
                        name: deviceModelName,
                        description: 'hardwareExtractionFunction',
                        value: 'extractHardware'
                    }]
                }
            );
        });

        test('should not modify original hardware measurement object', async () => {

            const originalFunction = createHardwareMeasurementFunction();

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'hardwareMeasurement'
                    ) {
                        return [originalFunction];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await callService(hardwareBody);

            expect(originalFunction.parameter[0].value).toBe(
                'oldHardwareFunction'
            );
        });

        test('should return HTTP 404 when createDeviceModel function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'createDeviceModel'
                    ) {
                        return [];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'createDeviceModel function not found'
            });
        });

        test('should return HTTP 404 when updateHwFunction parameter is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'createDeviceModel'
                    ) {
                        return [{
                            name: 'createDeviceModel',
                            parameter: []
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'updateHwFunction parameter not found'
            });
        });

        test('should return HTTP 404 when hardware measurement function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'hardwareMeasurement'
                    ) {
                        return [];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'Hardware measurement function not found'
            });
        });

        test('should return HTTP 404 when hardware parameter is not an array', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'hardwareMeasurement'
                    ) {
                        return [{
                            name: 'hardwareMeasurement',
                            parameter: null
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'hwMeasurementFunction parameter not array type'
            });
        });

        test('should return HTTP 500 when hardware update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(
                callService(hardwareBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'hardwareExtractionFunction update failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should log successful hardware extraction update', async () => {

            await callService(hardwareBody);

            expect(logger.info).toHaveBeenCalledWith(
                `hardwareExtractionFunction updated successfully with deviceModelName: ${deviceModelName}`
            );
        });
    });

    // ========================================================
    // 4. FIRMWARE EXTRACTION FUNCTION
    // ========================================================

    describe('Firmware extraction function', () => {

        const firmwareBody = {
            'device-model-name': deviceModelName,
            'firmware-extraction-function': 'extractFirmware'
        };

        test('should update existing firmware extraction parameter', async () => {

            await expect(
                callService(firmwareBody)
            ).resolves.toBeUndefined();

            expect(connector.update).toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'firmwareMeasurement',
                {
                    name: 'firmwareMeasurement',
                    parameter: [
                        {
                            name: deviceModelName,
                            description: 'firmwareExtractionFunction',
                            value: 'extractFirmware'
                        },
                        {
                            name: 'OTHER_MODEL',
                            description: 'firmwareExtractionFunction',
                            value: 'otherFirmwareFunction'
                        }
                    ]
                }
            );

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should add new firmware extraction parameter when not found', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'firmwareMeasurement'
                    ) {
                        return [{
                            name: 'firmwareMeasurement',
                            parameter: []
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await callService(firmwareBody);

            expect(connector.update).toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'firmwareMeasurement',
                {
                    name: 'firmwareMeasurement',
                    parameter: [{
                        name: deviceModelName,
                        description: 'firmwareExtractionFunction',
                        value: 'extractFirmware'
                    }]
                }
            );
        });

        test('should not modify original firmware measurement object', async () => {

            const originalFunction = createFirmwareMeasurementFunction();

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'firmwareMeasurement'
                    ) {
                        return [originalFunction];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await callService(firmwareBody);

            expect(originalFunction.parameter[0].value).toBe(
                'oldFirmwareFunction'
            );
        });

        test('should return HTTP 404 when updateFwFunction parameter is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'createDeviceModel'
                    ) {
                        return [{
                            name: 'createDeviceModel',
                            parameter: [{
                                name: 'updateHwFunction',
                                value: 'hardwareMeasurement'
                            }]
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(firmwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'updateFwFunction parameter not found'
            });
        });

        test('should return HTTP 404 when firmware measurement function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'firmwareMeasurement'
                    ) {
                        return [];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(firmwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'Firmware measurement function not found'
            });
        });

        test('should return HTTP 404 when firmware parameter is not an array', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'firmwareMeasurement'
                    ) {
                        return [{
                            name: 'firmwareMeasurement',
                            parameter: null
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService(firmwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'fwMeasurementFunction parameter not array type'
            });
        });

        test('should return HTTP 500 when firmware update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(
                callService(firmwareBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'firmwareExtractionFunction update failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should log successful firmware extraction update', async () => {

            await callService(firmwareBody);

            expect(logger.info).toHaveBeenCalledWith(
                `firmwareExtractionFunction updated successfully with deviceModelName: ${deviceModelName}`
            );
        });
    });

    // ========================================================
    // 5. BOTH EXTRACTION FUNCTIONS
    // ========================================================

    describe('Hardware and firmware extraction together', () => {

        test('should update both hardware and firmware extraction functions', async () => {

            await expect(
                callService(validBody)
            ).resolves.toBeUndefined();

            expect(connector.update).toHaveBeenCalledTimes(2);

            expect(connector.update).toHaveBeenNthCalledWith(
                1,
                domainControllerDS,
                functionObjType,
                'hardwareMeasurement',
                expect.objectContaining({
                    name: 'hardwareMeasurement'
                })
            );

            expect(connector.update).toHaveBeenNthCalledWith(
                2,
                domainControllerDS,
                functionObjType,
                'firmwareMeasurement',
                expect.objectContaining({
                    name: 'firmwareMeasurement'
                })
            );
        });

        test('should not update firmware when hardware update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(
                callService(validBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'hardwareExtractionFunction update failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should propagate firmware failure after hardware success', async () => {

            connector.update
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(
                callService(validBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'firmwareExtractionFunction update failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(2);
        });
    });

    // ========================================================
    // 6. DATASTORE FAILURE SCENARIOS
    // ========================================================

    describe('Datastore failures', () => {

        test('should propagate DatastoreConnector.getInstance failure', async () => {

            DatastoreConnector.getInstance.mockRejectedValueOnce(
                new Error('Connector initialization failed')
            );

            await expect(
                callService()
            ).rejects.toThrow('Connector initialization failed');

            expect(connector.select).not.toHaveBeenCalled();
        });

        test('should propagate RunningDS select failure', async () => {

            connector.select.mockRejectedValueOnce(
                new Error('RunningDS select failed')
            );

            await expect(
                callService()
            ).rejects.toThrow('RunningDS select failed');

            expect(connector.update).not.toHaveBeenCalled();
        });

        test('should propagate DomainController select failure', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (datastore === domainControllerDS) {
                        throw new Error('DomainController select failed');
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(
                callService()
            ).rejects.toThrow('DomainController select failed');

            expect(connector.update).not.toHaveBeenCalled();
        });

        test('should propagate hardware update exception', async () => {

            connector.update.mockRejectedValueOnce(
                new Error('Hardware update exception')
            );

            await expect(
                callService({
                    'device-model-name': deviceModelName,
                    'hardware-extraction-function': 'extractHardware'
                })
            ).rejects.toThrow('Hardware update exception');
        });

        test('should propagate firmware update exception', async () => {

            connector.update.mockRejectedValueOnce(
                new Error('Firmware update exception')
            );

            await expect(
                callService({
                    'device-model-name': deviceModelName,
                    'firmware-extraction-function': 'extractFirmware'
                })
            ).rejects.toThrow('Firmware update exception');
        });
    });
});