import pino from 'pino';

import { createLineReader } from '../../src/log-redaction';
import { credentialNames } from '../../src/server-settings';

/**
 * Creates the Worker's logger, whose lines go to the Worker's log. Credentials are taken out as on Node.
 *
 * pino has no streams here: this is its build for browsers, which gives each line as an object.
 */
export function createLogger(): pino.Logger {
  const readLine = createLineReader(credentialNames);
  return pino({
    level: 'warn',
    browser: {
      write: (line: object) => {
        console.error(JSON.stringify(readLine(JSON.stringify(line))));
      },
    },
  });
}
