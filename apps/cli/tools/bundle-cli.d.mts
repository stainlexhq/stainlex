import type { Metafile } from 'esbuild';

/**
 * Bundles the CLI into `<outDirectory>/dist/stainlex.mjs`, leaving `externals` out of the bundle, and
 * ships its assets beside it (release 0.1, R1.1).
 *
 * @returns which file of the CLI's bundle loads which.
 * @throws Error when esbuild fails or an asset is missing.
 */
export function buildCliBundle(
  outDirectory: string,
  externals: readonly string[],
): Promise<Metafile>;
