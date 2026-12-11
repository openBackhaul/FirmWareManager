'use strict';

const { listExistingFirmwareResources } = require('./listExistingFirmwareResources');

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
        FirmwareResource: 'firmware-resource'
    }
}));

describe('listExistingFirmwareResources', () => {
    let mockConnector;

    beforeEach(() => {
        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    test('should return list of firmware resources', async () => {
        const firmwareResources = [
            {
                'firmware-resource-name': 'FW1',
                'firmware-resource-version': '1.0.0'
            },
            {
                'firmware-resource-name': 'FW2',
                'firmware-resource-version': '2.0.0'
            }
        ];

        mockConnector.select.mockResolvedValue(firmwareResources);

        const result = await listExistingFirmwareResources();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.FirmwareResource,
            {}
        );

        expect(result).toEqual(firmwareResources);
    });

    test('should return empty list when no firmware resources exist', async () => {
        mockConnector.select.mockResolvedValue([]);

        const result = await listExistingFirmwareResources();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.FirmwareResource,
            {}
        );

        expect(result).toEqual([]);
    });

    test('should reject when getInstance throws error', async () => {
        DatastoreConnector.getInstance.mockRejectedValue(
            new Error('Failed to get connector')
        );

        await expect(
            listExistingFirmwareResources()
        ).rejects.toThrow('Failed to get connector');
    });

    test('should reject when select throws error', async () => {
        mockConnector.select.mockRejectedValue(
            new Error('Database error')
        );

        await expect(
            listExistingFirmwareResources()
        ).rejects.toThrow('Database error');

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.FirmwareResource,
            {}
        );
    });
});