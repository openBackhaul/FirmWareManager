'use strict';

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
        DeviceModel: 'DeviceModel',
        DeviceGroup: 'DeviceGroup',
        Device: 'Device'
    },
    DomainControllerObjectType: {
        Function: 'Function'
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
    StorageObjectType,
    DomainControllerObjectType
} = require('@openbackhaul/datastore-connector');

const logger = require('@openbackhaul/logging-service').getLogger();
const { createDeviceModel } = require('./createDeviceModel');

describe('createDeviceModel', () => {

    const deviceModelName = 'ALC_42%';

    const validBody = {
        'device-model-name': deviceModelName,
        'hardware-extraction-function': 'extractHardware',
        'firmware-extraction-function': 'extractFirmware'
    };

    let connector;

    const runningDS = DatastoreName.Running;
    const candidateDS = DatastoreName.Candidate;
    const domainControllerDS = DatastoreName.DomainController;

    const dmObjType = StorageObjectType.DeviceModel;
    const dgObjType = StorageObjectType.DeviceGroup;
    const deviceObjType = StorageObjectType.Device;
    const functionObjType = DomainControllerObjectType.Function;

    const runningLock = 'running-lock';
    const candidateLock = 'candidate-lock';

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

    const hardwareMeasurementFunction = () => ({
        name: 'hardwareMeasurement',
        parameter: []
    });

    const firmwareMeasurementFunction = () => ({
        name: 'firmwareMeasurement',
        parameter: []
    });

    beforeEach(() => {

        jest.clearAllMocks();

        connector = {
            select: jest.fn(),
            insert: jest.fn().mockResolvedValue(true),
            update: jest.fn().mockResolvedValue(true),
            acquireLock: jest.fn(),
            releaseLock: jest.fn().mockResolvedValue(true),
            copyDatastore: jest.fn().mockResolvedValue(true)
        };

        DatastoreConnector.getInstance.mockResolvedValue(connector);

        connector.acquireLock.mockImplementation(async datastore => {
            if (datastore === runningDS) {
                return runningLock;
            }

            if (datastore === candidateDS) {
                return candidateLock;
            }

            return undefined;
        });

        connector.select.mockImplementation(async (datastore, objectType, filter) => {

            if (datastore === runningDS && objectType === dmObjType) {
                return [];
            }

            if (datastore === candidateDS && objectType === dmObjType) {
                return [];
            }

            if (datastore === candidateDS && objectType === dgObjType) {
                return [];
            }

            if (datastore === candidateDS && objectType === deviceObjType) {
                return [];
            }

            if (datastore === domainControllerDS && objectType === functionObjType) {

                const functionName = filter?.name?.eq;

                if (functionName === 'createDeviceModel') {
                    return [createDeviceModelFunction()];
                }

                if (functionName === 'hardwareMeasurement') {
                    return [hardwareMeasurementFunction()];
                }

                if (functionName === 'firmwareMeasurement') {
                    return [firmwareMeasurementFunction()];
                }
            }

            return [];
        });
    });

    // ============================================================
    // 1. INPUT VALIDATION
    // ============================================================

    describe('Input validation', () => {

        test('should reject an empty device-model-name with HTTP 400', async () => {

            await expect(
                createDeviceModel({
                    'device-model-name': ''
                })
            ).rejects.toMatchObject({
                status: 400,
                message: 'Required device-model-name field must not be empty'
            });

            expect(DatastoreConnector.getInstance).not.toHaveBeenCalled();
        });

        test('should reject whitespace-only device-model-name with HTTP 400', async () => {

            await expect(
                createDeviceModel({
                    'device-model-name': '   '
                })
            ).rejects.toMatchObject({
                status: 400
            });
        });

        test('should reject empty hardware-extraction-function with HTTP 400', async () => {

            await expect(
                createDeviceModel({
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
                createDeviceModel({
                    'device-model-name': deviceModelName,
                    'hardware-extraction-function': '   '
                })
            ).rejects.toMatchObject({
                status: 400
            });
        });

        test('should reject empty firmware-extraction-function with HTTP 400', async () => {

            await expect(
                createDeviceModel({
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
                createDeviceModel({
                    'device-model-name': deviceModelName,
                    'firmware-extraction-function': '   '
                })
            ).rejects.toMatchObject({
                status: 400
            });
        });

        test('should allow optional extraction functions to be omitted', async () => {

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).resolves.toBeUndefined();

            expect(connector.update).not.toHaveBeenCalled();
        });
    });

    // ============================================================
    // 2. SUCCESSFUL DEVICE MODEL CREATION
    // ============================================================

    describe('Successful DeviceModel creation', () => {

        test('should create DeviceModel and DefaultDeviceGroup successfully', async () => {

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).resolves.toBeUndefined();

            expect(connector.insert).toHaveBeenCalledWith(
                candidateDS,
                dmObjType,
                deviceModelName,
                {
                    name: deviceModelName,
                    'default-device-group': deviceModelName
                },
                candidateLock
            );

            expect(connector.insert).toHaveBeenCalledWith(
                candidateDS,
                dgObjType,
                deviceModelName,
                {
                    label: deviceModelName,
                    'device-model': deviceModelName,
                    device: []
                },
                candidateLock
            );

            expect(connector.insert).toHaveBeenCalledTimes(2);
        });

        test('should add existing Devices to DefaultDeviceGroup', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (datastore === candidateDS && objectType === deviceObjType) {
                    return [
                        { name: 'Device001', 'device-model': deviceModelName },
                        { name: 'Device002', 'device-model': deviceModelName }
                    ];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await createDeviceModel({
                'device-model-name': deviceModelName
            });

            expect(connector.insert).toHaveBeenCalledWith(
                candidateDS,
                dgObjType,
                deviceModelName,
                {
                    label: deviceModelName,
                    'device-model': deviceModelName,
                    device: ['Device001', 'Device002']
                },
                candidateLock
            );
        });

        test('should copy RunningDS to CandidateDS and back', async () => {

            await createDeviceModel({
                'device-model-name': deviceModelName
            });

            expect(connector.copyDatastore).toHaveBeenNthCalledWith(
                1,
                runningDS,
                candidateDS,
                runningLock,
                candidateLock
            );

            expect(connector.copyDatastore).toHaveBeenNthCalledWith(
                2,
                candidateDS,
                runningDS,
                candidateLock,
                runningLock
            );
        });

        test('should acquire and release both datastore locks', async () => {

            await createDeviceModel({
                'device-model-name': deviceModelName
            });

            expect(connector.acquireLock).toHaveBeenNthCalledWith(
                1,
                runningDS
            );

            expect(connector.acquireLock).toHaveBeenNthCalledWith(
                2,
                candidateDS
            );

            expect(connector.releaseLock).toHaveBeenNthCalledWith(
                1,
                candidateLock
            );

            expect(connector.releaseLock).toHaveBeenNthCalledWith(
                2,
                runningLock
            );
        });
    });

    // ============================================================
    // 3. DUPLICATE VALIDATION
    // ============================================================

    describe('Duplicate validation', () => {

        test('should return HTTP 409 when DeviceModel exists in RunningDS', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (datastore === runningDS && objectType === dmObjType) {
                    return [{ name: deviceModelName }];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 409,
                message: 'DeviceModel already exists'
            });

            expect(connector.insert).not.toHaveBeenCalled();
        });

        test('should return HTTP 409 when DeviceModel exists in CandidateDS', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (datastore === candidateDS && objectType === dmObjType) {
                    return [{ name: deviceModelName }];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 409,
                message: 'DeviceModel already exists'
            });

            expect(connector.insert).not.toHaveBeenCalled();
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should return HTTP 409 when DefaultDeviceGroup already exists', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (datastore === candidateDS && objectType === dgObjType) {
                    return [{ label: deviceModelName }];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 409,
                message: 'DefaultDeviceGroup already exists'
            });

            expect(connector.insert).not.toHaveBeenCalled();
        });
    });

    // ============================================================
    // 4. DATASTORE FAILURE SCENARIOS
    // ============================================================

    describe('Datastore failures', () => {

        test('should fail when RunningDS to CandidateDS copy fails', async () => {

            connector.copyDatastore.mockResolvedValueOnce(false);

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 500,
                message: 'Failed to copy RunningDS to CandidateDS'
            });

            expect(connector.insert).not.toHaveBeenCalled();
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should fail when DeviceModel insertion fails', async () => {

            connector.insert.mockResolvedValueOnce(false);

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 500,
                message: 'DeviceModel Insert failed'
            });

            expect(connector.insert).toHaveBeenCalledTimes(1);
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should fail when DefaultDeviceGroup insertion fails', async () => {

            connector.insert
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 500,
                message: 'DefaultDeviceGroup Insert failed'
            });

            expect(connector.insert).toHaveBeenCalledTimes(2);
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should fail when CandidateDS to RunningDS copy fails', async () => {

            connector.copyDatastore
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toMatchObject({
                status: 500,
                message: 'Failed to copy CandidateDS to RunningDS'
            });

            expect(connector.insert).toHaveBeenCalledTimes(2);
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should propagate RunningDS lock acquisition failure', async () => {

            connector.acquireLock.mockRejectedValueOnce(
                new Error('RunningDS lock failed')
            );

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toThrow('RunningDS lock failed');

            expect(connector.insert).not.toHaveBeenCalled();
        });

        test('should release RunningDS lock when CandidateDS lock acquisition fails', async () => {

            connector.acquireLock
                .mockResolvedValueOnce(runningLock)
                .mockRejectedValueOnce(new Error('CandidateDS lock failed'));

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toThrow('CandidateDS lock failed');

            expect(connector.releaseLock).toHaveBeenCalledWith(runningLock);
            expect(connector.releaseLock).toHaveBeenCalledTimes(1);
        });

        test('should propagate connector select failure', async () => {

            connector.select.mockRejectedValueOnce(
                new Error('Datastore select failed')
            );

            await expect(
                createDeviceModel({
                    'device-model-name': deviceModelName
                })
            ).rejects.toThrow('Datastore select failed');

            expect(connector.insert).not.toHaveBeenCalled();
        });
  
    });

    // ============================================================
    // 5. HARDWARE EXTRACTION FUNCTION
    // ============================================================

    describe('Hardware extraction function', () => {

        const hardwareBody = {
            'device-model-name': deviceModelName,
            'hardware-extraction-function': 'extractHardware'
        };

        test('should add new hardware extraction parameter', async () => {

            await createDeviceModel(hardwareBody);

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
                        }
                    ]
                }
            );
        });

        test('should update existing hardware extraction parameter', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (
                    datastore === domainControllerDS &&
                    filter?.name?.eq === 'hardwareMeasurement'
                ) {
                    return [{
                        name: 'hardwareMeasurement',
                        parameter: [{
                            name: deviceModelName,
                            description: 'hardwareExtractionFunction',
                            value: 'oldHardwareFunction'
                        }]
                    }];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await createDeviceModel(hardwareBody);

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

        test('should return HTTP 404 when createDeviceModel function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (
                    datastore === domainControllerDS &&
                    filter?.name?.eq === 'createDeviceModel'
                ) {
                    return [];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await expect(
                createDeviceModel(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'createDeviceModel function not found'
            });
        });

        test('should return HTTP 404 when updateHwFunction parameter is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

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
            });

            await expect(
                createDeviceModel(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'updateHwFunction parameter not found'
            });
        });

        test('should return HTTP 404 when hardware measurement function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (
                    datastore === domainControllerDS &&
                    filter?.name?.eq === 'hardwareMeasurement'
                ) {
                    return [];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await expect(
                createDeviceModel(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'Hardware measurement function not found'
            });
        });

        test('should fail when hardware parameter is not an array', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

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
            });

            await expect(
                createDeviceModel(hardwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'hwMeasurementFunction parameter not array type'
            });
        });

        test('should return HTTP 500 when hardware function update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(
                createDeviceModel(hardwareBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'hardwareExtractionFunction update failed'
            });
        });
    });

    // ============================================================
    // 6. FIRMWARE EXTRACTION FUNCTION
    // ============================================================

    describe('Firmware extraction function', () => {

        const firmwareBody = {
            'device-model-name': deviceModelName,
            'firmware-extraction-function': 'extractFirmware'
        };

        test('should add new firmware extraction parameter', async () => {

            await createDeviceModel(firmwareBody);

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
                        }
                    ]
                }
            );
        });

        test('should update existing firmware extraction parameter', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (
                    datastore === domainControllerDS &&
                    filter?.name?.eq === 'firmwareMeasurement'
                ) {
                    return [{
                        name: 'firmwareMeasurement',
                        parameter: [{
                            name: deviceModelName,
                            description: 'firmwareExtractionFunction',
                            value: 'oldFirmwareFunction'
                        }]
                    }];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await createDeviceModel(firmwareBody);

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

        test('should return HTTP 404 when updateFwFunction parameter is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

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
            });

            await expect(
                createDeviceModel(firmwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'updateFwFunction parameter not found'
            });
        });

        test('should return HTTP 404 when firmware measurement function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

                if (
                    datastore === domainControllerDS &&
                    filter?.name?.eq === 'firmwareMeasurement'
                ) {
                    return [];
                }

                return originalSelect(datastore, objectType, filter);
            });

            await expect(
                createDeviceModel(firmwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'Firmware measurement function not found'
            });
        });

        test('should fail when firmware parameter is not an array', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(async (datastore, objectType, filter) => {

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
            });

            await expect(
                createDeviceModel(firmwareBody)
            ).rejects.toMatchObject({
                status: 404,
                message: 'fwMeasurementFunction parameter not array type'
            });
        });

        test('should return HTTP 500 when firmware function update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(
                createDeviceModel(firmwareBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'firmwareExtractionFunction update failed'
            });
        });
    });

    // ============================================================
    // 7. BOTH EXTRACTION FUNCTIONS
    // ============================================================

    describe('Hardware and firmware extraction together', () => {

        test('should update both hardware and firmware functions', async () => {

            await expect(
                createDeviceModel(validBody)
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

        test('should not update firmware function if hardware update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(
                createDeviceModel(validBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'hardwareExtractionFunction update failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should propagate firmware failure after successful hardware update', async () => {

            connector.update
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(
                createDeviceModel(validBody)
            ).rejects.toMatchObject({
                status: 500,
                message: 'firmwareExtractionFunction update failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(2);
        });
    });
});