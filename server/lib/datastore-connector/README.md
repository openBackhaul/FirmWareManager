# @openbackhaul/datastore-connector

Storage-independent access to the four datastores of the FirmWareManager: `DomainController`, `RunningDS`, `CandidateDS` and `OperationalDS`.
The connector holds them in RAM, one instance per process, and offers querying, writing, copying and exclusive write locks.

**The datastores are RAM-only so far.** Nothing is written to a storage and nothing survives a restart, see [Open points](#open-points).

This README is the reference. To learn how services and functions use the connector, read the [guide](GUIDE.md) first.

## Usage

```javascript
const { DatastoreConnector, DatastoreName, StorageObjectType } = require('@openbackhaul/datastore-connector');

// Application bootstrap: the first call passes the loader and has to finish before the services start
const connector = await DatastoreConnector.getInstance(loadInitialDatastores);

// Anywhere else
const sameConnector = await DatastoreConnector.getInstance();
const devices = await sameConnector.select(DatastoreName.Running, StorageObjectType.Device, {
  'device-model': { eq: 'AGS20' }
});
```

`import { DatastoreConnector } from '@openbackhaul/datastore-connector'` works as well.
The implementation is CommonJS and the ES module entry point re-exports it, so both styles share the same instance.

Importing the package does nothing; the datastores exist after the first `getInstance(loader)` has resolved.
Calls made while the loader is running wait for it. Later calls ignore their argument.
If the loader fails or returns invalid data, this and every later `getInstance()` rejects with that error; there is no retry.

The singleton is local to one process. Cluster workers, worker threads and replicas each get their own datastores and locks.

## Initial datastores

The loader returns, directly or as a promise, one snapshot per datastore.
A snapshot holds one array per object type, named like the object type; all arrays are required, empty ones included.

```javascript
async function loadInitialDatastores() {
  return {
    DomainController: {
      'es-address': [], 'historical-error-list': [], 'function': [], 'validation-sequence': [],
      'pulser': [], 'to-do-code': [], 'to-do': []
    },
    RunningDS: { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] },
    CandidateDS: { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] },
    OperationalDS: { 'server': [], 'firmware-resource': [], 'device-group': [], 'device': [], 'device-model': [] }
  };
}
```

This is the shape of the `domain-controller` object and of its `network-control-domain` entries, so those can be passed as they are.
Their other properties (`network-control-domain`, `storage`, `last-measurement-time`) are ignored: the connector neither keeps nor exposes them.

The connector copies the snapshots and rejects with `DatastoreValidationError` if a datastore or an array is missing, an entry is not a JSON object, its key fields are missing, or two entries have the same ID.
It does not check the other attributes against the data model.

## Object types and IDs

The object ID is the value of the key field. With several key fields the values are joined by a comma, like the references in the data model (`HuaweiFirmware,1.2.3`).
IDs are unique per datastore and object type.

| Datastore | Enumeration | Object type | Key fields |
|---|---|---|---|
| `DomainController` | `DomainControllerObjectType` | `es-address` | `es-name` |
| | | `historical-error-list` | `errored-function`, `error-message`, `timestamp` |
| | | `function` | `name` |
| | | `validation-sequence` | `trigger-function` |
| | | `pulser` | `target-function` |
| | | `to-do-code` | `to-do-code` (a number; the ID is its string, e.g. `'600'`) |
| | | `to-do` | `affected-device` |
| `RunningDS`, `CandidateDS`, `OperationalDS` | `StorageObjectType` | `server` | `label` |
| | | `firmware-resource` | `name`, `version` |
| | | `device-group` | `label` |
| | | `device` | `mount-name` |
| | | `device-model` | `name` |

The data model defines no key for historical errors, so the complete entry is its ID.
Two identical entries are therefore the same object, and the second `insert` returns `false`.

`getObjectId(datastore, objectType, object)` returns the ID the connector gives an object, or `undefined` if the object is not a JSON object or a key field is missing or invalid.
It is synchronous, needs no connector instance, and throws `InvalidDatastoreError` or `InvalidObjectTypeError` like the methods.
Use it instead of joining the key fields yourself, so that callers follow when the key fields change.

Nested lists such as the parameters of a function are part of their object and are changed by updating it.

## Methods

All methods are asynchronous.

| Method | Result |
|---|---|
| `select(datastore, objectType, where)` | Matching objects in insertion order, `[]` if there are none |
| `insert(datastore, objectType, objectId, object, [lockId])` | `false` if the ID already exists |
| `update(datastore, objectType, objectId, object, [lockId])` | `false` if the ID does not exist |
| `delete(datastore, objectType, objectId, [lockId])` | `false` if the ID does not exist |
| `pushErrorLog(erroredFunction, errorMessage, [lockId])` | `false` if an identical entry exists |
| `copyDatastore(sourceDatastore, targetDatastore, [sourceLockId], [targetLockId])` | `true` |
| `acquireLock(datastore)` | Lock ID |
| `releaseLock(lockId)` | `true` |

- `select` returns deep copies, `insert` and `update` store a deep copy. Changing an object afterwards has no effect on the datastore.
- `update` replaces the complete object. Fields that are not in the new object are gone.
- The key fields of an inserted or updated object must be present and agree with `objectId`, so an object cannot be renamed.
- Objects must be plain JSON. A property that is `undefined`, a `Date`, `NaN` and the like are rejected with `InvalidObjectError` instead of being dropped or converted.
- `pushErrorLog` appends `{ 'errored-function', 'error-message', timestamp }` to the `historical-error-list` of the `DomainController`, with the current time as timestamp (`toISOString()`). If it fails, it prints the function, the message and the error with `console.error` before it throws the error. An identical entry can only exist if the same function reports the same message twice in one millisecond. The list is not shortened; that is the job of p1TrimHistoricalErrorList.
- `copyDatastore` replaces all objects of the target by copies of the objects of the source. It is supported between `RunningDS`, `CandidateDS` and `OperationalDS` in every direction. A copy to the same datastore, or from or to the `DomainController`, is rejected with `UnsupportedCopyError`.

Everything else than "the ID exists / does not exist" is reported by an error. All errors extend `DatastoreConnectorError`:

| Error | Reason |
|---|---|
| `NotInitializedError` | `getInstance()` without loader before the initialization |
| `DatastoreValidationError` | Invalid initial snapshots |
| `InvalidDatastoreError` | Not a `DatastoreName` value |
| `InvalidObjectTypeError` | The object type does not belong to the datastore |
| `InvalidObjectIdError` | The ID is not a non-empty string |
| `InvalidObjectError` | Not a JSON object, key fields disagreeing with the ID, or an empty function or message for `pushErrorLog` |
| `InvalidQueryError` | Malformed WHERE clause |
| `DatastoreLockedError` | The datastore is locked and the lock ID is missing, or the lock is already held |
| `InvalidLockError` | Unknown or foreign lock ID, or a lock ID for an unlocked datastore |
| `UnsupportedCopyError` | Unsupported source/target pair |
| `PersistenceError` | The storage refused the write (cannot occur while the datastores are RAM-only) |

## WHERE clause

The guide has [a complete table of the operators](GUIDE.md#the-where-clause) and [examples of `select`](GUIDE.md#examples).

```javascript
{
  'is-activated': { eq: true },                      // fields of one expression are combined with AND
  'period-length': { gte: 487, lt: 11093 },          // so are operators on one field
  or: [
    { 'target-function': { in: ['p1MeasureDomain', 'p1CreateDevices'] } },
    { not: { 'ending-time': { exists: true } } }
  ]
}
```

| Operator | Matches if the field |
|---|---|
| `eq`, `ne` | equals / does not equal the value |
| `gt`, `gte`, `lt`, `lte` | is greater / less than the value |
| `in`, `notIn` | equals one / none of the values in the array |
| `contains` | is a string containing the value as substring, or an array containing it as element |
| `exists` | is present (`true`) or absent (`false`); a field holding `null` is present |
| `and`, `or` | array of expressions that all / at least one match |
| `not` | expression that does not match |

- `{}` matches every object.
- Values are compared strictly: `487` is not `'487'`. Arrays and objects are equal if their content is equal, so `{ approval: { eq: [] } }` finds the objects with an empty list.
- Ordered comparisons work between two numbers or between two strings (by character code). Timestamps are compared as strings, which only orders them correctly if they share format and time zone.
- A missing field matches no positive operator. `ne`, `notIn` and `not` are the exact negations, so they match a missing field. `{ field: { eq: null } }` matches an explicit `null` only.
- `a.b` addresses a nested field and `list.0` the first element of an array. There is no search across the elements of an array other than `contains`.
- `and: []` is true, `or: []` and `in: []` are false.
- `and`, `or` and `not` are reserved: a top-level field with such a name cannot be queried.
- Unknown operators and malformed operands are rejected with `InvalidQueryError`, also if the datastore is empty. A value in place of an operator object, like `{ name: 'x' }`, is malformed.

Conditions with `eq` or `in` on the key fields are answered from the index by ID.
Secondary indexes exist for `function.task`, `firmware-resource.name`, `firmware-resource.server`, `device-group.device-model` and `device.device-model`.
Indexes only affect the speed, never the result or its order.

## Locking

`acquireLock` gives exclusive write access to one datastore until `releaseLock`. It fails immediately with `DatastoreLockedError` if the datastore is locked.

| Datastore | Lock ID passed to the write | Result |
|---|---|---|
| unlocked | no | executed |
| unlocked | yes | `InvalidLockError` |
| locked | no | `DatastoreLockedError` |
| locked | the ID of its lock | executed |
| locked | any other | `InvalidLockError` |

- The rules apply to `insert`, `update`, `delete` and to both datastores of `copyDatastore`.
- `select` needs no lock ID and reads a locked datastore. It sees every completed write, never a half-applied one.
- A lock is not a transaction: completed writes are not rolled back if a later one fails.
- `undefined` and `null` both mean that no lock ID is passed.
- Locks do not expire. Release them in a `finally` block.

```javascript
const lockId = await connector.acquireLock(DatastoreName.Running);
try {
  await connector.update(DatastoreName.Running, StorageObjectType.DeviceModel, model.name, model, lockId);
} finally {
  await connector.releaseLock(lockId);
}
```

## Open points

These follow from points the API specification leaves to be agreed. They are assumptions of this implementation, not agreements.

- **Persistence**: none. `src/internal/persistenceManager.js` is called before every write becomes visible and can cancel it, but it stores nothing. The storage, its acknowledgement rules and the recovery at startup have to be defined first.
- **Lock expiry and recovery**: none. A lock whose owner never releases it stays until the process ends.
- **Several processes**: not supported; datastores and locks are not shared.
- **Datastore attributes**: `last-measurement-time` and the `network-control-domain` list of the DomainController are not object types, so the API cannot address them and the connector does not hold them.
- **Copies involving the DomainController**: rejected until the mapping is agreed.
- **ID of historical errors**: derived from the complete entry, because the data model has no key for them.
- **Attribute validation**: only the key fields are checked. Required attributes, enumerations and patterns of the data model are not.

The object types, key fields, indexed fields and supported copies are declared in `src/internal/dataModel.js`.

## Development

```bash
npm test          # in this directory, or: npm test -w @openbackhaul/datastore-connector in server/
```

The tests use the Node.js test runner and need no dependencies. Node.js 18 or later is required; the tests were run on 20 and 23.

```text
src/
├── index.js                # public exports (CommonJS)
├── index.mjs               # the same exports for ES modules
├── DatastoreConnector.js   # singleton and public API
├── constants.js            # datastore and object type enumerations
├── errors.js               # error classes
└── internal/
    ├── dataModel.js            # object types, key fields, indexes, supported copies
    ├── datastoreManager.js     # the four datastores and the operations on them
    ├── queryEngine.js          # WHERE clause
    ├── indexManager.js         # objects of one type with primary and secondary indexes
    ├── lockManager.js          # write locks
    ├── persistenceManager.js   # hook for the storage
    └── json.js                 # copying and comparing JSON values
```

Only the exports of `src/index.js` are public. The `exports` map of `package.json` blocks imports of other files through the package name.
