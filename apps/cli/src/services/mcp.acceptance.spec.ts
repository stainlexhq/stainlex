import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  runEgressControl,
  startEgressSentinel,
} from '../../../../test/support/egress-sentinel.mts';
import type { IEgressSentinel } from '../../../../test/support/interfaces/i-egress-sentinel.js';
import {
  gitRemoteHost,
  goProxyHost,
  prepareEveryTargetWorkspace,
  preparePartialClone,
  routeToolsThroughSentinel,
  runGitEgressControl,
  runGoEgressControl,
} from './mcp-acceptance.spec-support.js';

/** Real toolchains, on a machine other lanes load. */
const runTimeoutMs = 600_000;

describe('stainlex mcp reaches no network below remote', { timeout: runTimeoutMs }, () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-mcp-acceptance-'));
  let sentinel: IEgressSentinel;

  beforeEach(async () => {
    sentinel = await startEgressSentinel();
    routeToolsThroughSentinel(sentinel, mkdtempSync(join(root, 'modules-')));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await sentinel.stop();
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  describe('the recorder sees what each kind of process asks for (the positive controls)', () => {
    it('records the positive-control request', async () => {
      const attempts = await runEgressControl(sentinel);

      expect(attempts.map((attempt) => attempt.source)).toEqual(
        expect.arrayContaining(['proxy', 'process']),
      );
    });

    it('records the blob git fetches for a partial clone', async () => {
      const source = prepareEveryTargetWorkspace(mkdtempSync(join(root, 'source-')));
      const clone = join(mkdtempSync(join(root, 'clone-')), 'workspace');
      const blob = preparePartialClone(source, clone, sentinel);
      expect(sentinel.attempts).toEqual([]);

      await runGitEgressControl(clone, blob);

      expect(sentinel.attempts.map(({ target }) => target)).toContainEqual(
        expect.stringContaining(gitRemoteHost),
      );
    });

    it('records the module Go downloads', async () => {
      await runGoEgressControl(join(root, 'go-control'));

      expect(sentinel.attempts).toContainEqual({ source: 'proxy', target: `${goProxyHost}:443` });
    });
  });
});
