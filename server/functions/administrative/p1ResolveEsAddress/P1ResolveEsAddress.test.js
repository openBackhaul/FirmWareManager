const ERRORS = require("./ErrorsEnum");
const moduleUnderTest = require("./P1ResolveEsAddress.js");

const ES_PAC = "elasticsearch-client-interface-1-0:elasticsearch-client-interface-pac";
const TCP_PAC = "tcp-client-interface-1-0:tcp-client-interface-pac";

/** configFile with the LTP chain es-client (uuid-1) -> http-client -> tcp-client */
function buildConfigFile() {
  return {
    "core-model-1-4:control-construct": {
      "logical-termination-point": [
        {
          uuid: "uuid-1",
          "server-ltp": ["http-uuid"],
          "layer-protocol": [{
            [ES_PAC]: {
              "elasticsearch-client-interface-configuration": {
                auth: { "api-key": "secret" },
                "index-alias": "mwdi"
              },
              "elasticsearch-client-interface-status": {
                "operational-state": "ENABLED",
                "life-cycle-state": "PLANNED"
              }
            }
          }]
        },
        { uuid: "http-uuid", "server-ltp": ["tcp-uuid"] },
        {
          uuid: "tcp-uuid",
          "layer-protocol": [{
            [TCP_PAC]: {
              "tcp-client-interface-configuration": {
                "remote-protocol": "tcp-client-interface-1-0:PROTOCOL_TYPE_HTTP",
                "remote-address": { "ip-address": { "ipv-4-address": "localhost" } },
                "remote-port": 9200
              }
            }
          }]
        }
      ]
    }
  };
}

function getLtp(configFile, uuid) {
  return configFile["core-model-1-4:control-construct"]["logical-termination-point"]
    .find((ltp) => ltp.uuid === uuid);
}

function getEsConfig(configFile) {
  return getLtp(configFile, "uuid-1")["layer-protocol"][0][ES_PAC]["elasticsearch-client-interface-configuration"];
}

function getTcpConfig(configFile) {
  return getLtp(configFile, "tcp-uuid")["layer-protocol"][0][TCP_PAC]["tcp-client-interface-configuration"];
}

const expectedEsAddress = {
  uuid: "uuid-1",
  url: "http://localhost:9200",
  "index-alias": "mwdi",
  "api-key": "secret",
  "operational-state": "ENABLED",
  "life-cycle-state": "PLANNED"
};

let validRequest;

describe("P1ResolveEsAddress", () => {

  beforeEach(() => {
    validRequest = {
      parameters: {
        parameter: [
          { "parameter-name": "mwdiEsClient", value: "uuid-1" }
        ]
      },
      configFile: buildConfigFile(),
      esName: "mwdiEsClient"
    };
  });

  // ─── Module Validation ────────────────────────────────────────────────────

  describe("Module Validation", () => {

    test("should export only the run function", () => {
      expect(typeof moduleUnderTest.run).toBe("function");
      expect(Object.keys(moduleUnderTest)).toEqual(["run"]);
    });

  });

  // ─── Input Validation ─────────────────────────────────────────────────────

  describe("Input Validation", () => {

    test("should throw UNKNOWN_ERROR_OCCURRED when request is null", async () => {
      await expect(
        moduleUnderTest.run(null)
      ).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test("should throw UNKNOWN_ERROR_OCCURRED when request is undefined", async () => {
      await expect(
        moduleUnderTest.run(undefined)
      ).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test("should throw UNKNOWN_ERROR_OCCURRED when parameters is missing", async () => {
      await expect(
        moduleUnderTest.run({ configFile: {}, esName: "mwdiEsClient" })
      ).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test("should throw UNKNOWN_ERROR_OCCURRED when configFile is missing", async () => {
      await expect(
        moduleUnderTest.run({ parameters: {}, esName: "mwdiEsClient" })
      ).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test("should throw UNKNOWN_ERROR_OCCURRED when esName is missing", async () => {
      await expect(
        moduleUnderTest.run({ parameters: {}, configFile: {} })
      ).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

  });

  // ─── Parameter Lookup ─────────────────────────────────────────────────────

  describe("Parameter Lookup", () => {

    test("should throw ES_NAME_NOT_FOUND_IN_PARAMETERS when parameter array is missing", async () => {
      await expect(
        moduleUnderTest.run({ parameters: {}, configFile: {}, esName: "mwdiEsClient" })
      ).rejects.toThrow(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
    });

    test("should throw ES_NAME_NOT_FOUND_IN_PARAMETERS when parameter array is empty", async () => {
      await expect(
        moduleUnderTest.run({
          parameters: { parameter: [] },
          configFile: {},
          esName: "mwdiEsClient"
        })
      ).rejects.toThrow(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
    });

    test("should throw ES_NAME_NOT_FOUND_IN_PARAMETERS when parameter name does not match", async () => {
      await expect(
        moduleUnderTest.run({
          parameters: {
            parameter: [{ "parameter-name": "wrongName", value: "uuid-1" }]
          },
          configFile: {},
          esName: "mwdiEsClient"
        })
      ).rejects.toThrow(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
    });

    test("should throw ES_NAME_NOT_FOUND_IN_PARAMETERS when parameter object is malformed", async () => {
      await expect(
        moduleUnderTest.run({
          parameters: {
            parameter: [{ invalid: true }]
          },
          configFile: {},
          esName: "mwdiEsClient"
        })
      ).rejects.toThrow(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
    });

    test("should throw ES_NAME_NOT_FOUND_IN_PARAMETERS when parameters.parameter is not an array", async () => {
      await expect(
        moduleUnderTest.run({
          parameters: { parameter: "invalid" },
          configFile: {},
          esName: "mwdiEsClient"
        })
      ).rejects.toThrow(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
    });

    test("should throw ES_NAME_NOT_FOUND_IN_PARAMETERS when parameters is a non-object string", async () => {
      await expect(
        moduleUnderTest.run({
          parameters: "invalid-string",
          configFile: {},
          esName: "mwdiEsClient"
        })
      ).rejects.toThrow(ERRORS.ES_NAME_NOT_FOUND_IN_PARAMETERS);
    });

  });

  // ─── Happy Path ───────────────────────────────────────────────────────────

  describe("Happy Path", () => {

    test("should resolve ES address successfully and return esAddress", async () => {
      const result = await moduleUnderTest.run(validRequest);

      expect(result).toEqual({ esAddress: expectedEsAddress });
    });

    test("should find the correct parameter when multiple entries exist", async () => {
      const request = {
        ...validRequest,
        parameters: {
          parameter: [
            { "parameter-name": "otherClient", value: "other-uuid" },
            { "parameter-name": "mwdiEsClient", value: "uuid-1" }
          ]
        }
      };

      const result = await moduleUnderTest.run(request);

      expect(result.esAddress.uuid).toBe("uuid-1");
    });

    test("should return esAddress containing all spec-required fields", async () => {
      const result = await moduleUnderTest.run(validRequest);

      expect(result.esAddress).toHaveProperty("url");
      expect(result.esAddress).toHaveProperty("api-key");
      expect(result.esAddress).toHaveProperty("index-alias");
      expect(result.esAddress).toHaveProperty("operational-state");
      expect(result.esAddress).toHaveProperty("life-cycle-state");
    });

    test("should accept a configFile without the control-construct wrapper", async () => {
      const request = {
        ...validRequest,
        configFile: validRequest.configFile["core-model-1-4:control-construct"]
      };

      const result = await moduleUnderTest.run(request);

      expect(result).toEqual({ esAddress: expectedEsAddress });
    });

    test("should use the domain name when no IPv4 address is configured", async () => {
      getTcpConfig(validRequest.configFile)["remote-address"] = { "domain-name": "es.example.com" };

      const result = await moduleUnderTest.run(validRequest);

      expect(result.esAddress.url).toBe("http://es.example.com:9200");
    });

    test("should accept an empty api-key", async () => {
      getEsConfig(validRequest.configFile).auth["api-key"] = "";

      const result = await moduleUnderTest.run(validRequest);

      expect(result.esAddress["api-key"]).toBe("");
    });

  });

  // ─── Error Path ───────────────────────────────────────────────────────────

  describe("Error Path", () => {

    test("should throw ES_CLIENT_UUID_COULD_NOT_BE_RESOLVED when parameter value is undefined", async () => {
      await expect(
        moduleUnderTest.run({
          ...validRequest,
          parameters: {
            parameter: [{ "parameter-name": "mwdiEsClient" }] // no value field
          }
        })
      ).rejects.toThrow(ERRORS.ES_CLIENT_UUID_COULD_NOT_BE_RESOLVED);
    });

    test("should throw ES_CLIENT_LTP_NOT_FOUND when logical-termination-point is not an array", async () => {
      await expect(
        moduleUnderTest.run({
          ...validRequest,
          configFile: { "logical-termination-point": "invalid" }
        })
      ).rejects.toThrow(ERRORS.ES_CLIENT_LTP_NOT_FOUND);
    });

    test("should throw UNKNOWN_ERROR_OCCURRED when an unexpected error occurs", async () => {
      const configFile = {
        get "logical-termination-point"() {
          throw new TypeError("unexpected");
        }
      };
      await expect(
        moduleUnderTest.run({ ...validRequest, configFile })
      ).rejects.toThrow(ERRORS.UNKNOWN_ERROR_OCCURRED);
    });

    test("should throw ES_CLIENT_LTP_NOT_FOUND when the es-client LTP does not exist", async () => {
      await expect(
        moduleUnderTest.run({
          ...validRequest,
          parameters: {
            parameter: [{ "parameter-name": "mwdiEsClient", value: "missing-uuid" }]
          }
        })
      ).rejects.toThrow(ERRORS.ES_CLIENT_LTP_NOT_FOUND);
    });

    test("should throw HTTP_CLIENT_UUID_COULD_NOT_BE_RESOLVED when es-client has no server-ltp", async () => {
      delete getLtp(validRequest.configFile, "uuid-1")["server-ltp"];

      await expect(
        moduleUnderTest.run(validRequest)
      ).rejects.toThrow(ERRORS.HTTP_CLIENT_UUID_COULD_NOT_BE_RESOLVED);
    });

    test("should throw TCP_CLIENT_LTP_NOT_FOUND when the tcp-client LTP does not exist", async () => {
      getLtp(validRequest.configFile, "http-uuid")["server-ltp"] = ["missing-uuid"];

      await expect(
        moduleUnderTest.run(validRequest)
      ).rejects.toThrow(ERRORS.TCP_CLIENT_LTP_NOT_FOUND);
    });

    test("should throw URL_COULD_NOT_BE_RESOLVED when remote-port is missing", async () => {
      delete getTcpConfig(validRequest.configFile)["remote-port"];

      await expect(
        moduleUnderTest.run(validRequest)
      ).rejects.toThrow(ERRORS.URL_COULD_NOT_BE_RESOLVED);
    });

    test("should throw API_KEY_COULD_NOT_BE_RESOLVED when api-key is missing", async () => {
      delete getEsConfig(validRequest.configFile).auth;

      await expect(
        moduleUnderTest.run(validRequest)
      ).rejects.toThrow(ERRORS.API_KEY_COULD_NOT_BE_RESOLVED);
    });

    test("should throw INDEX_ALIAS_COULD_NOT_BE_RESOLVED when index-alias is missing", async () => {
      delete getEsConfig(validRequest.configFile)["index-alias"];

      await expect(
        moduleUnderTest.run(validRequest)
      ).rejects.toThrow(ERRORS.INDEX_ALIAS_COULD_NOT_BE_RESOLVED);
    });

  });

});
