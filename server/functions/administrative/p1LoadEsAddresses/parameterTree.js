'use strict';

/**
 * Builds the parameter tree of variables.yaml (components/schemas/parameters-schema)
 * from a function-profile-capability and the configFile:
 *
 * {
 *   'function-name', description, 'is-active',
 *   parameter: [{ 'parameter-name', purpose, owner, value, [enumeration], [pattern] }],
 *   'sub-function': [<same schema>]
 * }
 *
 * mw-sdn-p1-load-parameters returns the function-profile-capability as it is in the configFile,
 * with only the uuids of the string-profiles (parameter-list) and of the function-profiles
 * (sub-function-list). This module resolves them.
 * A parameters object that already is a tree (it has a `parameter` array) is returned unchanged.
 */

const CONTROL_CONSTRUCT = 'core-model-1-4:control-construct';
const FUNCTION_PAC = 'function-profile-1-0:function-profile-pac';
const STRING_PAC = 'string-profile-1-0:string-profile-pac';

class ParameterTreeError extends Error {}

function profilesByUuid(configFile) {
  const controlConstruct = configFile?.[CONTROL_CONSTRUCT] || configFile || {};
  const profiles = controlConstruct['profile-collection']?.profile;
  const map = new Map();
  for (const profile of Array.isArray(profiles) ? profiles : []) {
    if (profile?.uuid) {
      map.set(profile.uuid, profile);
    }
  }
  return map;
}

function resolveParameter(reference, profiles) {
  const stringPac = profiles.get(reference?.parameter)?.[STRING_PAC];
  if (!stringPac) {
    throw new ParameterTreeError(`string-profile ${reference?.parameter} not found`);
  }
  const capability = stringPac['string-profile-capability'] || {};
  const parameter = {
    'parameter-name': capability['string-name'],
    purpose: capability['string-purpose'],
    owner: reference.owner,
    value: stringPac['string-profile-configuration']?.['string-value'],
  };
  if (capability.enumeration !== undefined) {
    parameter.enumeration = capability.enumeration;
  }
  if (capability.pattern !== undefined) {
    parameter.pattern = capability.pattern;
  }
  return parameter;
}

function buildTree(capability, isActive, profiles, visited) {
  const functionName = capability['function-name'];
  if (visited.has(functionName)) {
    throw new ParameterTreeError(`cyclic sub-function-list at ${functionName}`);
  }
  const path = new Set(visited).add(functionName);

  const parameterList = Array.isArray(capability['parameter-list']) ? capability['parameter-list'] : [];
  const subFunctionList = Array.isArray(capability['sub-function-list']) ? capability['sub-function-list'] : [];

  return {
    'function-name': functionName,
    description: capability['function-description'],
    'is-active': isActive,
    parameter: parameterList.map((reference) => resolveParameter(reference, profiles)),
    'sub-function': subFunctionList.map((uuid) => {
      const functionPac = profiles.get(uuid)?.[FUNCTION_PAC];
      if (!functionPac?.['function-profile-capability']) {
        throw new ParameterTreeError(`function-profile ${uuid} not found`);
      }
      return buildTree(
        functionPac['function-profile-capability'],
        functionPac['function-profile-configuration']?.['is-active'],
        profiles,
        path
      );
    }),
  };
}

/**
 * @param {object} parameters function-profile-capability, or an already resolved tree
 * @param {object} configFile content of the configFile
 * @returns {object} parameter tree
 * @throws {ParameterTreeError} if a referenced profile is missing or the references are cyclic
 */
function toParameterTree(parameters, configFile) {
  if (Array.isArray(parameters?.parameter)) {
    return parameters;
  }
  const profiles = profilesByUuid(configFile);
  const ownProfile = [...profiles.values()].find(
    (profile) => profile[FUNCTION_PAC]?.['function-profile-capability']?.['function-name'] === parameters?.['function-name']
  );
  const isActive = ownProfile?.[FUNCTION_PAC]?.['function-profile-configuration']?.['is-active'];
  return buildTree(parameters || {}, isActive, profiles, new Set());
}

module.exports = { toParameterTree, ParameterTreeError };
