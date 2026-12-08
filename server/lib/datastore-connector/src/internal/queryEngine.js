'use strict';

const { InvalidQueryError } = require('../errors.js');
const { isPlainObject, isScalar, cloneJson, jsonEquals } = require('./json.js');

// Result of resolving a path that does not exist in the object; distinct from an explicit null
const MISSING = Symbol('missing');
const ARRAY_INDEX = /^(?:0|[1-9][0-9]*)$/;

/**
 * Value at a dot-separated path. A segment selects an own property of an object
 * or, as zero-based index, one element of an array.
 */
function resolve(object, segments) {
  let current = object;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      if (!ARRAY_INDEX.test(segment) || Number(segment) >= current.length) {
        return MISSING;
      }
      current = current[Number(segment)];
    } else if (current !== null && typeof current === 'object' && Object.hasOwn(current, segment)) {
      current = current[segment];
    } else {
      return MISSING;
    }
  }
  return current;
}

function equalTo(operand) {
  return value => jsonEquals(value, operand);
}

function memberOf(operand, location) {
  if (!Array.isArray(operand)) {
    throw new InvalidQueryError(`${location} needs an array`);
  }
  const scalars = new Set(operand.filter(isScalar));
  const structured = operand.filter(item => !isScalar(item));
  return value => scalars.has(value) || structured.some(item => jsonEquals(value, item));
}

/** Ordered comparison: only between two strings or between two numbers, never with coercion. */
function ordered(compare) {
  return (operand, location) => {
    if (typeof operand !== 'string' && typeof operand !== 'number') {
      throw new InvalidQueryError(`${location} needs a string or a number`);
    }
    return value => typeof value === typeof operand && compare(value, operand);
  };
}

function negated(compileOperator) {
  return (operand, location) => {
    const test = compileOperator(operand, location);
    return value => !test(value);
  };
}

/**
 * Each entry turns the operand of an operator into a test of the field value.
 * The test receives MISSING if the field does not exist.
 */
const operatorCompilers = {
  eq: equalTo,
  ne: negated(equalTo),
  gt: ordered((value, operand) => value > operand),
  gte: ordered((value, operand) => value >= operand),
  lt: ordered((value, operand) => value < operand),
  lte: ordered((value, operand) => value <= operand),
  in: memberOf,
  notIn: negated(memberOf),
  contains: operand => value => {
    if (typeof value === 'string') {
      return typeof operand === 'string' && value.includes(operand);
    }
    return Array.isArray(value) && value.some(item => jsonEquals(item, operand));
  },
  exists: (operand, location) => {
    if (typeof operand !== 'boolean') {
      throw new InvalidQueryError(`${location} needs true or false`);
    }
    return value => (value !== MISSING) === operand;
  }
};

/** Values the field must strictly equal for the operator to match, if that is all the operator says. */
function lookupValues(operator, operand) {
  if (operator === 'eq' && isScalar(operand)) {
    return [operand];
  }
  if (operator === 'in' && operand.every(isScalar)) {
    return operand;
  }
  return undefined;
}

function compileField(path, operators, location) {
  const segments = path.split('.');
  if (segments.includes('')) {
    throw new InvalidQueryError(`${location}: "${path}" is not a valid field path`);
  }
  if (!isPlainObject(operators)) {
    throw new InvalidQueryError(`${location}: the condition on "${path}" must be an object of operators, e.g. { eq: ... }`);
  }
  const names = Object.keys(operators);
  if (names.length === 0) {
    throw new InvalidQueryError(`${location}: the condition on "${path}" has no operator`);
  }

  const tests = [];
  const lookups = [];
  for (const name of names) {
    if (!Object.hasOwn(operatorCompilers, name)) {
      throw new InvalidQueryError(`${location}: unknown operator "${name}" on "${path}"`);
    }
    const operatorLocation = `${location}: operator "${name}" on "${path}"`;
    const operand = cloneJson(operators[name], InvalidQueryError, `${operatorLocation}: operand`);
    tests.push(operatorCompilers[name](operand, operatorLocation));

    const values = segments.length === 1 ? lookupValues(name, operand) : undefined;
    if (values !== undefined) {
      lookups.push({ field: path, values });
    }
  }

  return {
    matches: object => {
      const value = resolve(object, segments);
      return tests.every(test => test(value));
    },
    lookups
  };
}

function compileExpression(expression, location) {
  if (!isPlainObject(expression)) {
    throw new InvalidQueryError(`${location} must be an object`);
  }

  // All entries of an expression are combined with AND
  const parts = [];
  const lookups = [];
  for (const key of Object.keys(expression)) {
    const value = expression[key];
    if (key === 'and' || key === 'or') {
      if (!Array.isArray(value)) {
        throw new InvalidQueryError(`${location}.${key} must be an array of expressions`);
      }
      const operands = value.map((item, index) => compileExpression(item, `${location}.${key}[${index}]`));
      if (key === 'and') {
        parts.push(object => operands.every(operand => operand.matches(object)));
        operands.forEach(operand => lookups.push(...operand.lookups));
      } else {
        parts.push(object => operands.some(operand => operand.matches(object)));
      }
    } else if (key === 'not') {
      const operand = compileExpression(value, `${location}.not`);
      parts.push(object => !operand.matches(object));
    } else {
      const field = compileField(key, value, location);
      parts.push(field.matches);
      lookups.push(...field.lookups);
    }
  }

  return { matches: object => parts.every(part => part(object)), lookups };
}

/**
 * Compiles a WHERE clause; throws InvalidQueryError if it is malformed, independently of the data.
 *
 * @param {object} where
 * @returns {{matches: (object: object) => boolean, lookups: {field: string, values: Array}[]}}
 *   matches: true if the object fulfils the clause
 *   lookups: conditions that every match fulfils, each saying that the top-level field strictly
 *            equals one of the scalar values; indexes use them to narrow down the candidates
 */
function compileWhere(where) {
  return compileExpression(where, 'where');
}

module.exports = { compileWhere };
