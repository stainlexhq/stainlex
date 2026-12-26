/** Astro's own command line, in the folder of its package. */
export const astroScriptPath = 'astro/bin/astro.mjs';

/**
 * The arguments that start Astro's dev server.
 *
 * @remarks
 * - `--host localhost` keeps the site on this machine, whatever the user's config says.
 * - `--ignore-lock` keeps the server in the foreground: Astro moves itself to the background when an AI
 *   agent runs it, and stopping stainlex would then leave it running.
 */
export const astroDevArguments: readonly string[] = ['dev', '--host', 'localhost', '--ignore-lock'];

/** Turns Astro's usage data off (P8). */
export const astroDevEnvironment: Readonly<Record<string, string>> = {
  ASTRO_TELEMETRY_DISABLED: '1',
};
