import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type * as FileSystemPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  npmCiArguments,
  npmRegistryQueryArguments,
  postmanConverterMarkerName,
} from '../constants/postman-converter-setup.constant.js';
import { PostmanConverterSetupFailedException } from '../exceptions/postman-converter-setup-failed.exception.js';
import type { IPostmanConverterSetupEnvironment } from '../interfaces/i-postman-converter-setup-environment.js';
import { computePinnedSetupKey } from './postman-converter-marker.function.js';
import { PostmanConverterSetupService } from './postman-converter-setup.service.js';

/** What the file-system recorder notes, and the fault it injects. */
interface IFileSystemRecorder {
  /** Each recorded call, `<operation> <first path>`, in order. */
  operations: string[];
  /** The error code `rename` rejects with, or `null` to rename. */
  renameFailureCode: string | null;
}

/** How the fake npm answers. */
interface IFakeNpmBehaviour {
  /** `npm ci`'s exit code. */
  ciExitCode: number;
  /** `npm ci`'s stderr. */
  ciStderr: string;
  /** The converter version `npm ci` installs on success. */
  installedVersion: string;
  /** The text `npm ci` writes as the installed `package.json`, in place of one naming `installedVersion`. */
  installedManifestText: string | null;
  /** `npm config get registry`'s exit code. */
  registryExitCode: number;
  /** What `npm config get registry` prints when `NPM_CONFIG_REGISTRY` is not passed (an `.npmrc` registry). */
  configuredRegistry: string;
}

const recorder = vi.hoisted((): IFileSystemRecorder => ({
  operations: [],
  renameFailureCode: null,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FileSystemPromises>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>): ReturnType<typeof actual.readFile> => {
      recorder.operations.push(`readFile ${typeof args[0] === 'string' ? args[0] : 'handle'}`);
      return actual.readFile(...args);
    },
    writeFile: (
      ...args: Parameters<typeof actual.writeFile>
    ): ReturnType<typeof actual.writeFile> => {
      recorder.operations.push(`writeFile ${typeof args[0] === 'string' ? args[0] : 'handle'}`);
      return actual.writeFile(...args);
    },
    rename: (from: string, to: string): Promise<void> => {
      recorder.operations.push(`rename ${to}`);
      if (recorder.renameFailureCode !== null) {
        return Promise.reject(
          Object.assign(new Error(`${recorder.renameFailureCode}: rename ${from}`), {
            code: recorder.renameFailureCode,
            syscall: 'rename',
          }),
        );
      }
      return actual.rename(from, to);
    },
  };
});

/** The lock's SHA-256: what a finished setup's marker holds. */
const lockKey = computePinnedSetupKey();

/** The toolchain the specs resolve: a fake Node and npm script, never run. */
const fakeToolchain: IToolchain = {
  resolve: (kind) => (kind === ToolchainKind.nodePackage ? '/fake/node' : '/fake/npm-cli.js'),
};

/** A succeeding npm whose configuration names npm's own registry. */
const defaultBehaviour: IFakeNpmBehaviour = {
  ciExitCode: 0,
  ciStderr: '',
  installedVersion: '6.4.6',
  installedManifestText: null,
  registryExitCode: 0,
  configuredRegistry: 'https://registry.npmjs.org/',
};

/**
 * A process runner standing in for npm: `config get registry` prints the passed `NPM_CONFIG_REGISTRY` or the
 * configured registry; `ci` records whether the target held a marker while it ran, installs a converter
 * `package.json` of the given version when it succeeds, and answers the given exit and stderr.
 */
class RecordingNpmRunner implements IProcessRunner {
  readonly registryQueries: IChildProcessRequest[] = [];

  readonly ciRequests: IChildProcessRequest[] = [];

  readonly markersSeenDuringCi: boolean[] = [];

  private readonly behaviour: IFakeNpmBehaviour;

  /**
   * @param converterDirectory - the target, checked for a marker during `npm ci`.
   * @param behaviour - how npm answers, over {@link defaultBehaviour}.
   */
  constructor(
    private readonly converterDirectory: string,
    behaviour: Partial<IFakeNpmBehaviour> = {},
  ) {
    this.behaviour = { ...defaultBehaviour, ...behaviour };
  }

  /**
   * Records the request and answers it.
   *
   * @param request - `npm config get registry` or `npm ci`.
   * @returns the outcome, as core's `ChildProcessService` would give it.
   */
  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    if (request.args.includes('config')) {
      this.registryQueries.push(request);
      const registry = request.environment.NPM_CONFIG_REGISTRY ?? this.behaviour.configuredRegistry;
      if (this.behaviour.registryExitCode !== 0) {
        return Promise.resolve(
          this.toOutcome(this.behaviour.registryExitCode, '', `npm error registry ${registry}`),
        );
      }
      return Promise.resolve(this.toOutcome(0, `${registry}\n`, ''));
    }
    this.ciRequests.push(request);
    this.markersSeenDuringCi.push(
      existsSync(join(this.converterDirectory, postmanConverterMarkerName)),
    );
    if (this.behaviour.ciExitCode === 0) {
      const packageDirectory = join(request.cwd, 'node_modules', 'openapi-to-postmanv2');
      mkdirSync(packageDirectory, { recursive: true });
      writeFileSync(
        join(packageDirectory, 'package.json'),
        this.behaviour.installedManifestText ??
          JSON.stringify({
            name: 'openapi-to-postmanv2',
            version: this.behaviour.installedVersion,
          }),
      );
    }
    return Promise.resolve(this.toOutcome(this.behaviour.ciExitCode, '', this.behaviour.ciStderr));
  }

  /**
   * @param exitCode - the exit code.
   * @param stdout - the stdout.
   * @param stderr - the stderr.
   * @returns a finished process's outcome.
   */
  private toOutcome(exitCode: number, stdout: string, stderr: string): IChildProcessOutcome {
    return {
      exitCode,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout,
      stderr,
      output: `${stdout}${stderr}`,
      outputHead: `${stdout}${stderr}`,
      outputChars: stdout.length + stderr.length,
      isOutputCut: false,
    };
  }
}

describe('PostmanConverterSetupService (F49, task 1418)', () => {
  let cacheDirectory: string;
  let converterDirectory: string;
  const announced: string[] = [];
  const listener = { onFetch: (url: string): void => void announced.push(url) };

  /** The service over the given runner, writing to the temporary cache. */
  const createService = (
    runner: IProcessRunner,
    npmRegistry: string | null = null,
  ): PostmanConverterSetupService => {
    const environment: IPostmanConverterSetupEnvironment = { converterDirectory, npmRegistry };
    return new PostmanConverterSetupService(runner, fakeToolchain, environment);
  };

  /** The setup's rejection message, or `resolved`. */
  const readRejection = (setUp: Promise<unknown>): Promise<string> =>
    setUp.then(
      () => 'resolved',
      (thrown: Error) => thrown.message,
    );

  beforeEach(() => {
    cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-postman-setup-spec-'));
    converterDirectory = join(cacheDirectory, 'postman-converter', '6.4.6');
    announced.length = 0;
    recorder.operations.length = 0;
    recorder.renameFailureCode = null;
  });

  afterEach(() => {
    rmSync(cacheDirectory, { recursive: true, force: true });
  });

  it('writes the marker last', async () => {
    const runner = new RecordingNpmRunner(converterDirectory);
    const outcome = await createService(runner).setUp(listener);

    expect(outcome).toEqual({
      converterDirectory,
      registryUrl: 'https://registry.npmjs.org/',
      isAlreadySetUp: false,
    });
    expect(runner.markersSeenDuringCi).toEqual([false]);
    expect(runner.ciRequests[0]?.cwd).not.toBe(converterDirectory);
    expect(runner.ciRequests[0]?.command).toBe('/fake/node');
    expect(runner.ciRequests[0]?.args).toEqual(['/fake/npm-cli.js', ...npmCiArguments]);
    const markerPath = join(converterDirectory, postmanConverterMarkerName);
    expect(readFileSync(markerPath, 'utf8')).toBe(lockKey);
    const writes = recorder.operations.filter((operation) => !operation.startsWith('readFile'));
    const versionCheck = recorder.operations.findIndex((operation) =>
      operation.endsWith(join('openapi-to-postmanv2', 'package.json')),
    );
    const markerWrite = recorder.operations.indexOf(`writeFile ${markerPath}`);
    expect(versionCheck).toBeGreaterThan(-1);
    expect(markerWrite).toBeGreaterThan(versionCheck);
    expect(markerWrite).toBeGreaterThan(
      recorder.operations.indexOf(`rename ${converterDirectory}`),
    );
    expect(writes.at(-1)).toBe(`writeFile ${markerPath}`);
    expect(readdirSync(join(cacheDirectory, 'postman-converter'))).toEqual(['6.4.6']);
  });

  it('leaves no trusted cache when npm ci fails', async () => {
    const ciStderr = 'npm error code EINTEGRITY\nnpm error sha512 integrity checksum failed';
    const runner = new RecordingNpmRunner(converterDirectory, { ciExitCode: 1, ciStderr });

    const setUp = createService(runner).setUp(listener);

    await expect(setUp).rejects.toThrow(PostmanConverterSetupFailedException);
    await expect(setUp).rejects.toThrow('npm ci exited with 1: npm error code EINTEGRITY');
    expect(existsSync(converterDirectory)).toBe(false);
    expect(readdirSync(join(cacheDirectory, 'postman-converter'))).toEqual([]);
  });

  it('runs nothing when the marker matches', async () => {
    await createService(new RecordingNpmRunner(converterDirectory)).setUp(listener);
    announced.length = 0;
    const runner = new RecordingNpmRunner(converterDirectory);

    const outcome = await createService(runner).setUp(listener);

    expect(outcome).toEqual({ converterDirectory, registryUrl: null, isAlreadySetUp: true });
    expect([runner.registryQueries, runner.ciRequests, announced]).toEqual([[], [], []]);
  });

  it('passes NPM_CONFIG_REGISTRY to npm', async () => {
    const mirror = 'http://127.0.0.1:4873/';
    const runner = new RecordingNpmRunner(converterDirectory);
    await createService(runner, mirror).setUp(listener);
    expect(runner.registryQueries[0]?.environment).toEqual({ NPM_CONFIG_REGISTRY: mirror });
    expect(runner.ciRequests[0]?.environment).toEqual({ NPM_CONFIG_REGISTRY: mirror });
    expect(announced).toEqual([mirror]);

    rmSync(converterDirectory, { recursive: true });
    const unset = new RecordingNpmRunner(converterDirectory);
    await createService(unset).setUp(listener);
    expect(unset.ciRequests[0]?.environment).toEqual({});
  });

  it('announces the registry npm is configured with, asked in the install directory', async () => {
    const runner = new RecordingNpmRunner(converterDirectory, {
      configuredRegistry: 'https://npm.corp.example/registry/',
    });

    await createService(runner).setUp(listener);

    expect(announced).toEqual(['https://npm.corp.example/registry/']);
    expect(runner.registryQueries[0]?.args).toEqual([
      '/fake/npm-cli.js',
      ...npmRegistryQueryArguments,
    ]);
    expect(runner.registryQueries[0]?.cwd).toBe(runner.ciRequests[0]?.cwd);
    expect(runner.ciRequests[0]?.args).not.toContain('--registry');
  });

  it('refuses an installed version that is not the pin', async () => {
    const runner = new RecordingNpmRunner(converterDirectory, { installedVersion: '6.4.5' });

    await expect(createService(runner).setUp(listener)).rejects.toThrow(
      'npm ci installed version 6.4.5 of openapi-to-postmanv2, not the pinned 6.4.6.',
    );
    expect(existsSync(converterDirectory)).toBe(false);
    expect(readdirSync(join(cacheDirectory, 'postman-converter'))).toEqual([]);
  });

  it('refuses a malformed installed manifest as not the pin', async () => {
    const runner = new RecordingNpmRunner(converterDirectory, {
      installedManifestText: '{not json',
    });

    await expect(createService(runner).setUp(listener)).rejects.toThrow(
      'npm ci installed no readable version of openapi-to-postmanv2, not the pinned 6.4.6.',
    );
    expect(existsSync(converterDirectory)).toBe(false);
  });

  it('refuses when npm cannot print its registry, without echoing the values', async () => {
    const registry = 'https://user:s3cret@mirror.example/npm/?token=t0ken';
    const runner = new RecordingNpmRunner(converterDirectory, { registryExitCode: 1 });

    const message = await readRejection(createService(runner, registry).setUp(listener));

    expect(message).toContain('npm config get registry exited with 1');
    expect(message).not.toMatch(/s3cret|t0ken|user:/u);
    expect([runner.ciRequests, announced]).toEqual([[], []]);
  });

  it('redacts the whole user info of a URL whose password holds an @', async () => {
    const ciStderr = 'npm error 404 Not Found - GET https://user:p@ss@mirror.example/npm/x.tgz';
    const runner = new RecordingNpmRunner(converterDirectory, { ciExitCode: 1, ciStderr });

    const message = await readRejection(createService(runner).setUp(listener));

    expect(message).toContain('https://mirror.example/npm/x.tgz');
    expect(message).not.toMatch(/p@ss|ss@|user:/u);
  });

  it('never prints a token from the registry URL', async () => {
    const registry = 'https://user:s3cret@mirror.example/npm/?token=t0ken';
    const ciStderr = `npm error 404 Not Found - GET ${registry}openapi-to-postmanv2/-/x.tgz?token=t0ken`;
    const runner = new RecordingNpmRunner(converterDirectory, { ciExitCode: 1, ciStderr });

    const message = await readRejection(createService(runner, registry).setUp(listener));

    expect(announced).toEqual(['https://mirror.example/npm/']);
    expect(runner.ciRequests[0]?.environment).toEqual({ NPM_CONFIG_REGISTRY: registry });
    expect(message).toContain('https://mirror.example/npm/');
    expect(message).not.toMatch(/s3cret|t0ken|user:/u);
  });

  it('never prints a token from a configured registry', async () => {
    const runner = new RecordingNpmRunner(converterDirectory, {
      configuredRegistry: 'https://me:pa55@npm.corp.example/r/?_authToken=t0ken#x',
    });

    await createService(runner).setUp(listener);

    expect(announced).toEqual(['https://npm.corp.example/r/']);
  });

  it('refuses a registry that is not a URL without echoing it, installing nothing', async () => {
    const runner = new RecordingNpmRunner(converterDirectory);

    const message = await readRejection(createService(runner, 'not a url t0ken').setUp(listener));

    expect(message).toContain('is not an http or https URL; nothing was fetched.');
    expect(message).not.toContain('t0ken');
    expect([runner.ciRequests, announced]).toEqual([[], []]);
    expect(readdirSync(join(cacheDirectory, 'postman-converter'))).toEqual([]);
  });

  it('refuses to replace a directory it did not set up, deleting nothing', async () => {
    mkdirSync(converterDirectory, { recursive: true });
    writeFileSync(join(converterDirectory, 'keep.txt'), "the user's file");
    const runner = new RecordingNpmRunner(converterDirectory);

    await expect(createService(runner).setUp(listener)).rejects.toThrow(converterDirectory);
    expect(readFileSync(join(converterDirectory, 'keep.txt'), 'utf8')).toBe("the user's file");
    expect([runner.registryQueries, runner.ciRequests]).toEqual([[], []]);
  });

  it('replaces an install whose marker names another lock', async () => {
    mkdirSync(join(converterDirectory, 'node_modules'), { recursive: true });
    writeFileSync(join(converterDirectory, postmanConverterMarkerName), 'stale');
    const runner = new RecordingNpmRunner(converterDirectory);

    const outcome = await createService(runner).setUp(listener);

    expect(outcome.isAlreadySetUp).toBe(false);
    expect(readFileSync(join(converterDirectory, postmanConverterMarkerName), 'utf8')).toBe(
      lockKey,
    );
  });

  it('raises Postman/ConverterSetupFailed when the directory cannot be renamed into place', async () => {
    recorder.renameFailureCode = 'EBUSY';
    const runner = new RecordingNpmRunner(converterDirectory);

    const setUp = createService(runner).setUp(listener);

    await expect(setUp).rejects.toThrow(PostmanConverterSetupFailedException);
    await expect(setUp).rejects.toThrow(
      `${converterDirectory} or the directory beside it could not be written (EBUSY); nothing was trusted.`,
    );
    expect(existsSync(join(converterDirectory, postmanConverterMarkerName))).toBe(false);
    expect(readdirSync(join(cacheDirectory, 'postman-converter'))).toEqual([]);
  });
});
