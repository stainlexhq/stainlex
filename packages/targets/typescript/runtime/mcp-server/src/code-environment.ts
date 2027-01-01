import { writeFileSync } from 'node:fs';

import { openVariables } from './code-settings';
import { toProcessLine } from './code-tool-types';

// The very first thing the program does: the server watches the memory of this process, and sends the code only then.
// Deno may have been started through another program, so the server does not know the number itself.
writeFileSync(1, toProcessLine(process.pid));

/**
 * Gives the program in the sandbox an environment of only the variables it may read. Deno throws for any other, and
 * TypeScript asks for a dozen of its own as it loads.
 */
Object.defineProperty(process, 'env', {
  value: Object.fromEntries(
    openVariables.flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  ),
});
