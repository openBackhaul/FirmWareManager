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

const { deleteDeviceModel } = require('./deleteDeviceModel');

describe('deleteDeviceModel', () => {

    const deviceModelName = 'ALC_42%';

    const validBody = {
        'device-model-name': deviceModelName
    };

    const runningDS = DatastoreName.Running;
    const candidateDS = DatastoreName.Candidate;
    const domainControllerDS = DatastoreName.DomainController;

    const dmObjType = StorageObjectType.DeviceModel;
    const dgObjType = StorageObjectType.DeviceGroup;
    const deviceObjType = StorageObjectType.Device;
    const functionObjType = DomainControllerObjectType.Function;

    const runningLock = 'running-lock';
    const candidateLock = 'candidate-lock';

    let connector;

    const callService = (body = validBody) => {
        return deleteDeviceModel(
            body,
            'test-user',
            'test-originator',
            'test-correlator',
            'test-trace',
            'test-journey'
        );
    };

    const createDeleteDeviceModelFunction = () => ({
        name: 'deleteDeviceModel',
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
                value: 'extractHardware'
            },
            {
                name: 'OTHER_MODEL',
                description: 'hardwareExtractionFunction',
                value: 'otherHardware'
            }
        ]
    });

    const createFirmwareMeasurementFunction = () => ({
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
                value: 'otherFirmware'
            }
        ]
    });

    beforeEach(() => {

        jest.clearAllMocks();

        connector = {
            select: jest.fn(),
            delete: jest.fn().mockResolvedValue(true),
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

                // RunningDS Devices
                if (
                    datastore === runningDS &&
                    objectType === deviceObjType
                ) {
                    return [];
                }

                // CandidateDS DeviceGroups
                if (
                    datastore === candidateDS &&
                    objectType === dgObjType
                ) {
                    return [{
                        label: deviceModelName,
                        'device-model': deviceModelName,
                        device: []
                    }];
                }

                // DomainController functions
                if (
                    datastore === domainControllerDS &&
                    objectType === functionObjType
                ) {
                    const functionName = filter?.name?.eq;

                    if (functionName === 'deleteDeviceModel') {
                        return [createDeleteDeviceModelFunction()];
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

    // ============================================================
    // 1. INPUT VALIDATION
    // ============================================================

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

        test('should propagate invalid device-model-name type error', async () => {

            await expect(
                callService({
                    'device-model-name': 123
                })
            ).rejects.toThrow(TypeError);
        });

        test('should reject missing device-model-name with TypeError', async () => {

            await expect(
                callService({})
            ).rejects.toThrow(TypeError);
        });
    });

    // ============================================================
    // 2. SUCCESSFUL DEVICE MODEL DELETION
    // ============================================================

    describe('Successful DeviceModel deletion', () => {

        test('should delete DeviceModel and associated DeviceGroups', async () => {

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.delete).toHaveBeenCalledWith(
                candidateDS,
                dgObjType,
                deviceModelName,
                candidateLock
            );

            expect(connector.delete).toHaveBeenCalledWith(
                candidateDS,
                dmObjType,
                deviceModelName,
                candidateLock
            );

            expect(connector.delete).toHaveBeenCalledTimes(2);
        });

        test('should delete DeviceModel when no associated DeviceGroups exist', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === candidateDS &&
                        objectType === dgObjType
                    ) {
                        return [];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.delete).toHaveBeenCalledWith(
                candidateDS,
                dmObjType,
                deviceModelName,
                candidateLock
            );

            expect(connector.delete).toHaveBeenCalledTimes(1);

            expect(connector.delete).not.toHaveBeenCalledWith(
                candidateDS,
                dgObjType,
                expect.anything(),
                candidateLock
            );

            expect(connector.releaseLock).toHaveBeenCalledWith(
                candidateLock
            );

            expect(connector.releaseLock).toHaveBeenCalledWith(
                runningLock
            );
        });

        test('should delete multiple associated DeviceGroups sequentially', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === candidateDS &&
                        objectType === dgObjType
                    ) {
                        return [
                            {
                                label: 'DG001',
                                'device-model': deviceModelName
                            },
                            {
                                label: 'DG002',
                                'device-model': deviceModelName
                            }
                        ];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.delete).toHaveBeenNthCalledWith(
                1,
                candidateDS,
                dgObjType,
                'DG001',
                candidateLock
            );

            expect(connector.delete).toHaveBeenNthCalledWith(
                2,
                candidateDS,
                dgObjType,
                'DG002',
                candidateLock
            );

            expect(connector.delete).toHaveBeenNthCalledWith(
                3,
                candidateDS,
                dmObjType,
                deviceModelName,
                candidateLock
            );
        });

        test('should copy RunningDS to CandidateDS and back', async () => {

            await callService();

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

            await callService();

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
    // 3. DEVICE MODEL VALIDATION
    // ============================================================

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

            expect(connector.delete).not.toHaveBeenCalled();
        });

        test('should return HTTP 463 when Device references DeviceModel', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === runningDS &&
                        objectType === deviceObjType
                    ) {
                        return [{
                            'mount-name': 'Device001',
                            'device-model': deviceModelName
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).rejects.toMatchObject({
                status: 463
            });

            expect(connector.delete).not.toHaveBeenCalled();
        });
    });

    // ============================================================
    // 4. DATASTORE FAILURE SCENARIOS
    // ============================================================

    describe('Datastore failures', () => {

        test('should fail when RunningDS to CandidateDS copy fails', async () => {

            connector.copyDatastore.mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'Failed to copy RunningDS to CandidateDS'
            });

            expect(connector.delete).not.toHaveBeenCalled();
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should fail when DeviceGroup deletion fails', async () => {

            connector.delete.mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'DeviceGroup delete failed'
            });

            expect(connector.delete).toHaveBeenCalledTimes(1);
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should fail when DeviceModel deletion fails', async () => {

            connector.delete
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'DeviceModel delete failed'
            });

            expect(connector.delete).toHaveBeenCalledTimes(2);
            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should fail when CandidateDS to RunningDS copy fails', async () => {

            connector.copyDatastore
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'Failed to copy CandidateDS to RunningDS'
            });

            expect(connector.releaseLock).toHaveBeenCalledTimes(2);
        });

        test('should propagate datastore select failure', async () => {

            connector.select.mockRejectedValueOnce(
                new Error('Datastore select failed')
            );

            await expect(callService()).rejects.toThrow(
                'Datastore select failed'
            );

            expect(connector.delete).not.toHaveBeenCalled();
        });
    });

    // ============================================================
    // 5. LOCK HANDLING
    // ============================================================

    describe('Lock handling', () => {

        test('should propagate RunningDS lock acquisition failure', async () => {

            connector.acquireLock.mockRejectedValueOnce(
                new Error('RunningDS lock failed')
            );

            await expect(callService()).rejects.toThrow(
                'RunningDS lock failed'
            );

            expect(connector.delete).not.toHaveBeenCalled();
            expect(connector.releaseLock).not.toHaveBeenCalled();
        });

        test('should release RunningDS lock when CandidateDS lock fails', async () => {

            connector.acquireLock
                .mockResolvedValueOnce(runningLock)
                .mockRejectedValueOnce(
                    new Error('CandidateDS lock failed')
                );

            await expect(callService()).rejects.toThrow(
                'CandidateDS lock failed'
            );

            expect(connector.releaseLock).toHaveBeenCalledWith(
                runningLock
            );

            expect(connector.releaseLock).toHaveBeenCalledTimes(1);
        });

        test('should continue when CandidateDS lock release fails', async () => {

            connector.releaseLock.mockImplementation(async lock => {

                if (lock === candidateLock) {
                    throw new Error('CandidateDS lock release failed');
                }

                return true;
            });

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.releaseLock).toHaveBeenCalledWith(
                candidateLock
            );

            expect(connector.releaseLock).toHaveBeenCalledWith(
                runningLock
            );

            expect(connector.releaseLock).toHaveBeenCalledTimes(2);

            expect(logger.error).toHaveBeenCalledWith(
                'Failed to release CandidateDS lock',
                expect.any(Error)
            );
        });

        test('should continue when RunningDS lock release fails', async () => {

            connector.releaseLock.mockImplementation(async lock => {

                if (lock === runningLock) {
                    throw new Error('RunningDS lock release failed');
                }

                return true;
            });

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.releaseLock).toHaveBeenCalledWith(
                candidateLock
            );

            expect(connector.releaseLock).toHaveBeenCalledWith(
                runningLock
            );

            expect(logger.error).toHaveBeenCalledWith(
                'Failed to release RunningDS lock',
                expect.any(Error)
            );
        });
    });

    // ============================================================
    // 6. HARDWARE EXTRACTION FUNCTION
    // ============================================================

    describe('Hardware extraction function', () => {

        test('should remove matching hardware extraction parameter', async () => {

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.update).toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'hardwareMeasurement',
                {
                    name: 'hardwareMeasurement',
                    parameter: [
                        {
                            name: 'OTHER_MODEL',
                            description: 'hardwareExtractionFunction',
                            value: 'otherHardware'
                        }
                    ]
                }
            );
        });

        test('should not modify original hardware function object', async () => {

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

            await callService();

            expect(originalFunction.parameter).toHaveLength(2);
        });

        test('should return HTTP 404 when deleteDeviceModel function is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'deleteDeviceModel'
                    ) {
                        return [];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).rejects.toMatchObject({
                status: 404,
                message: 'deleteDeviceModel function not found'
            });
        });

        test('should return HTTP 404 when updateHwFunction is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'deleteDeviceModel'
                    ) {
                        return [{
                            name: 'deleteDeviceModel',
                            parameter: []
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).rejects.toMatchObject({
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

            await expect(callService()).rejects.toMatchObject({
                status: 404,
                message: 'Hardware measurement function not found'
            });
        });

        test('should succeed when hardware parameter is not an array', async () => {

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

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.update).not.toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'hardwareMeasurement',
                expect.anything()
            );
        });

        test('should skip hardware update when matching parameter does not exist', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'hardwareMeasurement'
                    ) {
                        return [{
                            name: 'hardwareMeasurement',
                            parameter: [{
                                name: 'OTHER_MODEL',
                                value: 'otherHardware'
                            }]
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.update).not.toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'hardwareMeasurement',
                expect.anything()
            );
        });

        test('should fail when hardware extraction update fails', async () => {

            connector.update.mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'hardwareExtractionFunction delete failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(1);
        });
    });

    // ============================================================
    // 7. FIRMWARE EXTRACTION FUNCTION
    // ============================================================

    describe('Firmware extraction function', () => {

        test('should remove matching firmware extraction parameter', async () => {

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.update).toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'firmwareMeasurement',
                {
                    name: 'firmwareMeasurement',
                    parameter: [
                        {
                            name: 'OTHER_MODEL',
                            description: 'firmwareExtractionFunction',
                            value: 'otherFirmware'
                        }
                    ]
                }
            );
        });

        test('should return HTTP 404 when updateFwFunction is missing', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'deleteDeviceModel'
                    ) {
                        return [{
                            name: 'deleteDeviceModel',
                            parameter: [{
                                name: 'updateHwFunction',
                                value: 'hardwareMeasurement'
                            }]
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).rejects.toMatchObject({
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

            await expect(callService()).rejects.toMatchObject({
                status: 404,
                message: 'Firmware measurement function not found'
            });
        });

        test('should succeed when firmware parameter is not an array', async () => {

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

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.update).not.toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'firmwareMeasurement',
                expect.anything()
            );
        });

        test('should skip firmware update when matching parameter does not exist', async () => {

            const originalSelect = connector.select.getMockImplementation();

            connector.select.mockImplementation(
                async (datastore, objectType, filter) => {

                    if (
                        datastore === domainControllerDS &&
                        filter?.name?.eq === 'firmwareMeasurement'
                    ) {
                        return [{
                            name: 'firmwareMeasurement',
                            parameter: [{
                                name: 'OTHER_MODEL',
                                value: 'otherFirmware'
                            }]
                        }];
                    }

                    return originalSelect(datastore, objectType, filter);
                }
            );

            await expect(callService()).resolves.toBeUndefined();

            expect(connector.update).not.toHaveBeenCalledWith(
                domainControllerDS,
                functionObjType,
                'firmwareMeasurement',
                expect.anything()
            );
        });

        test('should fail when firmware extraction update fails', async () => {

            connector.update
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'firmwareExtractionFunction delete failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(2);
        });
    });

    // ============================================================
    // 8. BOTH EXTRACTION FUNCTIONS
    // ============================================================

    describe('Hardware and firmware extraction together', () => {

        test('should update hardware and firmware extraction functions', async () => {

            await expect(callService()).resolves.toBeUndefined();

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

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'hardwareExtractionFunction delete failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(1);
        });

        test('should propagate firmware failure after hardware success', async () => {

            connector.update
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(false);

            await expect(callService()).rejects.toMatchObject({
                status: 500,
                message: 'firmwareExtractionFunction delete failed'
            });

            expect(connector.update).toHaveBeenCalledTimes(2);
        });

        test('should log successful DeviceModel deletion', async () => {

            await callService();

            expect(logger.info).toHaveBeenCalledWith(
                `DeviceModel deleted successfully with name: ${deviceModelName}`
            );
        });
    });
});