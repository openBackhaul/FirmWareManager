module.exports = {
  testEnvironment: "node",

  coverageDirectory: "coverage",

  coverageReporters: [
    "text",
    "text-summary",
    "html",
    "lcov",
    "json-summary"
  ],

  collectCoverageFrom: [
    "**/*.js",
    "!**/node_modules/**",
    "!**/coverage/**",
    "!**/__tests__/**",
    "!**/*.test.js",
    "!**/*.spec.js",
    "!jest.config.js"
  ]
};