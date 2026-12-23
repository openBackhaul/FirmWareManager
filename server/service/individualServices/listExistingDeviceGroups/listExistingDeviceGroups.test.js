'use strict';

const { listExistingDeviceGroups } = require('./listExistingDeviceGroups');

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
        DeviceGroup: 'device-group'
    }
}));

describe('listExistingDeviceGroups', () => {
    let mockConnector;

    beforeEach(() => {
        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
    });

    test('returns empty list when no device groups exist', async () => {
        mockConnector.select.mockResolvedValue([]);

        const result = await listExistingDeviceGroups();

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.DeviceGroup,
            {}
        );

        expect(result).toEqual([]);
    });

    test('rejects when getInstance throws error', async () => {
        DatastoreConnector.getInstance.mockRejectedValue(
            new Error('Failed to get connector')
        );

        await expect(
            listExistingDeviceGroups()
        ).rejects.toThrow('Failed to get connector');
    });

    test('rejects when select throws error', async () => {
        mockConnector.select.mockRejectedValue(
            new Error('Database error')
        );

        await expect(
            listExistingDeviceGroups()
        ).rejects.toThrow('Database error');

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.Running,
            StorageObjectType.DeviceGroup,
            {}
        );
    });

    test('maps device group label and device model name correctly', async () => {
        const deviceGroupList = [
            {
                label: 'TEST_%',
                'device-model': 'TEST_%'
            }
        ];

        mockConnector.select.mockResolvedValue(deviceGroupList);

        const result = await listExistingDeviceGroups();

        expect(result).toEqual([
            {
                'device-group-label': 'TEST_%',
                'device-model-name': 'TEST_%'
            }
        ]);
    });
});
