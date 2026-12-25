import { fileURLToPath } from 'node:url';

import type { IConformanceDirectories } from '../interfaces/i-conformance-directories.js';

/**
 * The conformance package's data directories and the repository they sit in, as operating-system
 * paths.
 *
 * @remarks
 * Each is resolved from this file's own URL. This file sits two levels below the package root in both
 * `src/constants/` and `dist/constants/`, so source and build agree. None of the directories is under
 * `src/`, so the placement checker never scans them.
 */

/** `packages/conformance/scenarios/`: one `<row>/<id>.yml` per scenario. */
export const scenariosDirectory = fileURLToPath(new URL('../../scenarios/', import.meta.url));

/**
 * `packages/conformance/fixtures/`: one `<name>/` per fixture, each holding `stainless.yml`. The
 * fixtures keep their Stainless evidence names; the runner stages a copy as `stainlex.yml` with a
 * `.stainlex/workspace.json` (M19 design §2.3).
 */
export const fixturesDirectory = fileURLToPath(new URL('../../fixtures/', import.meta.url));

/** The config file at the root of every fixture, `fixtures/<name>/stainless.yml`. */
export const fixtureConfigName = 'stainless.yml';

/**
 * `packages/conformance/.fixtures/`: the git-ignored SDKs built from the fixtures (D78), for in-process
 * callers that pass no directories. The CLI builds under its cache directory instead (release 0.1, D-6).
 */
export const builtFixturesDirectory = fileURLToPath(new URL('../../.fixtures/', import.meta.url));

/** The repository root, which every path in a scenario error is written relative to. */
export const repositoryDirectory = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * The package's own scenarios, fixtures and built fixtures, which every run uses unless the
 * composition root is given others (F20 acceptance 5).
 */
export const defaultConformanceDirectories: IConformanceDirectories = {
  scenariosDirectory,
  fixturesDirectory,
  builtFixturesDirectory,
};
