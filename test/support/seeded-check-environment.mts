/**
 * Test support (not shipped): sets the seeded, offline check environment (`tools/lib/seeded-check-environment.mjs`,
 * M18 task 1350) on a spec that drives `build` for Python or Go in its own process, so its checks run for real
 * without the network (P8). The e2e suites pass the same variables to each CLI child (`e2e-support.ts`).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, vi } from 'vitest';

import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';

/** The repository root, where `.cache/` holds the seeds. */
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Registers, on the calling `describe` (or file), the seeded check environment for its tests: a `beforeAll` stubs
 * the seeded variables and `STAINLEX_CACHE_DIR` on one temp folder, and an `afterAll` unstubs every variable and
 * deletes that folder.
 *
 * @remarks
 * - One cache per file, shared by every test in it: the first Python build installs its check environment there
 *   from the seeded wheelhouse (seconds, with bytecode compiled at install), and every later build of the same SDK
 *   reuses it. No spec writes into the developer's own cache (release 0.1, D-6), and a run leaves nothing behind.
 * - `vi.unstubAllEnvs()` in the `afterAll` also means no later file in the same worker (a `uv publish` to a local
 *   fake index, for one) runs with uv offline.
 * - Call it before any `beforeAll` that creates a core: hooks run in the order they are registered, so that core
 *   reads the stubbed cache directory.
 */
export function useSeededCheckEnvironment(): void {
  let cacheDirectory = '';

  beforeAll(() => {
    for (const [name, value] of Object.entries(resolveSeededCheckEnvironment(repositoryRoot))) {
      vi.stubEnv(name, value);
    }
    cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-spec-cache-'));
    vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(cacheDirectory, { recursive: true, force: true });
  });
}
