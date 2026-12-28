import { openVariables } from './code-settings';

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
