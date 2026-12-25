import { diagnosticCatalogue } from '@stainlex/diagnostics';

/**
 * The code the README block check raises for a block that does not type-check (F34, Gate TS-6).
 * Owned by F34, not F35, but raised only by a target's checks, so `lint` never reaches it either.
 */
export const readmeTypeCheckFailedCode = 'ReadmeExample/TypeCheckFailed';

/**
 * The code the snippet check raises for a generated snippet that does not type-check (F36, M8 task
 * 717). Owned by F36, raised only by a target's checks, so `lint` never reaches it either.
 */
export const snippetTypeCheckFailedCode = 'Snippet/TypeCheckFailed';

/**
 * The codes the target checks (F35: bootstrap, format, build, lint, test, link and the mock server,
 * plus F34's README block check and F36's snippet check) raise, which `lint` never reaches.
 *
 * @remarks
 * Read from the catalogue's `owner`, so a code added to F35 is covered with no edit here. A
 * `diagnostics.ignored` entry for one of them is not stale under `lint`: the check that would raise
 * it did not run.
 */
export const targetCheckCodes: readonly string[] = [
  ...diagnosticCatalogue
    .filter((definition) => definition.owner === 'F35')
    .map((definition) => definition.code),
  readmeTypeCheckFailedCode,
  snippetTypeCheckFailedCode,
];
