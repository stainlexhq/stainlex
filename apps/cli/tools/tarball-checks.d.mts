/** One regular file of a packed tarball. */
export interface ITarballEntry {
  /** Its path in the archive, under `package/`, with `/` separators. */
  readonly path: string;
  /** Its bytes. */
  readonly content: Buffer;
}

/** The packed CLI tarball's size budget in bytes (decision D-17). */
export const cliTarballBudgetBytes: number;

/** Reads every regular file of a gzipped tar, as `npm pack` writes it, in archive order. */
export function readTarball(tarballPath: string): readonly ITarballEntry[];

/** Finds `src/`, specs, `.env*`, `.cache`, `.fixtures` and fixtures outside the shipped set. */
export function findStrayFiles(entries: readonly ITarballEntry[]): readonly string[];

/** Finds the embedded fonts' OFL texts and NOTICE the tarball lacks (F48, task 1218). */
export function findMissingFontLicences(entries: readonly ITarballEntry[]): readonly string[];

/** Finds secret-shaped strings in the tarball's text files. */
export function findSecrets(entries: readonly ITarballEntry[]): readonly string[];

/**
 * Finds hosted-Stainless names (decision D-10): any outside the bundle, and any in the bundle beyond what
 * the detection constant contributes.
 */
export function findHostedNames(entries: readonly ITarballEntry[]): readonly string[];

/** Runs every check on a packed tarball; the problems, empty when it may ship. */
export function checkTarball(tarballPath: string): readonly string[];
