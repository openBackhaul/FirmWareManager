'use strict';

jest.mock('@openbackhaul/datastore-connector', () => ({
    DatastoreConnector: {
        getInstance: jest.fn()
    },
    DatastoreName: {
        DomainController: 'DomainController'
    },
    DomainControllerObjectType: {
        Function: 'Function'
    }
}));

const {
    DatastoreConnector,
    DatastoreName,
    DomainControllerObjectType
} = require('@openbackhaul/datastore-connector');

const {
    listFirmwareExtractionFunctions
} = require('./listFirmwareExtractionFunctions');

describe('listFirmwareExtractionFunctions', () => {

    let mockConnector;

    const user = 'testUser';
    const originator = 'testOriginator';
    const xCorrelator = 'testXCorrelator';
    const traceIndicator = 'testTraceIndicator';
    const customerJourney = 'testCustomerJourney';

    beforeEach(() => {

        jest.clearAllMocks();

        mockConnector = {
            select: jest.fn()
        };

        DatastoreConnector.getInstance.mockResolvedValue(mockConnector);

        global.logger = {
            error: jest.fn()
        };

        global.createHttpError = jest.fn((status, message) => {
            const error = new Error(message);
            error.status = status;
            return error;
        });
    });

    afterEach(() => {
        delete global.logger;
        delete global.createHttpError;
    });

    const executeService = () => {
        return listFirmwareExtractionFunctions(
            user,
            originator,
            xCorrelator,
            traceIndicator,
            customerJourney
        );
    };

    test('should return a single firmware extraction function', async () => {

        const functionList = [
            {
                name: 'function1',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW1'
                    }
                ]
            }
        ];

        mockConnector.select.mockResolvedValue(functionList);

        const result = await executeService();

        expect(result).toEqual(['extractFW1']);

        expect(mockConnector.select).toHaveBeenCalledWith(
            DatastoreName.DomainController,
            DomainControllerObjectType.Function,
            {}
        );
    });

    test('should return multiple firmware extraction functions', async () => {

        const functionList = [
            {
                name: 'function1',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW1'
                    },
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW2'
                    }
                ]
            },
            {
                name: 'function2',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW3'
                    }
                ]
            }
        ];

        mockConnector.select.mockResolvedValue(functionList);

        const result = await executeService();

        expect(result).toEqual([
            'extractFW1',
            'extractFW2',
            'extractFW3'
        ]);
    });

    test('should remove duplicate firmware extraction functions', async () => {

        const functionList = [
            {
                name: 'function1',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW1'
                    },
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW2'
                    }
                ]
            },
            {
                name: 'function2',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW1'
                    }
                ]
            }
        ];

        mockConnector.select.mockResolvedValue(functionList);

        const result = await executeService();

        expect(result).toEqual([
            'extractFW1',
            'extractFW2'
        ]);
    });

    test('should ignore parameters with different descriptions', async () => {

        const functionList = [
            {
                name: 'function1',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW1'
                    },
                    {
                        description: 'hardwareExtractionFunction',
                        value: 'extractHW1'
                    },
                    {
                        description: 'otherFunction',
                        value: 'otherValue'
                    }
                ]
            }
        ];

        mockConnector.select.mockResolvedValue(functionList);

        const result = await executeService();

        expect(result).toEqual(['extractFW1']);
    });

    test('should handle missing, null and empty parameter arrays', async () => {

        const functionList = [
            {
                name: 'function1'
            },
            {
                name: 'function2',
                parameter: null
            },
            {
                name: 'function3',
                parameter: []
            },
            {
                name: 'function4',
                parameter: [
                    {
                        description: 'firmwareExtractionFunction',
                        value: 'extractFW1'
                    }
                ]
            }
        ];

        mockConnector.select.mockResolvedValue(functionList);

        const result = await executeService();

        expect(result).toEqual(['extractFW1']);
    });

    test('should return an empty array when no matching parameters exist', async () => {

        const functionList = [
            {
                name: 'function1',
                parameter: [
                    {
                        description: 'hardwareExtractionFunction',
                        value: 'extractHW1'
                    }
                ]
            }
        ];

        mockConnector.select.mockResolvedValue(functionList);

        const result = await executeService();

        expect(result).toEqual([]);
    });

    test('should throw HTTP 400 when functionList is empty', async () => {

        mockConnector.select.mockResolvedValue([]);

        await expect(executeService()).rejects.toMatchObject({
            status: 400,
            message: 'No functions found in DomainController'
        });

        expect(global.logger.error).toHaveBeenCalledWith(
            'No functions found in DomainController'
        );

        expect(global.createHttpError).toHaveBeenCalledWith(
            400,
            'No functions found in DomainController'
        );
    });

    test('should reject when connector.select throws an error', async () => {

        const error = new Error('Datastore select failed');

        mockConnector.select.mockRejectedValue(error);

        await expect(executeService()).rejects.toThrow(
            'Datastore select failed'
        );
    });

    test('should reject when DatastoreConnector.getInstance fails', async () => {

        const error = new Error('Connector initialization failed');

        DatastoreConnector.getInstance.mockRejectedValue(error);

        await expect(executeService()).rejects.toThrow(
            'Connector initialization failed'
        );
    });

    test('should call connector.select exactly once', async () => {

        mockConnector.select.mockResolvedValue([
            {
                name: 'function1',
                parameter: []
            }
        ]);

        await executeService();

        expect(mockConnector.select).toHaveBeenCalledTimes(1);

        expect(DatastoreConnector.getInstance).toHaveBeenCalledTimes(1);
    });

});