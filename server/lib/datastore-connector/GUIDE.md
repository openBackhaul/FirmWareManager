# Using the datastore connector

This guide shows how the services and functions of the FirmWareManager read and change the datastores.
The [README](README.md) is the reference for every method, error and query operator. This guide shows how to combine them.

1. [What the connector holds](#1-what-the-connector-holds)
2. [Getting the connector](#2-getting-the-connector)
3. [Reading](#3-reading)
   - [The WHERE clause](#the-where-clause): [all conditions](#all-conditions), [field operators](#field-operators), [logical operators](#logical-operators), [field paths](#field-paths), [rejected mistakes](#mistakes-that-are-rejected)
   - [Examples](#examples)
   - [Filtering in JavaScript](#filtering-in-javascript)
   - [Fast and slow queries](#fast-and-slow-queries)
4. [Writing](#4-writing)
5. [Changing the RunningDS](#5-changing-the-runningds)
6. [Writing the DomainController and the OperationalDS](#6-writing-the-domaincontroller-and-the-operationalds)
7. [Handling errors](#7-handling-errors)
8. [Testing code that uses the connector](#8-testing-code-that-uses-the-connector)
9. [Checklist](#9-checklist)

## 1. What the connector holds

The connector keeps four datastores in the memory of the FirmWareManager process.
A datastore holds lists of objects of fixed types. An object is a plain JSON object, identified by its key fields.

| Datastore | Holds | Written by |
|---|---|---|
| `DomainController` | The FirmWareManager's own configuration: functions and their parameters, pulsers, validation sequences, ElasticSearch addresses, to-dos, historical errors | Services and functions, directly |
| `RunningDS` | The configuration in force: servers, firmware resources, device models, device groups, devices | Only by copying a validated `CandidateDS` over it ([section 5](#5-changing-the-runningds)) |
| `CandidateDS` | A working copy of the `RunningDS` for one change, checked by the p1ValidationManager | The service or function making the change |
| `OperationalDS` | What the measurement functions found on the devices | Measurement functions |

There is one connector per process, and every service and function of the FirmWareManager uses the same one.
For now, the datastores are not saved anywhere: a restart starts again from the data the bootstrap loads.

The examples use these exports of the package:

```javascript
const {
  DatastoreConnector,
  DatastoreName,              // .DomainController .Running .Candidate .Operational
  DomainControllerObjectType, // .EsAddress .HistoricalError .Function .ValidationSequence .Pulser .ToDoCode .ToDo
  StorageObjectType,          // .Server .FirmwareResource .DeviceGroup .Device .DeviceModel
  getObjectId                 // (datastore, objectType, object) → object ID, see section 4
} = require('@openbackhaul/datastore-connector');
```

## 2. Getting the connector

### In the bootstrap

Only the startup of the FirmWareManager creates the connector. It passes a loader, which returns the initial content of the four datastores.

```javascript
async function loadInitialDatastores() {
  // Reading the DomainController from ElasticSearch is the job of p1CreateDcFromStartupDS
  const domainController = await readDomainControllerFromElasticSearch();
  const startup = domainController['network-control-domain'].find(entry => entry.storage === 'startup');
  return {
    DomainController: domainController,
    RunningDS: startup,
    CandidateDS: emptyStorage(),
    OperationalDS: emptyStorage()
  };
}

function emptyStorage() {
  return { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] };
}

await DatastoreConnector.getInstance(loadInitialDatastores);
```

- The loader has to return all four datastores, each with every list, empty lists included.
  The README section [Initial datastores](README.md#initial-datastores) describes the format.
- Start this call before any service or function can run.
  Calls made while the loader runs wait for it. Calls made before it started reject with `NotInitializedError`.
- If the loader fails, the connector stays unusable and every `getInstance()` rejects with that error.
  Only a restart tries again, so the loader itself should retry errors that pass, such as an ElasticSearch timeout.

### In services and functions

Call `getInstance()` without an argument, inside the code that needs the connector:

```javascript
async function run(input) {
  const connector = await DatastoreConnector.getInstance();
  // ...
}
```

- Do not call it when the module is loaded: the bootstrap may not have started yet.
  The call is cheap, because it returns the existing connector.
- Never pass a loader outside the bootstrap.
  If your code ran first, your loader would fill the connector for the whole process.

### In function packages

Each function is its own npm package (`server/functions/<task>/<name>`, published as `mw-sdn-p1-...`).
Every function has to use the one copy of the connector that the application installs, because each copy has its own datastores.
Declare the connector as a peer dependency, not as a dependency:

```json
"peerDependencies": {
  "@openbackhaul/datastore-connector": "^0.1.0"
}
```

npm then uses the application's copy. If the version range does not fit, npm warns at install and `npm ls` reports the package as invalid, but it does not add a second copy.
In `server/`, `npm ls @openbackhaul/datastore-connector` should list one copy.

A second copy would not silently hold other data: nobody passes it a loader, so its `getInstance()` rejects with `NotInitializedError`.

## 3. Reading

```javascript
const devices = await connector.select(DatastoreName.Running, StorageObjectType.Device, {
  'device-model': { eq: 'AGS20' }
});
```

- `select(datastore, objectType, where)` returns the matching objects in insertion order, or `[]` if none match.
- The objects are copies. Changing them changes nothing in the datastore.
- `select` needs no lock ID. It also reads a datastore that someone else has locked.
- `RunningDS`, `CandidateDS` and `OperationalDS` have the same object types, so the same queries work on all three.

### The WHERE clause

A WHERE clause is an object. Each property names a field and holds the conditions on that field:

```javascript
{
  'device-model': { eq: 'AGS20' },  // field: { operator: operand }
  'last-update': { gte: '2026-10-01T00:00:00Z', lt: '2026-11-01T00:00:00Z' }
}
```

An object matches if every field matches, and a field matches if every operator on it matches. `{}` matches every object.

#### All conditions

Everything a WHERE clause can express, with the equivalent SQL for comparison.
The SQL is PostgreSQL, with the lists of an object stored as JSONB columns. `C1` and `C2` stand for any WHERE clause.

| To find the objects where | WHERE clause | SQL |
|---|---|---|
| No condition: all objects | `{}` | No `WHERE` |
| A field equals a value | `{ task: { eq: 'measurement' } }` | `"task" = 'measurement'` |
| A field does not equal a value, or is missing | `{ task: { ne: 'measurement' } }` | `"task" IS DISTINCT FROM 'measurement'` |
| A field is greater than a value | `{ 'period-length': { gt: 600 } }` | `"period-length" > 600` |
| A field is greater than or equal to a value | `{ 'period-length': { gte: 600 } }` | `"period-length" >= 600` |
| A field is less than a value | `{ 'period-length': { lt: 3600 } }` | `"period-length" < 3600` |
| A field is less than or equal to a value | `{ 'period-length': { lte: 3600 } }` | `"period-length" <= 3600` |
| A field lies in a range | `{ 'period-length': { gte: 600, lt: 3600 } }` | `"period-length" >= 600 AND "period-length" < 3600` |
| A field equals one of several values | `{ task: { in: ['measurement', 'validation'] } }` | `"task" IN ('measurement', 'validation')` |
| A field equals none of several values, or is missing | `{ task: { notIn: ['measurement', 'validation'] } }` | `("task" NOT IN ('measurement', 'validation') OR "task" IS NULL)` |
| A text contains a text | `{ 'file-name': { contains: 'radio-unit' } }` | `"file-name" LIKE '%radio-unit%'` |
| A list contains an element | `{ approval: { contains: 'HuaweiFirmware,1.2.3' } }` | `"approval" @> '["HuaweiFirmware,1.2.3"]'` |
| A list is empty | `{ device: { eq: [] } }` | `"device" = '[]'` |
| A field holds `null` | `{ 'last-update': { eq: null } }` | `"last-update" IS NULL` ¹ |
| A field is present, `null` included | `{ 'ending-time': { exists: true } }` | `"ending-time" IS NOT NULL` ¹ |
| A field is missing | `{ 'ending-time': { exists: false } }` | `"ending-time" IS NULL` ¹ |
| An element of a list, by position | `{ 'firmware-list.0.status': { eq: 'stand-by' } }` | `"firmware-list"->0->>'status' = 'stand-by'` |
| All of several conditions hold | `{ task: { eq: 'measurement' }, name: { contains: 'Extract' } }` or `{ and: [C1, C2] }` | `C1 AND C2` |
| At least one of several conditions holds | `{ or: [C1, C2] }` | `C1 OR C2` |
| A condition does not hold | `{ not: C1 }` | `(C1) IS NOT TRUE` ² |

¹ SQL stores a missing field and a field holding `null` both as `NULL`, so it cannot tell them apart. The connector can.
² In SQL, `NOT (C1)` skips the rows where `C1` involves a `NULL`. The connector has no such third state: `not` matches every object that `C1` does not match, including objects in which a field of `C1` is missing.

The tables below give the details of each operator.

#### Field operators

| Operator | Operand | Matches if the field | Matches a missing field | Example |
|---|---|---|---|---|
| `eq` | Any JSON value | equals the operand | No | `{ 'device-model': { eq: 'AGS20' } }` |
| `ne` | Any JSON value | does not equal the operand | Yes | `{ 'device-model': { ne: 'AGS20' } }` |
| `gt` | A string or a number | is greater than the operand | No | `{ 'period-length': { gt: 600 } }` |
| `gte` | A string or a number | is greater than or equal to the operand | No | `{ 'period-length': { gte: 300 } }` |
| `lt` | A string or a number | is less than the operand | No | `{ 'period-length': { lt: 3600 } }` |
| `lte` | A string or a number | is less than or equal to the operand | No | `{ 'period-length': { lte: 3600 } }` |
| `in` | An array | equals one of its elements | No | `{ task: { in: ['measurement', 'interpretation'] } }` |
| `notIn` | An array | equals none of its elements | Yes | `{ task: { notIn: ['administrative', 'validation'] } }` |
| `contains` | Any JSON value | is a string that contains the operand, or an array with an element that equals the operand | No | `{ device: { contains: 'radio-001' } }` |
| `exists` | `true` or `false` | is present (`true`) or absent (`false`) | With `false` | `{ 'ending-time': { exists: false } }` |

How values are compared:

- **Equality is strict.** `487` does not equal `'487'`, and `true` does not equal `'true'`.
  Arrays and objects are equal if their content is equal. The order of array elements counts, the order of object properties does not.
- **`gt`, `gte`, `lt` and `lte` compare a number with a number, or a string with a string.** A field of any other type does not match.
  Strings are compared character by character, so they are only in the right order if they have the same format.
  For example, `'1.10.0'` is less than `'1.9.0'`, and times with different time zones do not compare correctly ([Filtering in JavaScript](#filtering-in-javascript)).
- **`contains` looks for a substring in a string, or for a complete element in an array.**
  It does not look inside the elements: `{ 'firmware-list': { contains: { name: 'HuaweiFirmware' } } }` only matches an element that has exactly this one property.
- **`null` is a value, and a missing field is not.** The difference matters for `ne`, `notIn` and `exists`:

| Condition | Field is `'AGS20'` | Field is `null` | Field is missing |
|---|---|---|---|
| `{ eq: 'AGS20' }` | Yes | No | No |
| `{ ne: 'AGS20' }` | No | Yes | Yes |
| `{ eq: null }` | No | Yes | No |
| `{ in: ['AGS20', null] }` | Yes | Yes | No |
| `{ notIn: ['AGS20'] }` | No | Yes | Yes |
| `{ gte: 'A' }` | Yes | No | No |
| `{ exists: true }` | Yes | Yes | No |
| `{ exists: false }` | No | No | Yes |

`ne`, `notIn` and `not` are the exact opposites of `eq`, `in` and the clause they negate, so they match a missing field.
To exclude missing fields, add `exists: true`: `{ 'device-model': { exists: true, ne: 'AGS20' } }`.

#### Logical operators

| Operator | Operand | Matches if | SQL |
|---|---|---|---|
| `and` | An array of WHERE clauses | all of them match; `and: []` matches every object | `C1 AND C2` |
| `or` | An array of WHERE clauses | at least one of them matches; `or: []` matches no object | `C1 OR C2` |
| `not` | One WHERE clause | it does not match | `(C1) IS NOT TRUE` |

The clauses inside `and`, `or` and `not` are complete WHERE clauses, so each can hold several field conditions and further logical operators.
A logical operator is written like a field, next to the field conditions of a clause, and is combined with them by AND.

The examples below use these four pulsers. The comment after each clause lists the pulsers it matches.

| `target-function` | `is-activated` | `period-length` | `ending-time` |
|---|---|---|---|
| p1MeasureDomain | `true` | `487` | `2040-12-31T23:59:59+01:00` |
| p1CreateDevices | `true` | `10831` | missing |
| p1DeleteDevices | `false` | `487` | `2026-12-31T23:59:59+01:00` |
| p1TrimHistoricalErrorList | `false` | `86400` | missing |

##### AND

All conditions of a clause have to hold. For most queries, write them next to each other and do not use `and`:

```javascript
// is-activated = true AND ending-time is present
{ 'is-activated': { eq: true }, 'ending-time': { exists: true } }
// → p1MeasureDomain

// period-length >= 400 AND period-length < 600: the operators on one field are combined by AND, too
{ 'period-length': { gte: 400, lt: 600 } }
// → p1MeasureDomain, p1DeleteDevices
```

`and` is needed only when a clause would hold the same key twice, which happens with two `or` or two `not`.
A JavaScript object cannot hold a key twice: the last one wins, without any error, and the first condition is lost.

```javascript
// WRONG: the second `or` replaces the first one
{
  or: [{ 'is-activated': { eq: true } }, { 'period-length': { lt: 600 } }],
  or: [{ 'ending-time': { exists: false } }, { 'period-length': { gt: 1000 } }]
}
// → p1CreateDevices, p1TrimHistoricalErrorList

// RIGHT: (is-activated = true OR period-length < 600) AND (ending-time is missing OR period-length > 1000)
{
  and: [
    { or: [{ 'is-activated': { eq: true } }, { 'period-length': { lt: 600 } }] },
    { or: [{ 'ending-time': { exists: false } }, { 'period-length': { gt: 1000 } }] }
  ]
}
// → p1CreateDevices
```

##### OR

`or` takes a list of clauses and matches if at least one of them matches:

```javascript
// is-activated = true OR ending-time is present
{ or: [{ 'is-activated': { eq: true } }, { 'ending-time': { exists: true } }] }
// → p1MeasureDomain, p1CreateDevices, p1DeleteDevices
```

Each clause in the list can hold several conditions, which have to hold together:

```javascript
// (is-activated = true AND period-length > 10000) OR (is-activated = false AND period-length < 600)
{
  or: [
    { 'is-activated': { eq: true }, 'period-length': { gt: 10000 } },
    { 'is-activated': { eq: false }, 'period-length': { lt: 600 } }
  ]
}
// → p1CreateDevices, p1DeleteDevices
```

An `or` next to other conditions is one more condition that has to hold:

```javascript
// is-activated = true AND (period-length < 600 OR period-length > 50000)
{
  'is-activated': { eq: true },
  or: [{ 'period-length': { lt: 600 } }, { 'period-length': { gt: 50000 } }]
}
// → p1MeasureDomain
```

For several values of one field, use `in` instead of `or`. It is shorter, and it can use an index ([Fast and slow queries](#fast-and-slow-queries)):

```javascript
{ 'target-function': { in: ['p1MeasureDomain', 'p1CreateDevices'] } }
// → p1MeasureDomain, p1CreateDevices
```

##### NOT

`not` takes one clause and matches the objects that the clause does not match:

```javascript
// NOT (is-activated = true)
{ not: { 'is-activated': { eq: true } } }
// → p1DeleteDevices, p1TrimHistoricalErrorList
```

For a single condition, `ne` and `notIn` say the same more briefly: `{ 'is-activated': { ne: true } }`.

`not` negates its clause as a whole. If the clause holds several conditions, `not` means "not all of them", not "none of them":

```javascript
// NOT (is-activated = true AND ending-time is present)
{ not: { 'is-activated': { eq: true }, 'ending-time': { exists: true } } }
// → p1CreateDevices, p1DeleteDevices, p1TrimHistoricalErrorList

// None of them: NOT (is-activated = true OR ending-time is present)
{ not: { or: [{ 'is-activated': { eq: true } }, { 'ending-time': { exists: true } }] } }
// → p1TrimHistoricalErrorList

// The same, without not
{ 'is-activated': { ne: true }, 'ending-time': { exists: false } }
// → p1TrimHistoricalErrorList
```

Like `ne` and `notIn`, `not` matches objects in which the field is missing. Choose deliberately:

```javascript
// NOT (ending-time < 2030): includes the pulsers without an ending time
{ not: { 'ending-time': { lt: '2030-01-01T00:00:00+01:00' } } }
// → p1MeasureDomain, p1CreateDevices, p1TrimHistoricalErrorList

// ending-time >= 2030: only pulsers that have an ending time
{ 'ending-time': { gte: '2030-01-01T00:00:00+01:00' } }
// → p1MeasureDomain
```

##### Nesting

`and`, `or` and `not` can be nested to any depth. This is the combined example of the API specification, and a shorter clause with the same result:

```javascript
// is-activated = true AND (period-length = 487 OR period-length = 10831) AND NOT (target-function = 'p1CreateDevices')
{
  and: [
    { 'is-activated': { eq: true } },
    { or: [{ 'period-length': { eq: 487 } }, { 'period-length': { eq: 10831 } }] },
    { not: { 'target-function': { eq: 'p1CreateDevices' } } }
  ]
}
// → p1MeasureDomain

// The same, shorter
{
  'is-activated': { eq: true },
  'period-length': { in: [487, 10831] },
  'target-function': { ne: 'p1CreateDevices' }
}
// → p1MeasureDomain
```

##### Empty lists

`and: []` matches every object, and `or: []` matches none, like `in: []`.
If you build an `or` from a list that can be empty, the query then finds nothing.

##### Indexes

A condition inside an `or` or a `not` never uses an index. Keep a condition on a key field or an indexed field outside of them.

#### Field paths

| Path | Addresses | Example |
|---|---|---|
| `field` | A field of the object | `{ 'mount-name': { eq: 'radio-001' } }` |
| `field.child` | A field of a nested object | `{ 'field.child': { eq: 'x' } }` |
| `list.0` | An element of a list, counted from 0 | `{ 'approval.0': { eq: 'HuaweiFirmware,1.2.3' } }` |
| `list.0.field` | A field of an element of a list | `{ 'firmware-list.0.status': { eq: 'stand-by' } }` |

A path that leads nowhere, such as a missing field or an index past the end of the list, counts as a missing field.
A field whose name contains a dot, or is named `and`, `or` or `not`, cannot be queried.

#### Mistakes that are rejected

A malformed clause rejects with `InvalidQueryError` before any object is checked, also when the datastore is empty:

| Written | Problem | Write instead |
|---|---|---|
| `{ name: 'x' }` | No operator | `{ name: { eq: 'x' } }` |
| `{ name: { eq: deviceModelName } }` with `deviceModelName` undefined | `undefined` is not a JSON value | Leave the condition out ([example](#building-a-where-clause-from-optional-input)) |
| `{ name: { equals: 'x' } }` | Unknown operator | `{ name: { eq: 'x' } }` |
| `{ task: { in: 'measurement' } }` | `in` needs an array | `{ task: { in: ['measurement'] } }` |
| `{ 'period-length': { gt: null } }` | `gt` needs a string or a number | `{ 'period-length': { gt: 0 } }` |
| `{ 'ending-time': { exists: 'no' } }` | `exists` needs `true` or `false` | `{ 'ending-time': { exists: false } }` |
| `{ or: { device: { eq: [] } } }` | `or` needs an array | `{ or: [{ device: { eq: [] } }] }` |

### One object by its ID

There is no method to get an object by its ID. Use `select` with a condition on the key fields; the connector answers it from its index.

```javascript
const [deviceModel] = await connector.select(DatastoreName.Running, StorageObjectType.DeviceModel, {
  name: { eq: deviceModelName }
});
if (deviceModel === undefined) {
  // not found, e.g. 404
}
```

With several key fields, give a condition for each of them:

```javascript
const [firmwareResource] = await connector.select(DatastoreName.Running, StorageObjectType.FirmwareResource, {
  name: { eq: 'HuaweiFirmware' },
  version: { eq: '1.2.3' }
});
```

### Examples

#### Comparing values

```javascript
// Devices of two device models
const devices = await connector.select(DatastoreName.Running, StorageObjectType.Device, {
  'device-model': { in: ['AGS20', 'AGS20L'] }
});

// Firmware resources stored on a server
const resources = await connector.select(DatastoreName.Running, StorageObjectType.FirmwareResource, {
  server: { eq: 'firmware-server' }
});

// Functions that are neither administrative nor validation functions
const functions = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Function, {
  task: { notIn: ['administrative', 'validation'] }
});

// Activated pulsers with a period from 5 minutes up to 1 hour (period-length is in seconds)
const pulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
  'is-activated': { eq: true },
  'period-length': { gte: 300, lt: 3600 }
});

// Firmware resources whose file name contains 'radio-unit'
const radioUnitResources = await connector.select(DatastoreName.Running, StorageObjectType.FirmwareResource, {
  'file-name': { contains: 'radio-unit' }
});
```

#### Lists

An empty list and a missing list are different, so a query for "no elements" asks for both.

```javascript
// Device groups that contain a device
const groupsOfDevice = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {
  device: { contains: 'radio-001' }
});

// Device models that approve a firmware
const approvingModels = await connector.select(DatastoreName.Running, StorageObjectType.DeviceModel, {
  approval: { contains: 'HuaweiFirmware,1.2.3' }
});

// Device groups without devices: the list is empty or missing
const emptyGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {
  or: [{ device: { eq: [] } }, { device: { exists: false } }]
});

// Device groups with at least one device
const usedGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {
  device: { exists: true, ne: [] }
});

// Devices whose first firmware entry is on stand-by
const standbyDevices = await connector.select(DatastoreName.Running, StorageObjectType.Device, {
  'firmware-list.0.status': { eq: 'stand-by' }
});
```

#### Present and missing fields

```javascript
// Pulsers without an ending time
const endlessPulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
  'ending-time': { exists: false }
});
```

#### Combining conditions

```javascript
// Pulsers that are deactivated or have no ending time
const pulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
  or: [{ 'is-activated': { eq: false } }, { 'ending-time': { exists: false } }]
});

// Device groups without devices and without target firmware.
// An object cannot hold the key `or` twice, so the two `or` conditions go into an `and`.
const unusedGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {
  and: [
    { or: [{ device: { eq: [] } }, { device: { exists: false } }] },
    { or: [{ 'target-firmware-list': { eq: [] } }, { 'target-firmware-list': { exists: false } }] }
  ]
});

// All pulsers except the activated ones with a period below 10 minutes
const otherPulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
  not: { 'is-activated': { eq: true }, 'period-length': { lt: 600 } }
});
```

#### Times

Times are strings, so `gt`, `lt` and the like compare them character by character.
This only gives the right order if all values have the same format and time zone, for example all written by `new Date().toISOString()`:

```javascript
// Errors of p1MeasureDomain since 1 November 2026
const recentErrors = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError, {
  'errored-function': { eq: 'p1MeasureDomain' },
  timestamp: { gte: '2026-11-01T00:00:00.000Z' }
});
```

For values with different time zones, see [Filtering in JavaScript](#filtering-in-javascript).

#### Working with the result

`select` has no sorting, paging, counting or choice of fields. Do that with the array it returns:

```javascript
const deviceGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {});

const exists = deviceGroups.length > 0;
const labels = deviceGroups.map(deviceGroup => deviceGroup.label);
const byLabel = [...deviceGroups].sort((left, right) => left.label.localeCompare(right.label));
const firstTen = byLabel.slice(0, 10);
const deviceCount = deviceGroups.reduce((sum, deviceGroup) => sum + (deviceGroup.device ?? []).length, 0);
```

#### Combining object types

Select the first object type, then select the second with `in` on the values you found.
One query with `in` is faster than one `select` per value, and `in: []` simply finds nothing.

```javascript
// Devices whose device model has no approved firmware
const unapprovedModels = await connector.select(DatastoreName.Running, StorageObjectType.DeviceModel, {
  or: [{ approval: { eq: [] } }, { approval: { exists: false } }]
});
const unapprovedDevices = await connector.select(DatastoreName.Running, StorageObjectType.Device, {
  'device-model': { in: unapprovedModels.map(deviceModel => deviceModel.name) }
});
```

#### Comparing datastores

```javascript
// Devices that are configured in the RunningDS, but have not been measured yet
const configured = await connector.select(DatastoreName.Running, StorageObjectType.Device, {});
const measured = await connector.select(DatastoreName.Operational, StorageObjectType.Device, {
  'mount-name': { in: configured.map(device => device['mount-name']) }
});
const measuredNames = new Set(measured.map(device => device['mount-name']));
const notMeasured = configured.filter(device => !measuredNames.has(device['mount-name']));
```

#### Building a WHERE clause from optional input

An `undefined` operand is rejected. Add a condition only if its value is given:

```javascript
function deviceFilter({ deviceModel, mountNames }) {
  const where = {};
  if (deviceModel !== undefined) {
    where['device-model'] = { eq: deviceModel };
  }
  if (mountNames !== undefined) {
    where['mount-name'] = { in: mountNames };
  }
  return where; // {} if nothing is given: all devices
}

const devices = await connector.select(DatastoreName.Running, StorageObjectType.Device, deviceFilter(request));
```

### Filtering in JavaScript

A WHERE clause cannot express:

- conditions on a field of the list elements, except by position (`list.0.field`)
- comparisons between two fields of the same object
- regular expressions, "starts with", "ends with", and comparisons that ignore case
- times in different time zones, and version numbers

Select with the conditions the WHERE clause can express, and filter the result:

- **A field of the elements of a list.** `contains` compares complete elements, so it cannot find the device groups whose `target-firmware-list` refers to a firmware resource:

  ```javascript
  const deviceGroups = await connector.select(DatastoreName.Running, StorageObjectType.DeviceGroup, {});
  const affected = deviceGroups.filter(deviceGroup =>
    (deviceGroup['target-firmware-list'] ?? []).some(target => target.resource === 'HuaweiFirmware,1.2.3'));
  ```

- **Timestamps in different formats.** `gt`, `lt` and the like compare strings character by character.
  The pulsers store times like `2025-03-08T00:00:00+01:00`, while `new Date().toISOString()` returns UTC times like `2025-03-07T23:30:00.000Z`.
  Compared as strings, that pulser time looks later, although it is half an hour earlier. Compare such values as dates:

  ```javascript
  const now = Date.now();
  const pulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
    'is-activated': { eq: true }
  });
  const due = pulsers.filter(pulser => Date.parse(pulser['next-time']) <= now);
  ```

- **Version numbers.** As strings, `'1.10.0'` is less than `'1.9.0'`. With the option `numeric`, `localeCompare` compares the digits as numbers:

  ```javascript
  const resources = await connector.select(DatastoreName.Running, StorageObjectType.FirmwareResource, {
    name: { eq: 'HuaweiFirmware' }
  });
  const newer = resources.filter(resource =>
    resource.version.localeCompare('1.9.0', undefined, { numeric: true }) > 0);
  ```

- **Two fields of the same object.** For example, pulsers whose next time lies after their ending time, so they will not trigger again:

  ```javascript
  const endingPulsers = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Pulser, {
    'ending-time': { exists: true }
  });
  const finished = endingPulsers.filter(pulser => Date.parse(pulser['next-time']) > Date.parse(pulser['ending-time']));
  ```

- **Text patterns.** Let `contains` narrow the search down, then test the pattern:

  ```javascript
  const candidates = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Function, {
    name: { contains: 'Extract' }
  });
  const extractionFunctions = candidates.filter(candidate => /^p[1-9][0-9]?Extract[A-Za-z0-9]*$/.test(candidate.name));
  ```

### Nested values

Lists inside an object, such as the parameters of a function or the devices of a device group, are part of that object.
Select the object and read the value from it:

```javascript
const [updateDeviceModel] = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Function, {
  name: { eq: 'updateDeviceModel' }
});
const updateHwFunction = updateDeviceModel.parameter.find(parameter => parameter.name === 'updateHwFunction').value;
// 'p1MeasureHw'
```

### Fast and slow queries

The result is always the same; only the time differs. Measured with 100,000 devices:

| Query | Time |
|---|---|
| `eq` or `in` on the key field, e.g. `{ 'mount-name': { in: ['radio-1', 'radio-2'] } }` | 0.1 ms |
| `eq` on an indexed field, 5,000 results, e.g. `{ 'device-model': { eq: 'AGS20' } }` | 9 ms |
| Any other query: every object is checked | 8 to 17 ms |
| `{}`, all 100,000 objects | 86 ms |

The time goes into checking the objects and copying the results.
While a `select` runs, the process serves no other request.

A query uses an index if it contains a condition that:

- is `eq` with a string, number, boolean or `null`, or `in` with such values,
- is on a top-level field that is a key field or one of the indexed fields
  (`function.task`, `firmware-resource.name`, `firmware-resource.server`, `device-group.device-model`, `device.device-model`),
- and has to hold for every match: it is in the clause itself or in an `and`, not in an `or` or a `not`.

So write `{ 'mount-name': { in: ['radio-1', 'radio-2'] } }` (0.1 ms) rather than `{ or: [{ 'mount-name': { eq: 'radio-1' } }, { 'mount-name': { eq: 'radio-2' } }] }` (17 ms).
Inside a loop over many objects, prefer one `select` with `in` to one `select` per object ([example](#combining-object-types)).

## 4. Writing

```javascript
await connector.insert(datastore, objectType, objectId, object, lockId);
await connector.update(datastore, objectType, objectId, object, lockId);
await connector.delete(datastore, objectType, objectId, lockId);
```

`lockId` is needed only while the datastore is locked ([section 5](#5-changing-the-runningds)). Leave it out otherwise.

### Object IDs

The object ID is the value of the key field, as a string. With several key fields, the values are joined by a comma without spaces.

| Object type | Object ID |
|---|---|
| `device` | `device['mount-name']` |
| `firmware-resource` | `` `${firmwareResource.name},${firmwareResource.version}` ``, e.g. `'HuaweiFirmware,1.2.3'` |
| `to-do-code` | `String(toDoCode['to-do-code'])`, e.g. `'600'` |
| `historical-error-list` | `` `${error['errored-function']},${error['error-message']},${error.timestamp}` `` |

The README lists the [key fields of every object type](README.md#object-types-and-ids).
Don't build the ID by hand: `getObjectId` derives it the same way the connector does, and gives `undefined` if a key field is missing.

```javascript
const objectId = getObjectId(DatastoreName.Candidate, StorageObjectType.FirmwareResource, firmwareResource); // 'HuaweiFirmware,1.2.3'
```

The key fields inside the object must match the ID. As a result, an object cannot be renamed by `update`: delete it and insert it with the new name.

### Results

| Method | `true` | `false` |
|---|---|---|
| `insert` | Created | The ID already exists, e.g. 409 |
| `update` | Replaced | The ID does not exist, e.g. 404 |
| `delete` | Deleted | The ID does not exist, e.g. 404 |

Anything else that goes wrong rejects with an error ([section 7](#7-handling-errors)).

### `update` replaces the whole object

Read the object, change it, and write the complete object back.
In this example, from updateDeviceModel, a device model's hardware extraction function is set in the parameters of p1MeasureHw:

```javascript
const [measureHw] = await connector.select(DatastoreName.DomainController, DomainControllerObjectType.Function, {
  name: { eq: 'p1MeasureHw' }
});
const parameter = measureHw.parameter.find(entry => entry.name === deviceModelName);
if (parameter) {
  parameter.value = hardwareExtractionFunction;
} else {
  measureHw.parameter.push({ name: deviceModelName, value: hardwareExtractionFunction });
}
await connector.update(DatastoreName.DomainController, DomainControllerObjectType.Function, measureHw.name, measureHw);
```

Changing `measureHw` is safe, because `select` returned a copy. Only `update` changes the datastore.
Fields that are missing from the new object are removed.

### Plain JSON only

The connector stores what JSON can express: objects, arrays, strings, finite numbers, `true`, `false` and `null`.

- Write times as strings, e.g. `new Date().toISOString()`, never as `Date` objects.
- Leave out a field that has no value instead of setting it to `undefined`.
  This matters when you build an object from optional request fields ([section 5](#5-changing-the-runningds) shows how).

Anything else is rejected with `InvalidObjectError`, rather than silently dropped or converted.

## 5. Changing the RunningDS

The RunningDS is never written directly.
All 20 services and functions that change it (createServer, addDevicesToDeviceGroup, p1CreateDevices and the others) follow the same steps in their spec diagrams:

1. Lock the `RunningDS`, then the `CandidateDS`.
2. Overwrite the `CandidateDS` with the `RunningDS`.
3. Make the change in the `CandidateDS`.
4. Call the p1ValidationManager. If the validation fails, unlock both and answer 462.
5. Overwrite the `RunningDS` with the `CandidateDS`.
6. Unlock the `CandidateDS`, then the `RunningDS`.

This is createServer in code:

```javascript
async function createServer(body) {
  const connector = await DatastoreConnector.getInstance();

  // Build the object from the fields that are present; undefined is not allowed
  const server = { label: body['server-label'] };
  for (const field of ['user-name', 'password', 'ssh-key']) {
    if (body[field] !== undefined) {
      server[field] = body[field];
    }
  }

  const runningLock = await connector.acquireLock(DatastoreName.Running);
  try {
    const candidateLock = await connector.acquireLock(DatastoreName.Candidate);
    try {
      await connector.copyDatastore(DatastoreName.Running, DatastoreName.Candidate, runningLock, candidateLock);

      const created = await connector.insert(
        DatastoreName.Candidate, StorageObjectType.Server, server.label, server, candidateLock);
      if (!created) {
        return { code: 409 };
      }

      // p1ValidationManager with triggerFunction 'createServer'
      const validation = await validate('createServer');
      if (validation.result === 'failed') {
        return { code: 462, message: validation.reason };
      }

      await connector.copyDatastore(DatastoreName.Candidate, DatastoreName.Running, candidateLock, runningLock);
      return { code: 204 };
    } finally {
      await connector.releaseLock(candidateLock);
    }
  } finally {
    await connector.releaseLock(runningLock);
  }
}
```

**Release locks with `try` / `finally`.** Each lock gets its own `try` right after it is acquired.
Every lock is then released exactly once, whether the code returns, throws, or fails to acquire the second lock.
Do not release locks by hand in the error branches.

**Lock in the order of the spec: `RunningDS` first, then `CandidateDS`.**
`acquireLock` does not wait. If another change holds the lock, it rejects at once with `DatastoreLockedError`.
The service specs do not define yet what to answer in that case.

**Pass the lock IDs.** While a datastore is locked, every write to it needs the ID of its lock, and `copyDatastore` needs both.
`copyDatastore(source, target, sourceLockId, targetLockId)` takes the source's lock ID first, so the copy back to the `RunningDS` passes `candidateLock, runningLock`.
A lock ID used after `releaseLock`, or for a datastore that is not locked, is rejected with `InvalidLockError`.

**Validation functions only read.** They read the `CandidateDS` with `select`, which needs no lock ID.

**Check again under the lock.** The spec checks first whether the server exists in the `RunningDS`, before it locks anything.
You can keep that check, so that a duplicate is answered with 409 without locking.
Still check the result of `insert`, because another request can create the same server between that check and the lock.

**A failed change leaves the `CandidateDS` half changed.** That is harmless: the next change overwrites the `CandidateDS` with the `RunningDS` first.
A lock is not a transaction, and writes are not rolled back.

**Keep the locked part short.** While it runs, every other change of the `RunningDS` fails.

## 6. Writing the DomainController and the OperationalDS

No spec diagram locks these datastores. Write to them directly, without a lock ID.
For example, recording an error in the historical error list:

```javascript
const error = {
  'errored-function': 'p1MeasureDomain',
  'error-message': 'general processing error',
  timestamp: new Date().toISOString()
};
await connector.insert(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError,
  getObjectId(DatastoreName.DomainController, DomainControllerObjectType.HistoricalError, error), error);
```

**Do not lock them unless the team agrees to.** A lock does not make the other writers wait.
Instead, every write without the lock ID fails at once with `DatastoreLockedError`: error records, pulser updates, measurement results.

**Changes can get lost.** Reading and writing back an object (section 4) is not atomic, because other requests run at every `await`.
Suppose two updateDeviceModel requests change the parameters of p1MeasureHw at the same time.
Both read the same object, and the second `update` overwrites the first one's change.
How to prevent this is not decided yet. Keep it in mind for objects that several requests change.

## 7. Handling errors

`false` only ever means that the ID did (`insert`) or did not (`update`, `delete`) exist. Everything else rejects with an error.
All errors extend `DatastoreConnectorError`, and every class is exported, so you can check them with `instanceof`:

```javascript
const { DatastoreLockedError } = require('@openbackhaul/datastore-connector');

try {
  await createServer(body);
} catch (error) {
  if (error instanceof DatastoreLockedError) {
    // another change is running
  }
  throw error;
}
```

| Error | Usual cause |
|---|---|
| `DatastoreLockedError` | Another change holds the lock (`acquireLock`), or a write without lock ID hit a locked datastore |
| `InvalidLockError` | A lock ID was used after `releaseLock`, for the wrong datastore, or for a datastore that is not locked |
| `InvalidObjectError` | `undefined`, a `Date` or the like in the object, or key fields that do not match the ID |
| `InvalidObjectIdError` | An empty ID, e.g. from an empty request field |
| `InvalidQueryError` | A malformed WHERE clause, e.g. `{ name: 'x' }` instead of `{ name: { eq: 'x' } }` |
| `InvalidDatastoreError`, `InvalidObjectTypeError` | A typo, or an object type of another datastore |
| `NotInitializedError` | `getInstance()` ran before the bootstrap, or a second copy of the package is installed |
| `PersistenceError` | The storage refused the write, which was not made. It cannot occur until the datastores are saved |

Apart from `DatastoreLockedError` and `PersistenceError`, these errors point to a bug, or to request data that should have been checked earlier.

## 8. Testing code that uses the connector

Jest loads the modules again for every test file, so each test file has its own connector.
Create it with test data before the tests:

```javascript
const { DatastoreConnector } = require('@openbackhaul/datastore-connector');
const { run } = require('./P1CountDevices'); // the function under test

function emptyStorage() {
  return { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] };
}

function loadTestDatastores() {
  return {
    DomainController: {
      'es-address': [], 'historical-error-list': [], 'function': [], 'validation-sequence': [],
      'pulser': [], 'to-do-code': [], 'to-do': []
    },
    RunningDS: { ...emptyStorage(), device: [{ 'mount-name': 'radio-001', 'device-model': 'AGS20' }] },
    CandidateDS: emptyStorage(),
    OperationalDS: emptyStorage()
  };
}

beforeAll(async () => {
  await DatastoreConnector.getInstance(loadTestDatastores);
});

test('counts the devices', async () => {
  expect(await run()).toBe(1);
});
```

The data then carries over from one test to the next in the same file.
To start every test from the test data, reset the modules and require the connector **and the code under test** again:

```javascript
let DatastoreConnector;
let run;

beforeEach(async () => {
  jest.resetModules();
  ({ DatastoreConnector } = require('@openbackhaul/datastore-connector'));
  ({ run } = require('./P1CountDevices'));
  await DatastoreConnector.getInstance(loadTestDatastores);
});
```

If the code under test is not required again, it keeps using the previous copy of the connector.

[`spec/InformationStructure/initialData/domain-controller.json`](../../../spec/InformationStructure/initialData/domain-controller.json) contains realistic data.
The loader in [section 2](#in-the-bootstrap) shows how to turn it into the four datastores.

## 9. Checklist

- Only the bootstrap passes a loader to `getInstance`. Everything else calls `getInstance()` when it runs.
- Function packages list the connector under `peerDependencies`.
- Read single objects with `eq` on their key fields, and compare timestamps as dates.
- Prefer `in` to an `or` of `eq` conditions, and one `select` with `in` to one `select` per object.
- Leave a condition out when its value is `undefined`; an `undefined` operand is rejected.
- `update` gets the complete object.
- Get object IDs from `getObjectId` instead of joining key fields by hand.
- Objects contain plain JSON: no `undefined`, no `Date`.
- Changes of the `RunningDS` go through the `CandidateDS`: lock RunningDS, then CandidateDS, and release each lock in a `finally`.
- Pass each lock ID to the writes on its datastore. `copyDatastore` takes the source's lock ID first.
- Do not lock the `DomainController` or the `OperationalDS`.
- The data is lost at a restart, and each process has its own data. Do not run several FirmWareManager processes.
