import type * as nodeFs from 'node:fs';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { WorkspaceFileWriterService } from './workspace-file-writer.service.js';

/** The file system faults the spec makes the next matching write or remove raise. */
const faults = vi.hoisted(() => ({
  /** A write to a path ending in this writes half its text, then fails with `ENOSPC`. */
  truncatedWriteSuffix: null as string | null,
  /**
   * Once a truncated write has happened, a remove of a path containing this fails with `EBUSY`,
   * as an antivirus lock makes it.
   */
  lockedRemoveFragment: null as string | null,
  /** Whether the truncated write has happened. */
  hasTruncated: false,
}));

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof nodeFs>();
  /** Raises a Node system error with a code, as the file system does. */
  const raise = (code: string): never => {
    throw Object.assign(new Error(`${code}: simulated`), { code });
  };
  return {
    ...fs,
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>): void => {
      const [path, data, options] = args;
      const suffix = faults.truncatedWriteSuffix;
      if (suffix !== null && typeof path === 'string' && path.endsWith(suffix)) {
        fs.writeFileSync(path, typeof data === 'string' ? data.slice(0, 5) : '', options);
        faults.hasTruncated = true;
        raise('ENOSPC');
      }
      fs.writeFileSync(...args);
    },
    rmSync: (...args: Parameters<typeof fs.rmSync>): void => {
      const [path] = args;
      const fragment = faults.lockedRemoveFragment;
      const isLocked = faults.hasTruncated && fragment !== null;
      if (isLocked && typeof path === 'string' && path.includes(fragment)) {
        raise('EBUSY');
      }
      fs.rmSync(...args);
    },
  };
});

const { workspaceDiscoveryService } = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
);
const temporaryRoots: string[] = [];

/** A writer whose hard link is refused, as on FAT or exFAT, so it takes the direct-write fallback. */
const writerWithoutHardLinks = new WorkspaceFileWriterService(workspaceDiscoveryService, () => {
  throw Object.assign(new Error('ENOTSUP: link refused'), { code: 'ENOTSUP' });
});

/** A throwaway project with a config, which `workspace init` needs. */
function createProject(): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-workspace-fallback-'));
  temporaryRoots.push(root);
  writeFileSync(join(root, 'stainless.yml'), '');
  return root;
}

/** Runs `workspace init` in a directory and returns what it threw. */
function captureInitFailure(root: string): unknown {
  try {
    writerWithoutHardLinks.write({
      directory: root,
      specPaths: [],
      configPath: null,
      targetOutputPaths: [],
    });
  } catch (error) {
    return error;
  }
  return null;
}

afterEach(() => {
  faults.truncatedWriteSuffix = null;
  faults.lockedRemoveFragment = null;
  faults.hasTruncated = false;
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('WorkspaceFileWriterService faults during the write (review M3)', () => {
  it('removes a workspace.json the direct-write fallback left truncated, so the next init is not blocked (triage #7)', () => {
    const root = createProject();
    faults.truncatedWriteSuffix = 'workspace.json';

    const thrown = captureInitFailure(root);

    expect(thrown).toMatchObject({ code: 'ENOSPC' });
    expect(existsSync(join(root, '.stainlex', 'workspace.json'))).toBe(false);
  });

  it('removes workspace.json and the new .stainlex/ when the .gitignore write fails', () => {
    const root = createProject();
    faults.truncatedWriteSuffix = '.gitignore';

    const thrown = captureInitFailure(root);

    expect(thrown).toMatchObject({ code: 'ENOSPC' });
    expect(existsSync(join(root, '.stainlex'))).toBe(false);
  });

  it('reports the real failure when the temporary file cannot be removed afterwards (triage #8)', () => {
    const root = createProject();
    faults.truncatedWriteSuffix = 'workspace.json';
    faults.lockedRemoveFragment = '.tmp';

    const thrown = captureInitFailure(root);

    expect(thrown).toMatchObject({ code: 'ENOSPC' });
  });
});
