// The environment that makes `stainlex build`'s Python and Go checks (F35, M18 tasks 1350 and 1351) run
// offline on the seeded caches, so a spec, an e2e suite or a CI tool that drives `build` for Python or Go
// runs the real checks without the network (P8; maintainer ruling on task 1350, concern 4). Users are
// unaffected: their first build installs online (H-17, H-18).
//
// Without the seeds (`pnpm seed:python`, `seed:pyright`, `seed:go` never run), nothing reaches the network
// either: uv fails offline, the pyright variable names a missing file, and each target is written "not
// checked" with its Warning.

import { resolvePyrightEntry } from '../seed-pyright.mjs';
import { planPythonSeed } from '../seed-python-wheelhouse.mjs';
import { resolveGoEnvironment } from './go-environment.mjs';
import { resolvePythonEnvironment } from './python-environment.mjs';

/**
 * Resolves the seeded, offline check environment.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @returns {Readonly<Record<string, string>>} the variables:
 *   - uv's, so the Python check environment is created on a seeded interpreter and installed from the seeded
 *     wheelhouse with no index and no download, as the M7 publish flow sets them;
 *   - `STAINLEX_TOOLCHAIN_PYRIGHT`, the seeded npm pyright, so stainlex never installs one with npm;
 *   - Go's offline module environment and `GOTOOLCHAIN=local`, without its `GOFLAGS`: the check commands set
 *     `GOFLAGS=-mod=readonly` themselves.
 */
export function resolveSeededCheckEnvironment(repositoryRoot) {
  const goEnvironment = Object.fromEntries(
    Object.entries(resolveGoEnvironment(repositoryRoot)).filter(([name]) => name !== 'GOFLAGS'),
  );
  return {
    ...resolvePythonEnvironment(repositoryRoot),
    UV_OFFLINE: '1',
    UV_NO_INDEX: '1',
    UV_FIND_LINKS: planPythonSeed(repositoryRoot, repositoryRoot).wheelhouseDirectory,
    UV_PYTHON_DOWNLOADS: 'never',
    STAINLEX_TOOLCHAIN_PYRIGHT: resolvePyrightEntry(repositoryRoot),
    ...goEnvironment,
    GOTOOLCHAIN: 'local',
  };
}
