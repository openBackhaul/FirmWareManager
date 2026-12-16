'use strict';

// Place this file beside withdrawFirmwareApproval.js.
// Run: npx jest withdrawFirmwareApproval.test.js --runInBand

jest.mock('@openbackhaul/datastore-connector', () => ({
    DatastoreConnector: { getInstance: jest.fn() },
    DatastoreName: { Running: 'Running', Candidate: 'Candidate' },
    StorageObjectType: {
        DeviceModel: 'DeviceModel',
        DeviceGroup: 'DeviceGroup',
        Device: 'Device'
    }
}));

jest.mock('@openbackhaul/logging-service', () => ({
    getLogger: jest.fn(() => ({
        error: jest.fn(),
        info: jest.fn(),
        warn: jest.fn()
    }))
}));

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const { withdrawFirmwareApproval } = require('./withdrawFirmwareApproval');

const R = DatastoreName.Running;
const C = DatastoreName.Candidate;
const DM = StorageObjectType.DeviceModel;
const DG = StorageObjectType.DeviceGroup;
const DEV = StorageObjectType.Device;
const KEY = 'HuaweiFirmware,1.2.3';
const body = {
    'device-model-name': 'ALC_42%',
    'firmware-resource-name': 'HuaweiFirmware',
    'firmware-resource-version': '1.2.3'
};

const clone = value => JSON.parse(JSON.stringify(value));

let connector;
let runningModel;
let candidateModel;
let groups;
let devices;

function configureSelect() {
    connector.select.mockImplementation(async (datastore, objectType, where) => {
        if (objectType === DM) {
            const model = datastore === R ? runningModel : candidateModel;
            return model && model.name === where?.name?.eq ? [clone(model)] : [];
        }
        if (datastore === C && objectType === DG) return clone(groups);
        if (datastore === C && objectType === DEV) {
            const device = devices.find(d => d['mount-name'] === where?.['mount-name']?.eq);
            return device ? [clone(device)] : [];
        }
        throw new Error(`Unexpected select: ${datastore}, ${objectType}`);
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    runningModel = { name: 'ALC_42%', approval: [KEY, 'OtherFirmware,2.0'] };
    candidateModel = clone(runningModel);
    groups = [{
        label: 'Group1',
        'target-firmware-list': [{ resource: KEY }, { resource: 'OtherFirmware,2.0' }],
        device: ['Device1', 'Device2']
    }];
    devices = [
        {
            'mount-name': 'Device1',
            'firmware-list': [
                { name: 'HuaweiFirmware', version: '1.2.3' },
                { name: 'OtherFirmware', version: '2.0' }
            ]
        },
        { 'mount-name': 'Device2', 'firmware-list': [{ name: 'OtherFirmware', version: '2.0' }] }
    ];
    connector = {
        select: jest.fn(),
        update: jest.fn().mockResolvedValue(true),
        acquireLock: jest.fn(ds => Promise.resolve(`${ds}-lock`)),
        copyDatastore: jest.fn().mockResolvedValue(undefined),
        releaseLock: jest.fn().mockResolvedValue(undefined)
    };
    configureSelect();
    DatastoreConnector.getInstance.mockResolvedValue(connector);
});

describe('withdrawFirmwareApproval', () => {
    test('removes matching approval, group target and device firmware, then publishes', async () => {
        await expect(withdrawFirmwareApproval(body)).resolves.toBeUndefined();

        expect(connector.update).toHaveBeenCalledWith(
            C, DM, 'ALC_42%',
            { name: 'ALC_42%', approval: ['OtherFirmware,2.0'] },
            'Candidate-lock'
        );
        expect(connector.update).toHaveBeenCalledWith(
            C, DG, 'Group1',
            expect.objectContaining({
                'target-firmware-list': [{ resource: 'OtherFirmware,2.0' }]
            }),
            'Candidate-lock'
        );
        expect(connector.update).toHaveBeenCalledWith(
            C, DEV, 'Device1',
            expect.objectContaining({
                'firmware-list': [{ name: 'OtherFirmware', version: '2.0' }]
            }),
            'Candidate-lock'
        );
        expect(connector.update).toHaveBeenCalledTimes(3);
        expect(connector.copyDatastore).toHaveBeenNthCalledWith(
            1, R, C, 'Running-lock', 'Candidate-lock'
        );
        expect(connector.copyDatastore).toHaveBeenNthCalledWith(
            2, C, R, 'Candidate-lock', 'Running-lock'
        );
        expect(connector.releaseLock).toHaveBeenCalledWith('Candidate-lock');
        expect(connector.releaseLock).toHaveBeenCalledWith('Running-lock');
    });

    test('returns 404 if Running DeviceModel does not exist', async () => {
        runningModel = null;
        await expect(withdrawFirmwareApproval(body)).rejects.toMatchObject({ status: 404 });
        expect(connector.acquireLock).not.toHaveBeenCalled();
        expect(connector.update).not.toHaveBeenCalled();
    });

    test.each([undefined, [], ['OtherFirmware,2.0']])(
        'returns 404 if Running approval is missing or does not match: %p',
        async approval => {
            runningModel.approval = approval;
            await expect(withdrawFirmwareApproval(body)).rejects.toMatchObject({ status: 404 });
            expect(connector.acquireLock).not.toHaveBeenCalled();
        }
    );

    test('returns 404 if Candidate DeviceModel does not exist and releases locks', async () => {
        candidateModel = null;
        await expect(withdrawFirmwareApproval(body)).rejects.toMatchObject({ status: 404 });
        expect(connector.copyDatastore).toHaveBeenCalledTimes(1);
        expect(connector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('skips Candidate DeviceModel update when approval is absent (current implementation)', async () => {
        candidateModel.approval = [];
        groups = [];
        await expect(withdrawFirmwareApproval(body)).resolves.toBeUndefined();
        expect(connector.update).not.toHaveBeenCalled();
        expect(connector.copyDatastore).toHaveBeenCalledTimes(2);
    });

    test('does not update a group without matching target, but still checks its devices', async () => {
        groups[0]['target-firmware-list'] = [{ resource: 'OtherFirmware,2.0' }];
        await withdrawFirmwareApproval(body);
        expect(connector.update).not.toHaveBeenCalledWith(
            C, DG, 'Group1', expect.anything(), expect.anything()
        );
        expect(connector.update).toHaveBeenCalledWith(
            C, DEV, 'Device1', expect.anything(), 'Candidate-lock'
        );
    });

    test('skips missing devices, empty device references and nonmatching firmware', async () => {
        groups[0].device = ['', 'MissingDevice', 'Device2'];
        await expect(withdrawFirmwareApproval(body)).resolves.toBeUndefined();
        expect(connector.update).toHaveBeenCalledTimes(2); // Model + Group
        expect(connector.select).toHaveBeenCalledWith(
            C, DEV, { 'mount-name': { eq: 'MissingDevice' } }
        );
    });

    test('handles empty groups without device or target firmware arrays', async () => {
        groups = [{ label: 'EmptyGroup' }];
        await expect(withdrawFirmwareApproval(body)).resolves.toBeUndefined();
        expect(connector.update).toHaveBeenCalledTimes(1); // Model only
    });

    test.each([
        ['DeviceModel', DM],
        ['DeviceGroup', DG],
        ['Device', DEV]
    ])('rejects 500 if %s update returns false, without publishing', async (_, failedType) => {
        connector.update.mockImplementation(async (ds, type) => type !== failedType);
        await expect(withdrawFirmwareApproval(body)).rejects.toMatchObject({ status: 500 });
        expect(connector.copyDatastore).toHaveBeenCalledTimes(1);
        expect(connector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('propagates a select error and releases acquired locks', async () => {
        connector.select.mockImplementation(async (ds, type) => {
            if (ds === C && type === DG) throw new Error('Database unavailable');
            if (type === DM) return [clone(ds === R ? runningModel : candidateModel)];
            return [];
        });
        await expect(withdrawFirmwareApproval(body)).rejects.toThrow('Database unavailable');
        expect(connector.copyDatastore).toHaveBeenCalledTimes(1);
        expect(connector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('releases Running lock if acquiring Candidate lock fails', async () => {
        connector.acquireLock.mockImplementation(ds =>
            ds === C ? Promise.reject(new Error('Candidate lock failed')) : Promise.resolve('Running-lock')
        );
        await expect(withdrawFirmwareApproval(body)).rejects.toThrow('Candidate lock failed');
        expect(connector.releaseLock).toHaveBeenCalledTimes(1);
        expect(connector.releaseLock).toHaveBeenCalledWith('Running-lock');
        expect(connector.copyDatastore).not.toHaveBeenCalled();
    });

    test('does not mutate objects returned by select', async () => {
        const originalModel = clone(candidateModel);
        const originalGroups = clone(groups);
        const originalDevices = clone(devices);
        await withdrawFirmwareApproval(body);
        expect(candidateModel).toEqual(originalModel);
        expect(groups).toEqual(originalGroups);
        expect(devices).toEqual(originalDevices);
    });
});
