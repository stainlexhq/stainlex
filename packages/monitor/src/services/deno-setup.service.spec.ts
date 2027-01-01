import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ScriptedAction,
  type IScriptedResponse,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { denoPins } from '../constants/deno-pins.constant.js';
import {
  denoCacheArguments,
  denoCacheLayout,
  denoRegistryRecordName,
  denoSetupMarkerName,
} from '../constants/deno-setup.constant.js';
import type { IDenoPins } from '../interfaces/i-deno-pins.js';
import type { IDenoSetupEnvironment } from '../interfaces/i-deno-setup-environment.js';
import type { IDenoSetupRequest } from '../interfaces/i-deno-setup-request.js';
import { FakeClock } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { createScriptedServer } from '../test-support/scripted-server.spec-support.js';
import { DenoSetupService } from './deno-setup.service.js';
import { buildAsciiDenoZip, RecordingDenoCacheRunner } from './deno-setup.spec-support.js';
import { NodeHttpRequester } from './node.http-requester.js';

/** The pinned linux-x64 asset, which every case but the platform refusal downloads. */
const linuxAsset = 'deno-x86_64-unknown-linux-gnu.zip';

/** A registry no request reaches: `deno cache` is the fake runner. */
const fakeRegistry = 'http://127.0.0.1:4873/';

/** The checksum error Deno prints when a tarball differs from its locked integrity (spike 1110). */
const checksumStderr =
  'error: Tarball checksum did not match what was provided by npm registry for chai@4.3.8.';

describe('DenoSetupService (R2, task 1114)', () => {
  const scriptedServer = createScriptedServer();
  const zip = buildAsciiDenoZip('deno');
  const zipSha256 = createHash('sha256').update(zip).digest('hex');
  const pins: IDenoPins = {
    ...denoPins,
    platforms: denoPins.platforms.map((platform) => ({ ...platform, sha256: zipSha256 })),
  };
  const zipResponse: IScriptedResponse = {
    action: ScriptedAction.respond,
    status: 200,
    headers: { 'content-type': 'application/zip' },
    rawBody: zip.toString('ascii'),
  };
  let handle: IScriptedServerHandle;
  let cacheDirectory: string;

  /** The environment EnvService would resolve: the scripted release server, the fake registry, `<cache>/deno-dir`. */
  const createEnvironment = (
    overrides: Partial<IDenoSetupEnvironment> = {},
  ): IDenoSetupEnvironment => ({
    cacheDirectory,
    denoDirectory: join(cacheDirectory, denoCacheLayout.denoDirectory),
    releaseUrl: `${handle.origin}/v2.9.8`,
    npmRegistry: fakeRegistry,
    ...overrides,
  });

  /** The environment of a second, fresh cache directory inside the first. */
  const createOtherCacheEnvironment = (prefix: string): IDenoSetupEnvironment => {
    const otherCache = mkdtempSync(join(cacheDirectory, prefix));
    return createEnvironment({
      cacheDirectory: otherCache,
      denoDirectory: join(otherCache, denoCacheLayout.denoDirectory),
    });
  };

  /** The service over a loopback-only requester, the given `deno cache` stand-in and environment. */
  const createService = (
    runner: RecordingDenoCacheRunner,
    servicePins: IDenoPins = pins,
    environment: IDenoSetupEnvironment = createEnvironment(),
  ): DenoSetupService =>
    new DenoSetupService(
      new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock())),
      runner,
      environment,
      servicePins,
    );

  /** A linux-x64 request. */
  const createRequest = (overrides: Partial<IDenoSetupRequest> = {}): IDenoSetupRequest => ({
    platform: 'linux',
    arch: 'x64',
    isBinaryOnly: false,
    ...overrides,
  });

  /** Where setup puts the linux-x64 binary. */
  const binaryDirectory = (): string =>
    join(cacheDirectory, denoCacheLayout.toolDirectory, denoPins.version, 'linux-x64');

  const signal = new AbortController().signal;
  const silent = { onFetch: (): void => undefined };

  beforeEach(async () => {
    cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-deno-setup-spec-'));
    handle = await scriptedServer.start([
      {
        method: 'GET',
        path: `/v2.9.8/${linuxAsset}`,
        // Two answers: the cases that set up twice, or in two caches, download twice.
        responses: [zipResponse, zipResponse],
      },
    ]);
  });

  afterEach(async () => {
    await handle.stop();
    rmSync(cacheDirectory, { recursive: true, force: true });
  });

  it('refuses a download whose sha256 differs and writes no marker', async () => {
    const runner = new RecordingDenoCacheRunner();
    const tampered: IDenoPins = {
      ...pins,
      platforms: pins.platforms.map((platform) => ({ ...platform, sha256: '0'.repeat(64) })),
    };
    const outcome = await createService(runner, tampered).setUp(createRequest(), silent, signal);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoDownloadMismatch']);
    expect(outcome.diagnostics[0]?.message).toContain(zipSha256);
    expect(existsSync(join(cacheDirectory, denoCacheLayout.toolDirectory))).toBe(false);
    expect(existsSync(join(cacheDirectory, denoCacheLayout.denoDirectory))).toBe(false);
    expect(runner.requests).toHaveLength(0);
  });

  it('fetches nothing when Deno is already set up', async () => {
    const runner = new RecordingDenoCacheRunner();
    const first = await createService(runner).setUp(createRequest(), silent, signal);
    expect(first.diagnostics).toEqual([]);
    const second = await createService(runner).setUp(createRequest(), silent, signal);
    expect(second).toEqual({ ...first, fetchedUrls: [], isAlreadySetUp: true });
    expect(handle.listRecordedRequests()).toHaveLength(1);
    expect(runner.requests).toHaveLength(1);
  });

  it('refuses linux-arm64 with DenoPlatformUnsupported', async () => {
    const runner = new RecordingDenoCacheRunner();
    const outcome = await createService(runner, denoPins).setUp(
      createRequest({ arch: 'arm64' }),
      silent,
      signal,
    );
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual([
      'Monitor/DenoPlatformUnsupported',
    ]);
    expect(outcome.diagnostics[0]?.message).toBe(
      `Deno ${denoPins.version} is not pinned for linux-arm64; the pinned platforms are win32-x64, linux-x64, darwin-arm64, darwin-x64.`,
    );
    expect(outcome.fetchedUrls).toEqual([]);
    expect(handle.listRecordedRequests()).toHaveLength(0);
  });

  it('runs deno cache against the frozen pinned lock', async () => {
    const runner = new RecordingDenoCacheRunner();
    const outcome = await createService(runner).setUp(createRequest(), silent, signal);
    const denoPath = join(binaryDirectory(), 'deno');
    const denoDirectory = join(cacheDirectory, denoCacheLayout.denoDirectory);
    expect(outcome).toMatchObject({ denoPath, denoDirectory, isAlreadySetUp: false });
    expect(readFileSync(denoPath, 'utf8')).toMatch(/^fake deno executable/u);
    expect(runner.requests).toHaveLength(1);
    expect(runner.requests[0]?.command).toBe(denoPath);
    expect(runner.requests[0]?.args).toEqual(denoCacheArguments);
    expect(runner.requests[0]?.args).toContain('--frozen');
    expect(runner.locks).toEqual([denoPins.lock]);
    expect(readFileSync(join(denoDirectory, 'cached.txt'), 'utf8')).toBe('cached');
    expect(readFileSync(join(binaryDirectory(), denoSetupMarkerName), 'utf8')).toMatch(
      /^[0-9a-f]{64}$/u,
    );
    expect(existsSync(join(denoDirectory, denoSetupMarkerName))).toBe(true);
  });

  it('raises DenoLibraryMismatch when any locked integrity differs', async () => {
    const runner = new RecordingDenoCacheRunner(1, checksumStderr);
    const outcome = await createService(runner).setUp(createRequest(), silent, signal);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoLibraryMismatch']);
    expect(outcome.diagnostics[0]?.message).toContain('Tarball checksum did not match');
    expect(existsSync(join(cacheDirectory, denoCacheLayout.denoDirectory))).toBe(false);
    expect(existsSync(join(binaryDirectory(), denoSetupMarkerName))).toBe(false);
  });

  it('maps any other frozen refusal to DenoLibraryMismatch and any other exit to DenoSetupFailed', async () => {
    const outdated = new RecordingDenoCacheRunner(1, 'error: The lockfile is out of date.');
    const crashed = new RecordingDenoCacheRunner(2, 'error: something else');
    const [refused, failed] = await Promise.all([
      createService(outdated).setUp(createRequest(), silent, signal),
      createService(crashed, pins, createOtherCacheEnvironment('other-')).setUp(
        createRequest(),
        silent,
        signal,
      ),
    ]);
    expect(refused.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoLibraryMismatch']);
    expect(failed.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoSetupFailed']);
    expect(failed.diagnostics[0]?.message).toContain('error: something else');
  });

  it('passes NPM_CONFIG_REGISTRY and DENO_NO_UPDATE_CHECK to deno cache', async () => {
    const runner = new RecordingDenoCacheRunner();
    await createService(runner).setUp(createRequest(), silent, signal);
    expect(runner.requests[0]?.environment).toMatchObject({
      NPM_CONFIG_REGISTRY: fakeRegistry,
      DENO_NO_UPDATE_CHECK: '1',
    });
    const defaulted = new RecordingDenoCacheRunner();
    const unset = { ...createOtherCacheEnvironment('x-'), npmRegistry: null };
    await createService(defaulted, pins, unset).setUp(createRequest(), silent, signal);
    expect(defaulted.requests[0]?.environment.NPM_CONFIG_REGISTRY).toBe(
      'https://registry.npmjs.org/',
    );
  });

  it("passes the user's NPM_CONFIG_REGISTRY to deno cache and announces its URLs", async () => {
    const runner = new RecordingDenoCacheRunner();
    const heard: string[] = [];
    const mirror = createEnvironment({ npmRegistry: 'http://127.0.0.1:4874/mirror' });
    await createService(runner, pins, mirror).setUp(
      createRequest(),
      { onFetch: (url: string): void => void heard.push(url) },
      signal,
    );
    expect(runner.requests[0]?.environment.NPM_CONFIG_REGISTRY).toBe(
      'http://127.0.0.1:4874/mirror/',
    );
    expect(heard).toContain('http://127.0.0.1:4874/mirror/chai');
    expect(readFileSync(join(mirror.denoDirectory, denoRegistryRecordName), 'utf8')).toBe(
      'http://127.0.0.1:4874/mirror/',
    );
  });

  it('refuses a registry that is not a URL before fetching anything', async () => {
    const runner = new RecordingDenoCacheRunner();
    const heard: string[] = [];
    const invalid = createEnvironment({ npmRegistry: 'not a url' });
    const outcome = await createService(runner, pins, invalid).setUp(
      createRequest(),
      { onFetch: (url: string): void => void heard.push(url) },
      signal,
    );
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoSetupFailed']);
    expect(outcome.diagnostics[0]?.message).toContain('"not a url" is not an http or https URL');
    expect([heard, runner.requests, handle.listRecordedRequests()]).toEqual([[], [], []]);
  });

  it('announces a redirect before following it', async () => {
    await handle.stop();
    handle = await scriptedServer.start([
      {
        method: 'GET',
        path: `/v2.9.8/${linuxAsset}`,
        responses: [
          {
            action: ScriptedAction.respond,
            status: 302,
            headers: { location: `/signed/${linuxAsset}` },
          },
        ],
      },
      { method: 'GET', path: `/signed/${linuxAsset}`, responses: [zipResponse] },
    ]);
    const runner = new RecordingDenoCacheRunner();
    const heard: string[] = [];
    const sentBefore: number[] = [];
    const listener = {
      onFetch: (url: string): void => {
        heard.push(url);
        sentBefore.push(handle.listRecordedRequests().length);
      },
    };
    const outcome = await createService(runner).setUp(createRequest(), listener, signal);
    expect(outcome.diagnostics).toEqual([]);
    expect(heard.slice(0, 2)).toEqual([
      `${handle.origin}/v2.9.8/${linuxAsset}`,
      `${handle.origin}/signed/${linuxAsset}`,
    ]);
    expect(sentBefore.slice(0, 2)).toEqual([0, 1]);
    expect(outcome.fetchedUrls).toEqual(heard);
  });

  it('caches into the Deno directory the environment names', async () => {
    const runner = new RecordingDenoCacheRunner();
    const chosen = join(cacheDirectory, 'chosen', 'deno-dir');
    const outcome = await createService(
      runner,
      pins,
      createEnvironment({ denoDirectory: chosen }),
    ).setUp(createRequest(), silent, signal);
    expect(outcome.denoDirectory).toBe(chosen);
    expect(readFileSync(join(chosen, 'cached.txt'), 'utf8')).toBe('cached');
    expect(existsSync(join(chosen, denoSetupMarkerName))).toBe(true);
    expect(existsSync(join(cacheDirectory, denoCacheLayout.denoDirectory))).toBe(false);
  });

  it('refuses to replace a directory it did not set up, deleting nothing', async () => {
    const runner = new RecordingDenoCacheRunner();
    const chosen = join(cacheDirectory, 'home');
    mkdirSync(chosen);
    writeFileSync(join(chosen, 'keep.txt'), "the user's file");
    const outcome = await createService(
      runner,
      pins,
      createEnvironment({ denoDirectory: chosen }),
    ).setUp(createRequest(), silent, signal);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoSetupFailed']);
    expect(outcome.diagnostics[0]?.message).toContain(chosen);
    expect(readFileSync(join(chosen, 'keep.txt'), 'utf8')).toBe("the user's file");
    expect(outcome.fetchedUrls).toEqual([]);
    expect(handle.listRecordedRequests()).toHaveLength(0);
    expect(runner.requests).toHaveLength(0);
  });

  it('refuses a regular file at the Deno directory path, deleting nothing', async () => {
    const runner = new RecordingDenoCacheRunner();
    const notADirectory = join(cacheDirectory, 'notes.txt');
    writeFileSync(notADirectory, "the user's notes");
    const outcome = await createService(
      runner,
      pins,
      createEnvironment({ denoDirectory: notADirectory }),
    ).setUp(createRequest(), silent, signal);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoSetupFailed']);
    expect(outcome.diagnostics[0]?.message).toContain(notADirectory);
    expect(readFileSync(notADirectory, 'utf8')).toBe("the user's notes");
    expect(outcome.fetchedUrls).toEqual([]);
    expect(handle.listRecordedRequests()).toHaveLength(0);
    expect(runner.requests).toHaveLength(0);
  });

  it('lists every URL before fetching it', async () => {
    const runner = new RecordingDenoCacheRunner();
    const heard: string[] = [];
    const sentBefore: number[] = [];
    const listener = {
      onFetch: (url: string): void => {
        heard.push(url);
        sentBefore.push(handle.listRecordedRequests().length + runner.requests.length);
      },
    };
    const outcome = await createService(runner).setUp(createRequest(), listener, signal);
    expect(heard[0]).toBe(`${handle.origin}/v2.9.8/${linuxAsset}`);
    expect(heard).toContain(`${fakeRegistry}chai`);
    expect(heard).toContain(`${fakeRegistry}loupe/-/loupe-2.3.7.tgz`);
    expect(heard).toHaveLength(1 + 4 + 11);
    expect(outcome.fetchedUrls).toEqual(heard);
    // The zip is announced before its GET, and every registry URL before `deno cache` starts.
    expect(sentBefore).toEqual([0, ...Array<number>(15).fill(1)]);
    expect(handle.listRecordedRequests().map(({ path }) => path)).toEqual([
      `/v2.9.8/${linuxAsset}`,
    ]);
  });

  it('sets up only the binary for a binary-only request', async () => {
    const runner = new RecordingDenoCacheRunner();
    const outcome = await createService(runner).setUp(
      createRequest({ isBinaryOnly: true }),
      silent,
      signal,
    );
    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.denoDirectory).toBeNull();
    expect(outcome.fetchedUrls).toHaveLength(1);
    expect(runner.requests).toHaveLength(0);
    expect(existsSync(join(binaryDirectory(), denoSetupMarkerName))).toBe(true);
  });

  it('refuses a redirect outside the allowed hosts as DenoSetupFailed', async () => {
    await handle.stop();
    handle = await scriptedServer.start([
      {
        method: 'GET',
        path: `/v2.9.8/${linuxAsset}`,
        responses: [
          {
            action: ScriptedAction.respond,
            status: 302,
            headers: { location: 'http://127.0.0.1:9/elsewhere.zip' },
          },
        ],
      },
    ]);
    const outcome = await createService(new RecordingDenoCacheRunner()).setUp(
      createRequest(),
      silent,
      signal,
    );
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DenoSetupFailed']);
    expect(outcome.diagnostics[0]?.message).toContain('refused');
    expect(outcome.fetchedUrls).toEqual([`${handle.origin}/v2.9.8/${linuxAsset}`]);
    expect(existsSync(join(cacheDirectory, denoCacheLayout.toolDirectory))).toBe(false);
  });
});
