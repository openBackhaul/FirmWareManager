# @openbackhaul/logging-service

The logger of the application. Every service and function gets the same logger instance.

## Setup

**Service:** nothing to do. The server package already depends on it.

**Function:** add it to the function's `package.json`, then run `npm install` in `server/`:

```json
"peerDependencies": {
  "@openbackhaul/logging-service": "^0.1.0"
}
```

## Usage

```js
const logger = require('@openbackhaul/logging-service').getLogger();

logger.info('Server listening on port %d', 4036);
logger.warn('p1ManageFirmware has already been started');
logger.error(`p1ManageFirmware stopped: ${error}`);
```

- Levels: `trace`, `debug`, `info`, `warn`, `error`, `fatal`. Only `info` and above are written, to the console.
- Messages accept `%s`, `%d` and `%o` placeholders, or template strings.
- Always require it by package name, never by a relative path.
