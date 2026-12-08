'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { getLogger } = require('../src/index.js');

test('returns a pino logger at level info', () => {
  const logger = getLogger();
  for (const method of ['fatal', 'error', 'warn', 'info', 'debug', 'trace']) {
    assert.strictEqual(typeof logger[method], 'function', method);
  }
  assert.strictEqual(logger.level, 'info');
});

test('returns the same logger at every call', () => {
  assert.strictEqual(getLogger(), getLogger());
});

test('returns the same logger to a second require', () => {
  const again = require('@openbackhaul/logging-service');
  assert.strictEqual(again.getLogger(), getLogger());
});
