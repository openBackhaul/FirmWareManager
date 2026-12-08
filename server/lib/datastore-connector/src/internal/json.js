'use strict';

/**
 * True for objects written as {...} or parsed from JSON, false for arrays and class instances.
 * It compares against the root prototype instead of Object.prototype, so that objects created
 * in another realm (e.g. a Jest test environment) are recognized as well.
 */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

function isScalar(value) {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/**
 * Deep copy of a JSON value.
 * Throws for everything JSON cannot represent (undefined, functions, NaN, class instances,
 * circular references, ...) instead of silently changing it.
 *
 * @param {*} value
 * @param {new (message: string) => Error} ErrorClass class of the error to throw
 * @param {string} label name of the value in the error message
 */
function cloneJson(value, ErrorClass, label) {
  const trail = [];
  const ancestors = new Set();

  function fail(reason) {
    return new ErrorClass(`${label}${trail.join('')} ${reason}`);
  }

  function clone(current) {
    switch (typeof current) {
      case 'string':
      case 'boolean':
        return current;
      case 'number':
        if (!Number.isFinite(current)) {
          throw fail(`is ${current}, which is not a JSON number`);
        }
        return current;
      case 'object':
        break;
      default:
        throw fail(`is of type ${typeof current}, which is not a JSON value`);
    }
    if (current === null) {
      return null;
    }
    if (ancestors.has(current)) {
      throw fail('is a circular reference');
    }

    let copy;
    ancestors.add(current);
    if (Array.isArray(current)) {
      copy = new Array(current.length);
      for (let index = 0; index < current.length; index++) {
        trail.push(`[${index}]`);
        copy[index] = clone(current[index]);
        trail.pop();
      }
    } else if (isPlainObject(current)) {
      copy = {};
      for (const key of Object.keys(current)) {
        trail.push(`.${key}`);
        const child = clone(current[key]);
        if (key === '__proto__') {
          // a plain assignment would set the prototype instead of creating the property
          Object.defineProperty(copy, key, { value: child, writable: true, enumerable: true, configurable: true });
        } else {
          copy[key] = child;
        }
        trail.pop();
      }
    } else {
      throw fail('is neither a plain object nor an array');
    }
    ancestors.delete(current);
    return copy;
  }

  return clone(value);
}

/** Equality of two JSON values: strict for scalars, structural for arrays and objects. */
function jsonEquals(left, right) {
  if (left === right) {
    return true;
  }
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }
  const leftIsArray = Array.isArray(left);
  if (leftIsArray !== Array.isArray(right)) {
    return false;
  }
  if (leftIsArray) {
    return left.length === right.length && left.every((item, index) => jsonEquals(item, right[index]));
  }
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && jsonEquals(left[key], right[key]));
}

module.exports = { isPlainObject, isScalar, cloneJson, jsonEquals };
