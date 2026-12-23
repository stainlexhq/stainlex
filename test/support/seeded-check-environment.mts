/**
 * Test support (not shipped): sets the seeded, offline check environment (`tools/lib/seeded-check-environment.mjs`,
 * M18 task 1350) on a spec that drives `build` for Python or Go in its own process, so its checks run for real
 * without the network (P8). The e2e suites pass the same variables to each CLI child (`e2e-support.ts`).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { vi } from 'vitest';

import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';

/** The repository root, where `.cache/` holds the seeds. */
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Stubs the seeded check environment on this spec file's process, with `STAINLEX_CACHE_DIR` in a fresh temp folder so
 * no spec writes a check environment into the developer's own cache (release 0.1, D-6); the spec's
 * `vi.unstubAllEnvs()` undoes it, so no later file in the same worker (a `uv publish` to a local fake index, for one)
 * runs with uv offline. A core the spec creates after this call reads that cache directory.
 */
export function stubSeededCheckEnvironment(): void {
  for (const [name, value] of Object.entries(resolveSeededCheckEnvironment(repositoryRoot))) {
    vi.stubEnv(name, value);
  }
  vi.stubEnv('STAINLEX_CACHE_DIR', mkdtempSync(join(tmpdir(), 'stainlex-spec-cache-')));
}
