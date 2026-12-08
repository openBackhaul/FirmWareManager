'use strict';

const pino = require('pino');
// const path = require('path');

let logger;

function createLogger() {
  // configuration for pino with pretty console output
  const transports = pino.transport({
    targets: [
      {
        level: 'info',
        target: 'pino-pretty',
        options: { colorize: true }
      },
      // the log folder is taken from the working directory, the server folder when started with npm start
      // {
      //   level: 'warn',
      //   target: 'pino-roll',
      //   options: { file: path.join(process.cwd(), 'logs', 'FirmWareManager'), extension: '.log', mkdir: true,
      //     frequency: 'daily', dateFormat: 'yyyy-MM-dd', size: "1m", "limit": 50, "limit.count": 10 }
      // }
    ]
  });

  // create pino logger instance
  return pino({ level: 'info' }, transports);
}

/**
 * Returns the logger of the application. It is created at the first call and shared by
 * every service and function afterwards, so that there is a single pino transport.
 *
 * @returns {import('pino').Logger}
 */
function getLogger() {
  if (!logger) {
    logger = createLogger();
  }
  return logger;
}

module.exports = { getLogger };
