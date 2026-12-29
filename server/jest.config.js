module.exports = {
  testEnvironment: "node",

  coverageDirectory: "<rootDir>/coverage",

  coverageReporters: [
    "text",
    "text-summary",
    "html",
    "lcov",
    "json-summary"
  ],

  testPathIgnorePatterns: [
    "/node_modules/",
    "<rootDir>/lib/datastore-connector/test/",
    "<rootDir>/lib/logging-service/test/"
  ],

  collectCoverageFrom: [
    "**/*.js",
    "!**/node_modules/**",
    "!**/coverage/**",
    "!**/__tests__/**",
    "!**/test/**",
    "!**/*.test.js",
    "!**/*.spec.js",
    "!lib/datastore-connector/**",
    "!lib/logging-service/**",
    "!jest.config.js"
  ]
};