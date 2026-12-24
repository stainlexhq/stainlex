import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { EnvService } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { planPyrightSeed } from '../../tools/seed-pyright.mjs';
import { adoptionRegenerationFixtures } from '../parity/adoption-regeneration-fixtures.js';
import type { IAdoptionRegenerationFixture } from '../parity/interfaces/i-adoption-regeneration-fixture.js';
import { startEgressSentinel } from '../support/egress-sentinel.mts';
import type { IEgressAttempt, IEgressSentinel } from '../support/interfaces/i-egress-sentinel.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { assertLoopbackBaseUrl, startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { repositoryRoot, resolveSuiteScratchRoot } from './e2e-support.js';
import type { IM7AdoptedRelease, IM7Publication } from './interfaces/i-m7-releases-flow.js';
import {
  publishToGoProxyFake,
  publishToNpmFake,
  publishToPypiFake,
} from './m7-releases-flow-publish.js';
import { releaseAdoptedFixture, specChangePath } from './m7-releases-flow-support.js';
import { createCheckerVenv } from './python-typecheck-support.js';

/**
 * Success criterion 7 against the fakes, on adopted fixtures (M7 task 644): one fixture per registry
 * takes a spec change to its registry fake through the customer's CI, with the scripted GitHub API
 * (task 567) as the forge and M6's registry fakes (task 583) as the registries. Nothing is published
 * for real (P8). The last test asserts that no request beyond localhost was seen from the test
 * process or from the children that inherit the proxy environment (npm, uv, go); the isolated git
 * and checker children (local paths, a local bare mirror, tsc, pyright) are not watched.
 *
 * - **npm: hypeman-ts-22f83f9d**, the adopted TypeScript fixture (task 641's constructed layout), not
 *   M6's 597 dry-run fixture.
 * - **PyPI: lumaai-python-6360134a**, adopted under D109 with its release files re-pinned (isaacus-python
 *   is phase 3, D107).
 * - **Go: hypeman-go-0.21.0**, the adopted Go fixture (task 641's constructed layout, since task
 *   go-regens, 2026-12-06).
 *   For all three: `stainlex adopt --push`, the adoption PR's merge, the spec change (synthetic patch
 *   01: one new endpoint) through the action's `build` mode (`generated`, then `next`), the `release`
 *   mode's release PR on the push to `next`, its merge, the `release` mode on the merged PR (tag and
 *   release), then the publish step against the fake: for npm and PyPI the released tree's own
 *   generated publish script (`bin/publish-npm`, `bin/publish-pypi`, written by `IRegistryPublisher`)
 *   run by M6's harness; for Go, which publishes by tag (F39), the release tag of the released clone
 *   put into M6's Go proxy directory (`addGoModuleFromTag`, served over loopback HTTP by
 *   `startFakeGoProxy`) and resolved with the real `go mod download`.
 *
 * Determinism: every core run has a fixed clock, the changelog a fixed date, adopt a fixed
 * `--frozen-at`. UNCONFIRMED, and so not asserted: that GitHub, npm, PyPI and the Go proxy behave as
 * their fakes do.
 */
const scratchRoot = resolveSuiteScratchRoot('m7-releases-flow');

/** Three real adopts with full TypeScript, Python and Go builds, then the publish steps. */
const legTimeoutMs = 1_800_000;

/** The host the process-watch control names; its lookup is answered locally, never by DNS. */
const controlHost = 'egress-control.invalid';

/** hypeman-go's module path, from its pinned `go.mod`. */
const goModule = 'github.com/kernel/hypeman-go';

const npmFixture = findFixture('hypeman-ts-22f83f9d');
const pypiFixture = findFixture('lumaai-python-6360134a');
const goFixture = findFixture('hypeman-go-0.21.0');

/** Why the suite cannot run on this machine: the fetched pinned trees are missing. */
const missingCacheReason = [npmFixture, pypiFixture, goFixture].some(
  ({ pinnedTree }) =>
    !existsSync(join(repositoryRoot, pinnedTree, '.release-please-manifest.json')),
)
  ? 'the pinned trees are not fetched (pnpm reference:fetch)'
  : null;

describe.skipIf(missingCacheReason !== null)(
  `success criterion 7 against the fakes on adopted fixtures (M7 task 644)${missingCacheReason === null ? '' : ` [${missingCacheReason}]`}`,
  () => {
    let sentinel: IEgressSentinel;
    let controlAttempts: IEgressAttempt[] = [];
    let api: IScriptedGithubApi;
    const publications: IM7Publication[] = [];

    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      mkdirSync(scratchRoot, { recursive: true });
      sentinel = await startEgressSentinel();
      // Windows keeps one variable per name whatever its case: stubbing `http_proxy` after `HTTP_PROXY` would record
      // the first stub as the second's original, and `vi.unstubAllEnvs` would leave the stopped proxy behind for every
      // later spec in the fork. So each variable is stubbed once there.
      const stubbedVariables = new Set<string>();
      for (const [name, value] of Object.entries(sentinel.environment)) {
        const variable = process.platform === 'win32' ? name.toUpperCase() : name;
        if (!stubbedVariables.has(variable)) {
          stubbedVariables.add(variable);
          vi.stubEnv(name, value);
        }
      }
      controlAttempts = await runEgressControl(sentinel);
      sentinel.clear();
      api = await startScriptedGithubApi();
      assertLoopbackBaseUrl(api.origin);
      vi.stubEnv('GITHUB_API_URL', api.origin);
      vi.stubEnv('GITHUB_TOKEN', 'token');
      if (new EnvService().resolveProcessEnvironment().STAINLEX_TOOLCHAIN_PYRIGHT === undefined) {
        vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', planPyrightSeed(repositoryRoot).entryPath);
      }
    });

    afterAll(async () => {
      vi.unstubAllEnvs();
      await api.stop();
      await sentinel.stop();
    });

    describe(`npm: ${npmFixture.fixtureId} (adopted, constructed layout)`, () => {
      let release: IM7AdoptedRelease;
      let publication: IM7Publication;

      beforeAll(async () => {
        release = await releaseAdoptedFixture(join(scratchRoot, 'npm'), npmFixture, api);
        publication = await publishToNpmFake(release.releasedTree);
        publications.push(publication);
      }, legTimeoutMs);

      it('npm fake serves the new version', () => {
        expectReleased(release, '0.2.2', '0.3.0');
        expect(publication.exitCode, publication.output).toBe(0);
        expect(publication.name).toBe('@onkernel/hypeman');
        expect(publication.releasedVersion).toBe(release.version);
        expect(publication.served).toEqual([release.version]);
        expect(publication.changedFiles.length, specChangePath).toBeGreaterThan(0);
      });
    });

    describe(`PyPI: ${pypiFixture.fixtureId} (adopted under D109, constructed layout)`, () => {
      let release: IM7AdoptedRelease;
      let publication: IM7Publication;

      beforeAll(async () => {
        await stubCheckerVenv(join(scratchRoot, 'pypi-checker'), pypiFixture.checkerPythonMinor);
        stubSeededPythonChecks(join(scratchRoot, 'pypi-cache'));
        release = await releaseAdoptedFixture(join(scratchRoot, 'pypi'), pypiFixture, api);
        publication = await publishToPypiFake(release.releasedTree, join(scratchRoot, 'pypi'));
        publications.push(publication);
      }, legTimeoutMs);

      it('PyPI index lists the new file', () => {
        expectReleased(release, '1.18.2', '1.19.0');
        expect(publication.exitCode, publication.output).toBe(0);
        expect(publication.name).toBe('lumaai');
        expect(publication.releasedVersion).toBe(release.version);
        expect(publication.served).toEqual([
          `lumaai-${release.version}.tar.gz`,
          `lumaai-${release.version}-py3-none-any.whl`,
        ]);
        expect(publication.changedFiles.length, specChangePath).toBeGreaterThan(0);
      });
    });

    describe(`Go: ${goFixture.fixtureId} (adopted, constructed layout)`, () => {
      let release: IM7AdoptedRelease;
      let publication: IM7Publication;

      beforeAll(async () => {
        const root = join(scratchRoot, 'go');
        release = await releaseAdoptedFixture(root, goFixture, api);
        publication = await publishToGoProxyFake(release.releasedTree, `v${release.version}`, root);
        publications.push(publication);
      }, legTimeoutMs);

      it('GOPROXY resolves the released version', () => {
        expectReleased(release, '0.21.0', '0.22.0');
        expect(publication.exitCode, publication.output).toBe(0);
        expect(publication.name).toBe(goModule);
        expect(publication.served).toEqual([`${goModule}@v${release.version}`]);
        expect(publication.changedFiles.length, specChangePath).toBeGreaterThan(0);
      });
    });

    describe('egress', () => {
      it('sends no request beyond localhost', () => {
        // The control proves the proxy sees a child's request; each fake saw its leg's requests.
        expect(controlAttempts).toEqual([
          { source: 'proxy', target: 'example.invalid:443' },
          { source: 'process', target: controlHost },
          { source: 'process', target: '0.0.0.0' },
        ]);
        expect(sentinel.loopbackConnectionCount).toBeGreaterThan(0);
        expect(publications).toHaveLength(3);
        for (const publication of publications) {
          expect(publication.requestCount, publication.name).toBeGreaterThan(0);
        }
        expect(sentinel.attempts).toEqual([]);
      });
    });
  },
);

/**
 * Checks one adopted fixture's hand-offs from the spec change to the release tag.
 *
 * @param release - what the flow recorded.
 * @param adoptedVersion - the manifest's version at adoption.
 * @param version - the version the release PR must choose.
 */
function expectReleased(release: IM7AdoptedRelease, adoptedVersion: string, version: string): void {
  expect(release.adoptionExitCode).toBe(0);
  expect(release.adoptedVersion).toBe(adoptedVersion);
  // The `build` mode: `generated` takes the spec change, then `next` picks it.
  expect(release.buildError).toBeNull();
  expect(release.tipsAfter[0]).not.toBe(release.tipsBefore[0]);
  expect(release.tipsAfter[1]).not.toBe(release.tipsBefore[1]);
  expect(release.nextGeneratedTrailer).toBe(release.tipsAfter[0]);
  expect(release.changedFiles.length, specChangePath).toBeGreaterThan(0);
  // The release PR, its merge and the release.
  expect(release.releaseErrors).toEqual([null, null]);
  expect(release.releasePullTitle).toBe(`release: ${version}`);
  expect(release.tagCommit).toBe(release.mergeCommit);
  expect(release.releaseTags).toEqual([`v${version}`]);
}

/**
 * Finds a task 641 adoption fixture.
 *
 * @param fixtureId - the fixture.
 * @returns it.
 * @throws Error when the list holds no such fixture.
 */
function findFixture(fixtureId: string): IAdoptionRegenerationFixture {
  const fixture = adoptionRegenerationFixtures.find((each) => each.fixtureId === fixtureId);
  if (fixture === undefined) {
    throw new Error(`no adoption fixture ${fixtureId}`);
  }
  return fixture;
}

/**
 * The positive controls, which send nothing beyond this machine:
 * - the proxy: a child Node, told to use the proxy environment, fetches a `.invalid` host; the proxy
 *   records the `CONNECT` and refuses it;
 * - the process watch: a socket of this process names {@link controlHost}, whose lookup is answered
 *   locally with `0.0.0.0`, so the watch must record the non-loopback host and address; the connect
 *   fails on this machine (refused) and no DNS query is made.
 *
 * @param sentinel - the started sentinel, whose environment the process already carries.
 * @returns what the sentinel recorded.
 */
async function runEgressControl(sentinel: IEgressSentinel): Promise<IEgressAttempt[]> {
  const script = "fetch('https://example.invalid/').then(() => 0, () => process.exit(1))";
  await promisify(execFile)(process.execPath, ['-e', script], {
    env: new EnvService().resolveChildEnvironment({ NODE_USE_ENV_PROXY: '1' }),
  }).catch(() => null);
  const socket = connect({
    host: controlHost,
    port: 9,
    autoSelectFamily: false,
    lookup: (_host, _options, callback) => {
      callback(null, '0.0.0.0', 4);
    },
  });
  await new Promise<void>((resolve) => {
    socket.once('error', () => resolve());
    socket.once('connect', () => resolve());
  });
  socket.destroy();
  return [...sentinel.attempts];
}

/**
 * Stubs the Python part of the seeded check environment (M18 task 1350) and a scratch cache directory, so the
 * in-process `build` mode installs the Python check environment offline from the seeds, inside the suite's
 * scratch, instead of from PyPI, which the egress sentinel refuses. The Go variables are left out: the Go leg
 * resolves its module from the fake proxy.
 *
 * @param cacheDirectory - the `STAINLEX_CACHE_DIR` the check environment is installed under.
 */
function stubSeededPythonChecks(cacheDirectory: string): void {
  for (const [name, value] of Object.entries(resolveSeededCheckEnvironment(repositoryRoot))) {
    if (!name.startsWith('GO')) {
      vi.stubEnv(name, value);
    }
  }
  vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
}

/**
 * Puts an offline venv of the seeded wheelhouse first on `PATH`, so the merge vet's pyright resolves
 * the SDK's dependencies through it, as task 641's lumaai run does.
 *
 * @param directory - the venv's scratch directory, recreated.
 * @param pythonMinor - the venv's Python minor; `null` puts no venv on `PATH`.
 */
async function stubCheckerVenv(directory: string, pythonMinor: string | null): Promise<void> {
  if (pythonMinor === null) {
    return;
  }
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const python = await createCheckerVenv(directory, pythonMinor);
  const path = new EnvService().resolveProcessEnvironment().PATH ?? '';
  vi.stubEnv('PATH', `${dirname(python)}${delimiter}${path}`);
}
