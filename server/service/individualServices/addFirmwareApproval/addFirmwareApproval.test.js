'use strict';

// test file beside addFirmwareApproval.js.
const mockConnector = {
    select: jest.fn(),
    acquireLock: jest.fn(),
    copyDatastore: jest.fn(),
    update: jest.fn(),
    releaseLock: jest.fn()
};

const mockLogger = {
    error: jest.fn(),
    info: jest.fn()
};

jest.mock('@openbackhaul/datastore-connector', () => ({
    DatastoreConnector: { getInstance: jest.fn() },
    DatastoreName: { Running: 'Running', Candidate: 'Candidate' },
    StorageObjectType: { DeviceModel: 'DeviceModel', FirmwareResource: 'FirmwareResource' }
}));

jest.mock('@openbackhaul/logging-service', () => ({
    getLogger: jest.fn(() => mockLogger)
}));

const {
    DatastoreConnector,
    DatastoreName,
    StorageObjectType
} = require('@openbackhaul/datastore-connector');
const { addFirmwareApproval } = require('./addFirmwareApproval');

const body = {
    'device-model-name': 'ALC_42%',
    'firmware-resource-name': 'HuaweiFirmware',
    'firmware-resource-version': '1.2.3'
};
const fwrKey = 'HuaweiFirmware,1.2.3';
const running = DatastoreName.Running;
const candidate = DatastoreName.Candidate;
const dmType = StorageObjectType.DeviceModel;
const fwType = StorageObjectType.FirmwareResource;
const rLock = { id: 'running-lock' };
const cLock = { id: 'candidate-lock' };

const deviceModel = (approval = []) => ({ name: 'ALC_42%', approval });

function mockSelect({
    runningModels = [deviceModel()],
    firmwareResources = [{ name: 'HuaweiFirmware', version: '1.2.3' }],
    candidateModels = [deviceModel()]
} = {}) {
    mockConnector.select.mockImplementation(async (ds, type) => {
        if (ds === running && type === dmType) return runningModels;
        if (ds === running && type === fwType) return firmwareResources;
        if (ds === candidate && type === dmType) return candidateModels;
        throw new Error(`Unexpected select: ${ds}, ${type}`);
    });
}

describe('addFirmwareApproval', () => {
    beforeEach(() => {
        jest.resetAllMocks();
        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);
        mockConnector.acquireLock.mockImplementation(async ds =>
            ds === running ? rLock : cLock
        );
        mockConnector.copyDatastore.mockResolvedValue(undefined);
        mockConnector.update.mockResolvedValue(true);
        mockConnector.releaseLock.mockResolvedValue(undefined);
        mockSelect();
    });

    test('adds firmware approval and copies Candidate back to Running', async () => {
        await expect(addFirmwareApproval(body)).resolves.toBeUndefined();

        expect(mockConnector.select).toHaveBeenCalledWith(
            running, dmType, { name: { eq: body['device-model-name'] } }
        );
        expect(mockConnector.select).toHaveBeenCalledWith(
            running, fwType, {
                and: [
                    { name: { eq: body['firmware-resource-name'] } },
                    { version: { eq: body['firmware-resource-version'] } }
                ]
            }
        );
        expect(mockConnector.acquireLock).toHaveBeenNthCalledWith(1, running);
        expect(mockConnector.acquireLock).toHaveBeenNthCalledWith(2, candidate);
        expect(mockConnector.copyDatastore).toHaveBeenNthCalledWith(
            1, running, candidate, rLock, cLock
        );
        expect(mockConnector.update).toHaveBeenCalledWith(
            candidate, dmType, 'ALC_42%',
            { name: 'ALC_42%', approval: [fwrKey] }, cLock
        );
        expect(mockConnector.copyDatastore).toHaveBeenNthCalledWith(
            2, candidate, running, cLock, rLock
        );
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(1, cLock);
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(2, rLock);
    });

    test('returns 404 if DeviceModel is absent in Running', async () => {
        mockSelect({ runningModels: [] });
        await expect(addFirmwareApproval(body)).rejects.toMatchObject({ status: 404 });
        expect(mockConnector.acquireLock).not.toHaveBeenCalled();
        expect(mockConnector.update).not.toHaveBeenCalled();
    });

    test('returns 404 if FirmwareResource is absent in Running', async () => {
        mockSelect({ firmwareResources: [] });
        await expect(addFirmwareApproval(body)).rejects.toMatchObject({ status: 404 });
        expect(mockConnector.acquireLock).not.toHaveBeenCalled();
    });

    test('does nothing when approval already exists in Running', async () => {
        mockSelect({ runningModels: [deviceModel([fwrKey])] });
        await expect(addFirmwareApproval(body)).resolves.toBeUndefined();
        expect(mockConnector.acquireLock).not.toHaveBeenCalled();
        expect(mockConnector.copyDatastore).not.toHaveBeenCalled();
        expect(mockConnector.update).not.toHaveBeenCalled();
    });

    test('returns 404 and releases locks if DeviceModel is absent in Candidate', async () => {
        mockSelect({ candidateModels: [] });
        await expect(addFirmwareApproval(body)).rejects.toMatchObject({ status: 404 });
        expect(mockConnector.update).not.toHaveBeenCalled();
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(1, cLock);
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(2, rLock);
    });

    test('preserves existing approvals when appending a new one', async () => {
        mockSelect({ candidateModels: [deviceModel(['NokiaFirmware,1.0.0'])] });
        await addFirmwareApproval(body);
        expect(mockConnector.update.mock.calls[0][3].approval).toEqual([
            'NokiaFirmware,1.0.0', fwrKey
        ]);
    });

    test('skips update if approval already exists in Candidate', async () => {
        mockSelect({ candidateModels: [deviceModel([fwrKey])] });
        await expect(addFirmwareApproval(body)).resolves.toBeUndefined();
        expect(mockConnector.update).not.toHaveBeenCalled();
        // Current implementation still copies Candidate back to Running.
        expect(mockConnector.copyDatastore).toHaveBeenCalledTimes(2);
        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(2);
    });

    test('returns 500 and releases locks when update returns false', async () => {
        mockConnector.update.mockResolvedValue(false);
        await expect(addFirmwareApproval(body)).rejects.toMatchObject({ status: 500 });
        expect(mockConnector.copyDatastore).toHaveBeenCalledTimes(1);
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(1, cLock);
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(2, rLock);
    });

    test('releases Running lock if acquiring Candidate lock fails', async () => {
        mockConnector.acquireLock.mockImplementation(async ds => {
            if (ds === candidate) throw new Error('Candidate lock failed');
            return rLock;
        });
        await expect(addFirmwareApproval(body)).rejects.toThrow('Candidate lock failed');
        expect(mockConnector.releaseLock).toHaveBeenCalledTimes(1);
        expect(mockConnector.releaseLock).toHaveBeenCalledWith(rLock);
    });

    test('releases both locks when copying Running to Candidate fails', async () => {
        mockConnector.copyDatastore.mockRejectedValueOnce(new Error('Copy failed'));
        await expect(addFirmwareApproval(body)).rejects.toThrow('Copy failed');
        expect(mockConnector.update).not.toHaveBeenCalled();
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(1, cLock);
        expect(mockConnector.releaseLock).toHaveBeenNthCalledWith(2, rLock);
    });
});
