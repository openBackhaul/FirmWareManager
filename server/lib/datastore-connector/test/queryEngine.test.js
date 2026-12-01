'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { inspect } = require('node:util');

const { InvalidQueryError } = require('../src/errors.js');
const { compileWhere } = require('../src/internal/queryEngine.js');

const device = {
  'mount-name': 'radio-001',
  'device-model': 'ALC_42%',
  'last-update': '2026-10-29T00:00:00Z',
  'purge-date': null,
  'period-length': 487,
  'is-activated': true,
  approval: ['HuaweiFirmware,1.2.3', 7],
  'firmware-list': [
    { name: 'HuaweiFirmware', version: '1.2.3', status: 'stand-by' },
    { name: 'HuaweiFirmware', version: '1.2.4', status: 'active' }
  ],
  location: { site: { name: 'north' }, tags: [] }
};

function matches(where, object = device) {
  return compileWhere(where).matches(object);
}

/** Asserts for each [where, expected] pair whether the device fulfils the clause. */
function assertMatches(cases) {
  for (const [where, expected] of cases) {
    assert.equal(matches(where), expected, inspect(where, { depth: null }));
  }
}

function assertInvalid(where) {
  assert.throws(() => compileWhere(where), InvalidQueryError, inspect(where, { depth: null }));
}

test('an empty clause matches every object', () => {
  assert.equal(matches({}), true);
  assert.equal(matches({}, {}), true);
});

test('eq and ne compare strictly, without type coercion', () => {
  assertMatches([
    [{ 'mount-name': { eq: 'radio-001' } }, true],
    [{ 'mount-name': { eq: 'radio-002' } }, false],
    [{ 'mount-name': { eq: 'RADIO-001' } }, false],
    [{ 'period-length': { eq: 487 } }, true],
    [{ 'period-length': { eq: '487' } }, false],
    [{ 'is-activated': { eq: true } }, true],
    [{ 'is-activated': { eq: 'true' } }, false],
    [{ 'is-activated': { eq: 1 } }, false],
    [{ 'mount-name': { ne: 'radio-002' } }, true],
    [{ 'mount-name': { ne: 'radio-001' } }, false],
    [{ 'period-length': { ne: '487' } }, true]
  ]);
});

test('eq does not treat SQL wildcard characters as wildcards', () => {
  assertMatches([
    [{ 'device-model': { eq: 'ALC_42%' } }, true],
    [{ 'device-model': { eq: 'ALC_42' } }, false],
    [{ 'device-model': { eq: 'ALC%' } }, false],
    [{ 'device-model': { eq: 'ALCx42%' } }, false]
  ]);
});

test('eq and ne compare arrays and objects by content', () => {
  assertMatches([
    [{ approval: { eq: ['HuaweiFirmware,1.2.3', 7] } }, true],
    [{ approval: { eq: [7, 'HuaweiFirmware,1.2.3'] } }, false],
    [{ approval: { eq: [] } }, false],
    [{ 'location.tags': { eq: [] } }, true],
    [{ 'location.tags': { ne: [] } }, false],
    [{ 'firmware-list.0': { eq: { status: 'stand-by', version: '1.2.3', name: 'HuaweiFirmware' } } }, true],
    [{ 'firmware-list.0': { eq: { name: 'HuaweiFirmware', version: '1.2.3' } } }, false],
    [{ location: { ne: { site: { name: 'north' }, tags: [] } } }, false]
  ]);
});

test('a missing field differs from an explicit null', () => {
  assertMatches([
    [{ 'purge-date': { eq: null } }, true],
    [{ 'unknown-field': { eq: null } }, false],
    [{ 'purge-date': { ne: null } }, false],
    [{ 'unknown-field': { ne: null } }, true],
    [{ 'purge-date': { exists: true } }, true],
    [{ 'purge-date': { exists: false } }, false],
    [{ 'unknown-field': { exists: true } }, false],
    [{ 'unknown-field': { exists: false } }, true],
    [{ 'mount-name': { exists: true } }, true]
  ]);
});

test('gt, gte, lt and lte compare numbers with numbers and strings with strings only', () => {
  assertMatches([
    [{ 'period-length': { gt: 486 } }, true],
    [{ 'period-length': { gt: 487 } }, false],
    [{ 'period-length': { gte: 487 } }, true],
    [{ 'period-length': { gte: 488 } }, false],
    [{ 'period-length': { lt: 488 } }, true],
    [{ 'period-length': { lt: 487 } }, false],
    [{ 'period-length': { lte: 487 } }, true],
    [{ 'period-length': { lte: 486 } }, false],
    [{ 'last-update': { gte: '2026-10-29T00:00:00Z' } }, true],
    [{ 'last-update': { gt: '2026-10-29T00:00:00Z' } }, false],
    [{ 'last-update': { lt: '2026-11-01T00:00:00Z' } }, true],
    // no coercion between numbers and strings
    [{ 'period-length': { gt: '100' } }, false],
    [{ 'period-length': { lt: '900' } }, false],
    [{ 'mount-name': { gt: 0 } }, false],
    // not ordered: null, booleans, arrays, missing fields
    [{ 'purge-date': { lte: 0 } }, false],
    [{ 'purge-date': { gte: 0 } }, false],
    [{ 'is-activated': { gte: 1 } }, false],
    [{ approval: { gt: '' } }, false],
    [{ 'unknown-field': { lt: 1 } }, false],
    [{ 'unknown-field': { gte: '' } }, false]
  ]);
});

test('in and notIn test the membership in a list of values', () => {
  assertMatches([
    [{ 'mount-name': { in: ['radio-000', 'radio-001'] } }, true],
    [{ 'mount-name': { in: ['radio-000'] } }, false],
    [{ 'mount-name': { in: [] } }, false],
    [{ 'period-length': { in: ['487', 488] } }, false],
    [{ 'period-length': { in: ['487', 487] } }, true],
    [{ 'purge-date': { in: [null] } }, true],
    [{ 'unknown-field': { in: [null] } }, false],
    [{ 'location.site': { in: ['north', { name: 'north' }] } }, true],
    [{ 'mount-name': { notIn: ['radio-000'] } }, true],
    [{ 'mount-name': { notIn: ['radio-000', 'radio-001'] } }, false],
    [{ 'mount-name': { notIn: [] } }, true],
    [{ 'unknown-field': { notIn: ['radio-001'] } }, true]
  ]);
});

test('contains finds a substring in a string and an element in an array', () => {
  assertMatches([
    [{ 'mount-name': { contains: 'dio-0' } }, true],
    [{ 'mount-name': { contains: 'DIO' } }, false],
    [{ 'mount-name': { contains: '' } }, true],
    [{ approval: { contains: 'HuaweiFirmware,1.2.3' } }, true],
    [{ approval: { contains: 'HuaweiFirmware' } }, false],
    [{ approval: { contains: 7 } }, true],
    [{ approval: { contains: '7' } }, false],
    [{ 'firmware-list': { contains: { name: 'HuaweiFirmware', version: '1.2.4', status: 'active' } } }, true],
    [{ 'firmware-list': { contains: { name: 'HuaweiFirmware' } } }, false],
    [{ 'location.tags': { contains: 'north' } }, false],
    // neither a string nor an array
    [{ 'period-length': { contains: 4 } }, false],
    [{ 'last-update': { contains: 2026 } }, false],
    [{ 'purge-date': { contains: null } }, false],
    [{ location: { contains: 'site' } }, false],
    [{ 'unknown-field': { contains: '' } }, false]
  ]);
});

test('several operators on a field and several fields are combined with AND', () => {
  assertMatches([
    [{ 'period-length': { gte: 487, lt: 11093 } }, true],
    [{ 'period-length': { gte: 487, lt: 487 } }, false],
    [{ 'period-length': { exists: true, ne: 1 } }, true],
    [{ 'mount-name': { eq: 'radio-001' }, 'device-model': { eq: 'ALC_42%' } }, true],
    [{ 'mount-name': { eq: 'radio-001' }, 'device-model': { eq: 'AGS20' } }, false],
    [{ 'mount-name': { eq: 'radio-002' }, 'device-model': { eq: 'ALC_42%' } }, false]
  ]);
});

test('and, or and not can be nested', () => {
  const isRadio1 = { 'mount-name': { eq: 'radio-001' } };
  const isRadio2 = { 'mount-name': { eq: 'radio-002' } };
  assertMatches([
    [{ and: [isRadio1, { 'period-length': { eq: 487 } }] }, true],
    [{ and: [isRadio1, isRadio2] }, false],
    [{ or: [isRadio2, isRadio1] }, true],
    [{ or: [isRadio2, { 'period-length': { eq: 1 } }] }, false],
    [{ not: isRadio2 }, true],
    [{ not: isRadio1 }, false],
    [{ not: { not: isRadio1 } }, true],
    [{ not: { or: [isRadio2, { and: [isRadio1, { 'is-activated': { eq: false } }] }] } }, true],
    [{ and: [{ or: [isRadio2, { and: [isRadio1, { not: { 'is-activated': { eq: false } } }] }] }] }, true],
    // logical operators next to fields in one expression are combined with AND as well
    [{ 'is-activated': { eq: true }, or: [isRadio1, isRadio2], not: isRadio2 }, true],
    [{ 'is-activated': { eq: false }, or: [isRadio1, isRadio2] }, false],
    [{ or: [isRadio1], not: isRadio1 }, false],
    // an empty conjunction is true, an empty disjunction is false
    [{ and: [] }, true],
    [{ or: [] }, false],
    [{ not: {} }, false]
  ]);
});

test('dot notation addresses nested fields and single array elements', () => {
  assertMatches([
    [{ 'location.site.name': { eq: 'north' } }, true],
    [{ 'location.site.name': { eq: 'south' } }, false],
    [{ 'firmware-list.0.version': { eq: '1.2.3' } }, true],
    [{ 'firmware-list.1.version': { eq: '1.2.4' } }, true],
    // an index addresses one element, it is not a search across the array
    [{ 'firmware-list.0.version': { eq: '1.2.4' } }, false],
    [{ 'firmware-list.version': { exists: true } }, false],
    [{ 'firmware-list.2': { exists: true } }, false],
    [{ 'firmware-list.2.version': { ne: '1.2.3' } }, true],
    [{ 'firmware-list.01.version': { exists: true } }, false],
    [{ 'firmware-list.-1': { exists: true } }, false],
    [{ 'approval.1': { eq: 7 } }, true],
    // only the data itself is addressable
    [{ 'firmware-list.length': { exists: true } }, false],
    [{ 'mount-name.length': { exists: true } }, false],
    [{ 'mount-name.0': { exists: true } }, false],
    [{ 'location.constructor': { exists: true } }, false],
    [{ toString: { exists: true } }, false],
    [{ 'purge-date.anything': { exists: true } }, false],
    [{ 'location.site.name.first': { exists: false } }, true]
  ]);
});

test('a malformed clause is rejected', () => {
  for (const where of [undefined, null, 'mount-name', 7, [], [{}], new Map()]) {
    assertInvalid(where);
  }
  // conditions
  assertInvalid({ 'mount-name': 'radio-001' });
  assertInvalid({ 'mount-name': null });
  assertInvalid({ 'mount-name': ['radio-001'] });
  assertInvalid({ 'mount-name': {} });
  assertInvalid({ 'mount-name': { like: 'radio%' } });
  assertInvalid({ 'mount-name': { eq: 'radio-001', EQ: 'radio-001' } });
  assertInvalid({ 'mount-name': { $eq: 'radio-001' } });
  // field paths
  assertInvalid({ '': { exists: true } });
  assertInvalid({ '.location': { exists: true } });
  assertInvalid({ 'location.': { exists: true } });
  assertInvalid({ 'location..site': { exists: true } });
  // logical operators
  assertInvalid({ and: { 'mount-name': { eq: 'radio-001' } } });
  assertInvalid({ or: 'mount-name' });
  assertInvalid({ and: [{ 'mount-name': { eq: 'radio-001' } }, 'device-model'] });
  assertInvalid({ or: [null] });
  assertInvalid({ not: [{ 'mount-name': { eq: 'radio-001' } }] });
  assertInvalid({ not: null });
  assertInvalid({ and: [{ or: [{ not: { 'mount-name': { like: 'radio%' } } }] }] });
});

test('a malformed operand is rejected', () => {
  for (const operator of ['gt', 'gte', 'lt', 'lte']) {
    for (const operand of [null, true, [1], { value: 1 }]) {
      assertInvalid({ 'period-length': { [operator]: operand } });
    }
  }
  for (const operator of ['in', 'notIn']) {
    for (const operand of [null, 'radio-001', 7, { 0: 'radio-001' }]) {
      assertInvalid({ 'mount-name': { [operator]: operand } });
    }
  }
  for (const operand of [null, 'true', 1, 0]) {
    assertInvalid({ 'mount-name': { exists: operand } });
  }
  // operands have to be JSON values
  for (const operator of ['eq', 'ne', 'gt', 'contains', 'exists']) {
    assertInvalid({ 'mount-name': { [operator]: undefined } });
  }
  assertInvalid({ 'period-length': { eq: NaN } });
  assertInvalid({ 'period-length': { lt: Infinity } });
  assertInvalid({ 'last-update': { eq: new Date() } });
  assertInvalid({ 'last-update': { eq: () => true } });
  assertInvalid({ 'mount-name': { in: ['radio-001', undefined] } });
  assertInvalid({ 'mount-name': { eq: 10n } });
});

test('a clause is validated independently of the data', () => {
  const where = { or: [{ 'mount-name': { eq: 'radio-001' } }, { 'device-model': { like: 'ALC%' } }] };

  assert.throws(() => compileWhere(where), InvalidQueryError);
});

test('later changes of the clause do not affect a compiled query', () => {
  const where = { 'mount-name': { in: ['radio-001'] } };
  const query = compileWhere(where);

  where['mount-name'].in[0] = 'radio-002';

  assert.equal(query.matches(device), true);
});

test('lookups are only derived from conditions that every match has to fulfil', () => {
  const { lookups } = compileWhere({
    'mount-name': { eq: 'radio-001' },
    'device-model': { in: ['AGS20', 'ALFO80'], ne: 'ALFO80' },
    'purge-date': { eq: null },
    and: [
      { server: { eq: 'firmware-server' } },
      { and: [{ 'period-length': { in: [] } }] },
      { or: [{ label: { eq: 'in a disjunction' } }] },
      { not: { status: { eq: 'negated' } } }
    ],
    or: [{ name: { eq: 'in a disjunction' } }],
    not: { version: { eq: 'negated' } },
    'location.site': { eq: 'nested' },
    approval: { eq: ['not', 'scalar'] },
    'firmware-list': { in: ['scalar', ['not scalar']] },
    'last-update': { gte: '2026', ne: 'x', exists: true, contains: '2026', notIn: ['x'] }
  });

  assert.deepEqual(lookups, [
    { field: 'mount-name', values: ['radio-001'] },
    { field: 'device-model', values: ['AGS20', 'ALFO80'] },
    { field: 'purge-date', values: [null] },
    { field: 'server', values: ['firmware-server'] },
    { field: 'period-length', values: [] }
  ]);
});
