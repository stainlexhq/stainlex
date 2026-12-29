import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lintFixMaxConsecutiveFixes } from '../constants/lint-fix-max-consecutive-fixes.constant.js';
import { watchDebounceMs } from '../constants/watch-debounce.constant.js';
import { createStainlexCore } from '../core.module.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IFileWatchHandle } from '../interfaces/i-file-watch-handle.js';
import type { ILintWithInputs } from '../interfaces/i-lint-with-inputs.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';
import type { IFileWatcher } from '../ports/file-watcher.port.js';
import { LintFixNotConvergingException } from '../exceptions/lint-fix-not-converging.exception.js';
import { LintFixService } from './lint-fix.service.js';
import { AppendingConfigFixPatchService, createPatchedRun } from './lint-fix.spec-support.js';
import { LintWatchService } from './lint-watch.service.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';

/**
 * A watcher that touches no file system: it records what it was asked to watch and lets a spec
 * fire a change to one watched path, or a watcher error, by hand.
 */
class FakeFileWatcher implements IFileWatcher {
  readonly watchedPathSets: Array<readonly string[]> = [];

  closedCount = 0;

  /** The error the next `watch` call throws, as `fs.watch` would on EMFILE; `null` to succeed. */
  nextOpenFailure: Error | null = null;

  private listener: (() => void) | null = null;

  private errorListener: ((error: Error) => void) | null = null;

  watch(
    paths: readonly string[],
    onChange: () => void,
    onError: (error: Error) => void,
  ): IFileWatchHandle {
    if (this.nextOpenFailure !== null) {
      const failure = this.nextOpenFailure;
      this.nextOpenFailure = null;
      throw failure;
    }
    this.watchedPathSets.push(paths);
    this.listener = onChange;
    this.errorListener = onError;
    return {
      close: (): void => {
        this.closedCount += 1;
      },
    };
  }

  /**
   * Fires a change to `path` on the most recent watch, as an editor's save would.
   *
   * @throws Error when the most recent watch does not include `path`: a real watcher would not
   *   have seen the change, so the spec would prove nothing.
   */
  emitChange(path: string): void {
    if (this.watchedPathSets.at(-1)?.includes(path) !== true) {
      throw new Error(`${path} is not watched: ${JSON.stringify(this.watchedPathSets.at(-1))}`);
    }
    this.listener?.();
  }

  /** Fires a watcher error on the most recent watch, as a deleted directory or EPERM would. */
  emitError(error: Error): void {
    this.errorListener?.(error);
  }
}

/** The one fake the composition root binds instead of the Node adapter, for the real pipeline. */
const fakeWatcherHolder = vi.hoisted(() => ({ watcher: null as IFileWatcher | null }));

vi.mock('./node.file-watcher.js', () => ({
  NodeFileWatcher: class {
    watch(
      paths: readonly string[],
      onChange: () => void,
      onError: (error: Error) => void,
    ): IFileWatchHandle {
      if (fakeWatcherHolder.watcher === null) {
        throw new Error('The spec bound no fake watcher.');
      }
      return fakeWatcherHolder.watcher.watch(paths, onChange, onError);
    }
  },
}));

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** An invalid config: `package_name` must be a string. */
const invalidPackageName = (text: string): string =>
  replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }');

/**
 * A config edit that leaves one more Warning, `Config/UndocumentedKey`: a misspelt `client_setings`
 * beside the real block, which keeps the API-key option.
 */
const addMisspeltClientSettings = (text: string): string =>
  replaceOnce(text, 'client_settings:', 'client_setings: {}\nclient_settings:');

/** The acme fixture's `readme` section, which the fix spec leaves out so `Config/DefaultApplied` fires. */
const readmeSection = [
  'readme:',
  '  example_requests:',
  '    default: { type: request, endpoint: post /accounts, params: { name: Jane } }',
  '',
].join('\n');

/** The fixture's config unchanged. */
const keepConfig = (text: string): string => text;

/**
 * Collects every outcome a watch reports, and lets a spec wait for the next one.
 */
class OutcomeRecorder {
  readonly outcomes: IBuildOutcome[] = [];

  readonly faults: unknown[] = [];

  private waiters: Array<() => void> = [];

  readonly onOutcome = (outcome: IBuildOutcome): void => {
    this.outcomes.push(outcome);
    this.wake();
  };

  readonly onFault = (error: unknown): void => {
    this.faults.push(error);
    this.wake();
  };

  /** Resolves once `count` reports (outcomes and faults together) have arrived. */
  async waitForReports(count: number): Promise<void> {
    while (this.outcomes.length + this.faults.length < count) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
  }

  private wake(): void {
    for (const resolve of this.waiters.splice(0)) {
      resolve();
    }
  }
}

/** A lint whose gated run waits for the spec, with the number of runs started. */
interface IGatedLint {
  runCount: number;
  finish: () => void;
  lint: () => Promise<ILintWithInputs>;
}

/** A watch a spec started, with what it reports and how to stop it. */
interface IStartedWatch {
  recorder: OutcomeRecorder;
  controller: AbortController;
  watching: Promise<void>;
}

/** Lets every pending promise callback run, without moving the fake clock. */
async function flushPromises(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-lint-watch-'));
let counter = 0;

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  fakeWatcherHolder.watcher = null;
});

/**
 * A request for a fresh copy of the acme fixture.
 */
function prepareFixture(): IBuildRequest {
  counter += 1;
  const directory = join(temporaryRoot, `run-${counter}`);
  cpSync(fixtureDirectory, directory, { recursive: true });
  return {
    startDirectory: directory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.error,
    isTestStepSkipped: false,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
  };
}

/** Replaces the config of a prepared copy with an edit of the fixture's own. */
function writeConfig(request: IBuildRequest, edit: (text: string) => string): void {
  const fixtureConfig = readFileSync(join(fixtureDirectory, 'stainlex.yml'), 'utf8');
  writeFileSync(join(request.startDirectory, 'stainlex.yml'), edit(fixtureConfig));
}

/** An absolute path inside a prepared copy, POSIX-separated as the pipeline holds it. */
function posixPathIn(request: IBuildRequest, file: string): string {
  return join(request.startDirectory, file).split(sep).join('/');
}

/** The codes of an outcome's diagnostics. */
function codesOf(outcome: IBuildOutcome | undefined): string[] {
  return outcome?.diagnostics.map((diagnostic) => diagnostic.code) ?? [];
}

/** A pipeline over the fake watcher. */
function createWatchedCore(fileWatcher: FakeFileWatcher): IStainlexCore {
  fakeWatcherHolder.watcher = fileWatcher;
  return createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
}

/** Starts watching through the real pipeline, with a recorder and the controller that stops it. */
function startCoreWatch(
  core: IStainlexCore,
  request: IBuildRequest,
  isFixing = false,
): IStartedWatch {
  const recorder = new OutcomeRecorder();
  const controller = new AbortController();
  const watch = isFixing ? core.watchFixLint.bind(core) : core.watchLint.bind(core);
  const watching = watch(request, recorder.onOutcome, recorder.onFault, controller.signal);
  return { recorder, controller, watching };
}

/** Fires a change to `file` of a prepared copy and lets the debounce run out. */
async function editAndSettle(
  fileWatcher: FakeFileWatcher,
  request: IBuildRequest,
  file: string,
): Promise<void> {
  fileWatcher.emitChange(posixPathIn(request, file));
  await vi.advanceTimersByTimeAsync(watchDebounceMs);
}

describe('watchLint through the composition root', () => {
  it('lint --watch reports a broken config, keeps running, then the fix; three edits in 50 ms give one run on the last content', async () => {
    const fileWatcher = new FakeFileWatcher();
    const request = prepareFixture();
    writeConfig(request, invalidPackageName);
    const { recorder, controller, watching } = startCoreWatch(
      createWatchedCore(fileWatcher),
      request,
    );
    // The core imports the generator on this first call, and the watch opens once it is loaded.
    await vi.dynamicImportSettled();
    expect(fileWatcher.watchedPathSets[0]).toEqual(
      expect.arrayContaining([
        posixPathIn(request, 'stainlex.yml'),
        posixPathIn(request, 'openapi.yml'),
        posixPathIn(request, '.stainlex/workspace.json'),
      ]),
    );
    await recorder.waitForReports(1);
    await flushPromises();
    expect(recorder.outcomes[0]?.isFailing).toBe(true);
    expect(fileWatcher.watchedPathSets.at(-1)).toEqual([
      posixPathIn(request, '.stainlex/workspace.json'),
      posixPathIn(request, 'openapi.yml'),
      posixPathIn(request, 'stainlex.yml'),
    ]);

    writeConfig(request, keepConfig);
    fileWatcher.emitChange(posixPathIn(request, 'stainlex.yml'));
    await vi.advanceTimersByTimeAsync(watchDebounceMs - 1);
    expect(recorder.outcomes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await recorder.waitForReports(2);
    expect(recorder.outcomes[1]).toMatchObject({ isFailing: false });
    expect(codesOf(recorder.outcomes[1])).toEqual(['Endpoint/NotConfigured']);

    const burst: Array<[(text: string) => string, number]> = [
      [invalidPackageName, 25],
      [keepConfig, 25],
      [addMisspeltClientSettings, watchDebounceMs - 1],
    ];
    for (const [edit, gapMs] of burst) {
      writeConfig(request, edit);
      fileWatcher.emitChange(posixPathIn(request, 'stainlex.yml'));
      await vi.advanceTimersByTimeAsync(gapMs);
    }
    expect(recorder.outcomes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await recorder.waitForReports(3);
    expect(codesOf(recorder.outcomes[2]).sort()).toEqual([
      'Config/UndocumentedKey',
      'Endpoint/NotConfigured',
    ]);

    controller.abort();
    await watching;
    expect(recorder.outcomes).toHaveLength(3);
    expect(recorder.faults).toEqual([]);
    expect(fileWatcher.closedCount).toBe(fileWatcher.watchedPathSets.length);
  });

  it('lint --watch --fix fixes the config on the first run and reports the re-lint, then a change that needs no fix writes nothing', async () => {
    const fileWatcher = new FakeFileWatcher();
    const request = prepareFixture();
    const configPath = join(request.startDirectory, 'stainlex.yml');
    writeConfig(request, (text) => replaceOnce(text, readmeSection, ''));
    const { recorder, controller, watching } = startCoreWatch(
      createWatchedCore(fileWatcher),
      request,
      true,
    );

    await recorder.waitForReports(1);
    await flushPromises();
    expect(codesOf(recorder.outcomes[0])).toEqual(['Endpoint/NotConfigured']);
    const fixedText = readFileSync(configPath, 'utf8');
    expect(fixedText).toMatch(/^readme: \{\}$/m);

    await editAndSettle(fileWatcher, request, 'stainlex.yml');
    await recorder.waitForReports(2);
    expect(codesOf(recorder.outcomes[1])).toEqual(['Endpoint/NotConfigured']);
    expect(readFileSync(configPath, 'utf8')).toBe(fixedText);

    controller.abort();
    await watching;
    expect(recorder.faults).toEqual([]);
  });

  it('a $ref target that is broken from the first run is watched, and its fix starts a run', async () => {
    const fileWatcher = new FakeFileWatcher();
    const request = prepareFixture();
    const specPath = join(request.startDirectory, 'openapi.yml');
    const extraSchemaReference = ['  schemas:', '    Extra:', "      $ref: './extra.yaml'", ''];
    writeFileSync(
      specPath,
      replaceOnce(readFileSync(specPath, 'utf8'), '  schemas:\n', extraSchemaReference.join('\n')),
    );
    writeFileSync(join(request.startDirectory, 'extra.yaml'), 'type: [object\n');
    const { recorder, controller, watching } = startCoreWatch(
      createWatchedCore(fileWatcher),
      request,
    );
    await recorder.waitForReports(1);
    await flushPromises();
    expect(codesOf(recorder.outcomes[0])).toContain('OpenAPISpecFatalError');

    writeFileSync(join(request.startDirectory, 'extra.yaml'), 'type: object\n');
    await editAndSettle(fileWatcher, request, 'extra.yaml');
    await recorder.waitForReports(2);
    expect(codesOf(recorder.outcomes[1])).not.toContain('OpenAPISpecFatalError');
    expect(recorder.outcomes[1]?.isFailing).toBe(false);

    controller.abort();
    await watching;
  });

  it('a workspace file that is broken from the first run is watched, and its fix starts a run', async () => {
    const fileWatcher = new FakeFileWatcher();
    const request = prepareFixture();
    const workspaceFilePath = join(request.startDirectory, '.stainlex', 'workspace.json');
    const workspaceText = readFileSync(workspaceFilePath, 'utf8');
    writeFileSync(workspaceFilePath, '{');
    const { recorder, controller, watching } = startCoreWatch(
      createWatchedCore(fileWatcher),
      request,
    );
    await recorder.waitForReports(1);
    await flushPromises();
    expect(codesOf(recorder.outcomes[0])).toEqual(['UserGeneratedFatalError']);

    writeFileSync(workspaceFilePath, workspaceText);
    await editAndSettle(fileWatcher, request, '.stainlex/workspace.json');
    await recorder.waitForReports(2);
    expect(recorder.outcomes[1]).toMatchObject({ isFailing: false });

    controller.abort();
    await watching;
  });
});

describe('LintWatchService', () => {
  const request = prepareFixture();
  const candidatePaths = ['/work', '/work/.stainlex/workspace.json'];
  const passingOutcome: IBuildOutcome = {
    diagnostics: [],
    writtenTargets: [],
    failedTargets: [],
    error: null,
    isFailing: false,
  };

  /** A lint run that read every input, watching `inputPaths`. */
  function completeRun(inputPaths: readonly string[]): ILintWithInputs {
    return {
      outcome: passingOutcome,
      inputPaths,
      areInputPathsComplete: true,
      rootDirectory: '/',
      configPath: null,
    };
  }

  /** The service over a fake lint and watcher, with the fixed candidate paths. */
  function createService(
    lint: (lintRequest: IBuildRequest) => Promise<ILintWithInputs>,
    fileWatcher: FakeFileWatcher,
  ): LintWatchService<IBuildOutcome> {
    return new LintWatchService({
      lint,
      listCandidatePaths: () => candidatePaths,
      fileWatcher,
      debounceMs: watchDebounceMs,
    });
  }

  /**
   * A lint whose `gatedRun`th run waits until the spec calls `finish` (none for `0`); every run
   * reads stainlex.yml.
   */
  function createGatedLint(gatedRun: number): IGatedLint {
    const gate: IGatedLint = {
      runCount: 0,
      finish: (): void => undefined,
      lint: async (): Promise<ILintWithInputs> => {
        gate.runCount += 1;
        if (gate.runCount === gatedRun) {
          await new Promise<void>((resolve) => {
            gate.finish = resolve;
          });
        }
        return completeRun(['/work/stainlex.yml']);
      },
    };
    return gate;
  }

  /** Starts watching with a recorder, and returns both with the controller that stops it. */
  function startWatch(service: LintWatchService<IBuildOutcome>): IStartedWatch {
    const recorder = new OutcomeRecorder();
    const controller = new AbortController();
    const watching = service.watch(
      request,
      recorder.onOutcome,
      recorder.onFault,
      controller.signal,
    );
    return { recorder, controller, watching };
  }

  it('--fix with a patch that never settles writes at most the bound, then reports a fault and goes quiet', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'loop-'));
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(configPath, 'a: 1\n');
    const posixConfigPath = configPath.split(sep).join('/');
    const run = {
      ...createPatchedRun(directory.split(sep).join('/'), 'stainlex.yml', posixConfigPath),
      inputPaths: [posixConfigPath],
    };
    const lintFixService = new LintFixService({
      lint: (): Promise<ILintWithInputs> => Promise.resolve(run),
      configFixPatchService: new AppendingConfigFixPatchService(),
    });
    const fileWatcher = new FakeFileWatcher();
    const { recorder, controller, watching } = startWatch(
      createService((lintRequest) => lintFixService.lintAndFix(lintRequest), fileWatcher),
    );

    await recorder.waitForReports(1);
    for (let index = 1; index <= lintFixMaxConsecutiveFixes; index += 1) {
      await flushPromises();
      fileWatcher.emitChange(posixConfigPath);
      await vi.advanceTimersByTimeAsync(watchDebounceMs);
      await recorder.waitForReports(index + 1);
    }

    expect(recorder.outcomes).toHaveLength(lintFixMaxConsecutiveFixes);
    expect(recorder.faults).toHaveLength(1);
    expect(recorder.faults[0]).toBeInstanceOf(LintFixNotConvergingException);
    expect(readFileSync(configPath, 'utf8')).toBe(
      `a: 1\n${'# patched\n'.repeat(lintFixMaxConsecutiveFixes)}`,
    );

    controller.abort();
    await watching;
  });

  it('three changes in 50 ms start one run, 200 ms after the last of them (trailing)', async () => {
    const fileWatcher = new FakeFileWatcher();
    const gate = createGatedLint(0);
    const { recorder, controller, watching } = startWatch(createService(gate.lint, fileWatcher));
    await recorder.waitForReports(1);
    await flushPromises();
    for (const gapMs of [25, 25, 0]) {
      fileWatcher.emitChange('/work/stainlex.yml');
      await vi.advanceTimersByTimeAsync(gapMs);
    }
    await vi.advanceTimersByTimeAsync(watchDebounceMs - 1);
    expect(gate.runCount).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(gate.runCount).toBe(2);
    await vi.advanceTimersByTimeAsync(watchDebounceMs * 5);
    expect(gate.runCount).toBe(2);

    controller.abort();
    await watching;
  });

  it('several changes during one run give exactly one follow-up run, and no more', async () => {
    const fileWatcher = new FakeFileWatcher();
    const gate = createGatedLint(2);
    const { recorder, controller, watching } = startWatch(createService(gate.lint, fileWatcher));
    await recorder.waitForReports(1);
    await flushPromises();
    fileWatcher.emitChange('/work/stainlex.yml');
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    expect(gate.runCount).toBe(2);
    for (let change = 0; change < 3; change += 1) {
      fileWatcher.emitChange('/work/stainlex.yml');
    }
    gate.finish();
    await recorder.waitForReports(2);
    await vi.advanceTimersByTimeAsync(watchDebounceMs - 1);
    expect(gate.runCount).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    await recorder.waitForReports(3);
    await vi.advanceTimersByTimeAsync(watchDebounceMs * 5);
    expect(gate.runCount).toBe(3);
    expect(recorder.outcomes).toHaveLength(3);

    controller.abort();
    await watching;
  });

  it('watches the candidate files before the first run, so a change during it is not missed', async () => {
    const fileWatcher = new FakeFileWatcher();
    const gate = createGatedLint(1);
    const { recorder, controller, watching } = startWatch(createService(gate.lint, fileWatcher));
    await flushPromises();
    expect(fileWatcher.watchedPathSets).toEqual([candidatePaths]);
    fileWatcher.emitChange('/work/.stainlex/workspace.json');
    gate.finish();
    await recorder.waitForReports(1);
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    expect(gate.runCount).toBe(2);

    controller.abort();
    await watching;
  });

  it('an abort during a run reports that run, then closes the watch', async () => {
    const fileWatcher = new FakeFileWatcher();
    const gate = createGatedLint(1);
    const { recorder, controller, watching } = startWatch(createService(gate.lint, fileWatcher));
    await flushPromises();
    controller.abort();
    expect(fileWatcher.closedCount).toBe(0);
    gate.finish();
    await watching;
    expect(recorder.outcomes).toHaveLength(1);
    expect(fileWatcher.closedCount).toBe(fileWatcher.watchedPathSets.length);
    expect(gate.runCount).toBe(1);
  });

  it('a run that throws is reported as a fault, and watching goes on with the files it watched', async () => {
    const fileWatcher = new FakeFileWatcher();
    const fault = new Error('a stainlex bug');
    const runs: Array<() => ILintWithInputs> = [
      (): ILintWithInputs => completeRun(['/work/stainlex.yml']),
      (): ILintWithInputs => {
        throw fault;
      },
      (): ILintWithInputs => completeRun(['/work/stainlex.yml', '/work/openapi.yml']),
    ];
    const lint = (): Promise<ILintWithInputs> => {
      const run = runs.shift();
      return run === undefined
        ? Promise.reject(new Error('one run too many'))
        : Promise.resolve().then(run);
    };
    const { recorder, controller, watching } = startWatch(createService(lint, fileWatcher));
    await recorder.waitForReports(1);
    await flushPromises();
    fileWatcher.emitChange('/work/stainlex.yml');
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    await recorder.waitForReports(2);
    await flushPromises();
    expect(recorder.faults).toEqual([fault]);
    expect(fileWatcher.watchedPathSets.at(-1)).toEqual(['/work/stainlex.yml']);
    fileWatcher.emitChange('/work/stainlex.yml');
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    await recorder.waitForReports(3);
    await flushPromises();
    expect(recorder.outcomes).toHaveLength(2);
    expect(fileWatcher.watchedPathSets.at(-1)).toEqual(['/work/openapi.yml', '/work/stainlex.yml']);

    controller.abort();
    await watching;
  });

  it('keeps every file it watched when a run stops before it has read them all, so the fixing edit is seen', async () => {
    const fileWatcher = new FakeFileWatcher();
    const runs: ILintWithInputs[] = [
      completeRun(['/work/openapi.yml', '/work/parts/pet.yml', '/work/stainlex.yml']),
      {
        outcome: passingOutcome,
        inputPaths: ['/work/stainlex.yml'],
        areInputPathsComplete: false,
        rootDirectory: '/',
        configPath: null,
      },
      completeRun(['/work/openapi.yml', '/work/stainlex.yml']),
    ];
    const lint = (): Promise<ILintWithInputs> => Promise.resolve(runs.shift() ?? completeRun([]));
    const { recorder, controller, watching } = startWatch(createService(lint, fileWatcher));
    for (const reportCount of [2, 3]) {
      await recorder.waitForReports(reportCount - 1);
      await flushPromises();
      fileWatcher.emitChange('/work/stainlex.yml');
      await vi.advanceTimersByTimeAsync(watchDebounceMs);
    }
    await recorder.waitForReports(3);
    await flushPromises();
    expect(fileWatcher.watchedPathSets).toEqual([
      candidatePaths,
      ['/work/openapi.yml', '/work/parts/pet.yml', '/work/stainlex.yml'],
      ['/work/openapi.yml', '/work/parts/pet.yml', '/work/stainlex.yml'],
      ['/work/openapi.yml', '/work/stainlex.yml'],
    ]);

    controller.abort();
    await watching;
  });

  it('keeps watching the candidate files when the first runs throw or find nothing', async () => {
    const fileWatcher = new FakeFileWatcher();
    const runs: Array<() => ILintWithInputs> = [
      (): ILintWithInputs => {
        throw new Error('a stainlex bug');
      },
      (): ILintWithInputs => ({
        outcome: passingOutcome,
        inputPaths: [],
        areInputPathsComplete: false,
        rootDirectory: '/',
        configPath: null,
      }),
    ];
    const lint = (): Promise<ILintWithInputs> =>
      Promise.resolve().then(runs.shift() ?? ((): ILintWithInputs => completeRun([])));
    const { recorder, controller, watching } = startWatch(createService(lint, fileWatcher));
    await recorder.waitForReports(1);
    await flushPromises();
    fileWatcher.emitChange('/work');
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    await recorder.waitForReports(2);
    await flushPromises();
    expect(fileWatcher.watchedPathSets).toEqual([candidatePaths, candidatePaths, candidatePaths]);

    controller.abort();
    await watching;
  });

  it('a watch that cannot be opened after a run is a fault, and the previous watch is kept', async () => {
    const fileWatcher = new FakeFileWatcher();
    const gate = createGatedLint(1);
    const openFailure = new Error('EMFILE: too many open files, watch');
    const { recorder, controller, watching } = startWatch(createService(gate.lint, fileWatcher));
    await flushPromises();
    fileWatcher.nextOpenFailure = openFailure;
    gate.finish();
    await recorder.waitForReports(2);
    await flushPromises();
    expect(recorder.faults).toEqual([openFailure]);
    expect(fileWatcher.closedCount).toBe(0);
    fileWatcher.emitChange('/work');
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    expect(gate.runCount).toBe(2);

    controller.abort();
    await watching;
  });

  it('a watcher error while watching is a fault, and watching goes on', async () => {
    const fileWatcher = new FakeFileWatcher();
    const gate = createGatedLint(0);
    const { recorder, controller, watching } = startWatch(createService(gate.lint, fileWatcher));
    await recorder.waitForReports(1);
    await flushPromises();
    const watcherError = new Error('EPERM: operation not permitted, watch');
    fileWatcher.emitError(watcherError);
    expect(recorder.faults).toEqual([watcherError]);
    fileWatcher.emitChange('/work/stainlex.yml');
    await vi.advanceTimersByTimeAsync(watchDebounceMs);
    expect(gate.runCount).toBe(2);

    controller.abort();
    await watching;
  });

  it('ends with the error when not even the first watch can be opened', async () => {
    const fileWatcher = new FakeFileWatcher();
    const openFailure = new Error('ENOSPC: System limit for number of file watchers reached');
    fileWatcher.nextOpenFailure = openFailure;
    const gate = createGatedLint(0);
    const { recorder, watching } = startWatch(createService(gate.lint, fileWatcher));

    await expect(watching).rejects.toBe(openFailure);
    expect(gate.runCount).toBe(0);
    expect(recorder.outcomes).toEqual([]);
  });
});
