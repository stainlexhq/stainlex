import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from 'node:process';

import { ChildProcessService, childProcessKillGraceMs, EnvService } from '@stainlex/core';
import {
  BaselineCompileCheckService,
  BreakingClassifierService,
  CompatibilityVerdict,
  GoCompatibilityRules,
  goBaselineCheckCommands,
  GoSurfaceReader,
  type IBaselineCompileOutcome,
  type IBreakingClassification,
  type ICompatibilityRules,
  type ISurfaceReader,
  PythonCompatibilityRules,
  pythonBaselineCheckCommands,
  PythonSurfaceReader,
  SurfaceChangeKind,
  SurfaceDiffService,
} from '@stainlex/surface';
import { GitRepositoryService } from '@stainlex/repo';
import { type IToolchain, type IToolCommand, ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  type IDiagnostic,
} from '../../packages/diagnostics/src/index.js';
import { ExitCode } from '../../apps/cli/src/enums/exit-code.enum.js';
import type { IDiffJsonReport } from '../../packages/core/src/index.js';
import { replaceOnce } from '../support/replace-once.mjs';
import { addOptionalParameter, renameModel } from '../support/spec-edits.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runCli, testTimeoutMs } from './e2e-support.js';

/**
 * F41 on the Python and Go pinned bases with scripted heads, end to end (M6 task 547): the target's real surface
 * reader, compatibility rules and baseline compile check run over a pinned Stainless-generated SDK
 * and a head made from it by one known edit.
 *
 * @remarks
 * - The base is a pinned SDK in the reference cache, anthropic-sdk-python 0.90.0 and hypeman-go
 *   0.21.0, read in place and never changed. The cache holds the second tags of the observed pairs
 *   (task 531, section 6) as `api.md` only, so a head is the base with one edit in a scratch copy.
 *   The Python break renames `Messages.count_tokens`, the Go break renames `HealthService.Check`:
 *   a method gone from its old name, the kind of break 531 observed, which the surface diff reports
 *   as a rename.
 * - The additive heads add one optional parameter: a keyword to `models.retrieve`, a field to
 *   `VolumeListParams`.
 * - The baseline compile check needs pyright (Python) and the module cache of the SDK's
 *   dependencies (Go). With `STAINLEX_E2E_TOOLCHAINS=1` a missing one fails the suite, naming the fix.
 *   Without it the case is skipped, and its title names the blocker and the task that owns the
 *   install; nothing is faked.
 * - The writer cases, which diff a spec's head build, are skipped until the target's writer is
 *   shipped (Python: M5a, Go: M5b), then run unchanged. A missing CLI build or a crashing CLI fails
 *   the suite; only a target absent from the diff's result means "not shipped".
 * - Follow-up: the real second tags of task 531's pairs are not cached (`api.md` only); caching them
 *   replaces each scripted head (see the plan's dated line under Task 547).
 */

const scratchRoot = resolveSuiteScratchRoot('m6-f41-readers');
const referenceCache = join(repositoryRoot, 'test/reference/.cache');
const specRepositoryFixture = join(repositoryRoot, 'test/fixtures/acme/m0');

/** The Python the surface goldens are generated with (ON-31), and the Go (`goGoldenToolchainVersion`). */
const goldenPythonVersion = '3.13.5';

/** The identity and instant every fixture commit gets, so its SHA is reproducible. */
const fixedCommitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'stainlex fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'stainlex fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

/** One edit to a file of an SDK copy. */
interface IFileEdit {
  /** The file's path below the SDK's root, with forward slashes. */
  path: string;
  /** Returns the file's new text; it throws when the edit does not apply. */
  edit: (text: string) => string;
}

/** What one expected change looks like in the classified result: the kind, path and verdict. */
interface IExpectedChange {
  kind: SurfaceChangeKind;
  path: string;
  verdict: CompatibilityVerdict;
}

/** What a target needs: its pinned base, its two scripted heads and what each must classify as. */
interface IReaderTarget {
  /** The target's name in the surface and the CLI. */
  target: string;
  /** The pinned SDK's directory in the reference cache. */
  cacheDirectory: string;
  /** The reader, over the machine's toolchain. */
  reader: ISurfaceReader;
  /** The target's compatibility rules. */
  rules: ICompatibilityRules;
  /** The target's baseline check commands. */
  checkCommands: readonly IToolCommand[];
  /** The edits that make the breaking head. */
  breakingEdits: readonly IFileEdit[];
  /** The edits that make the additive head. */
  additiveEdits: readonly IFileEdit[];
  /** The breaking head's changes, which must be the whole of them. */
  expectedBreaks: readonly IExpectedChange[];
  /** The additive head's changes, which must be the whole of them. */
  expectedAdditive: readonly IExpectedChange[];
  /** The baseline test file and symbol the break must fail, when the check can run. */
  expectedBaselineFailure: IExpectedBaselineFailure;
  /** What stops the baseline compile check from running on this machine, or `null` when nothing does. */
  findBaselineCheckBlocker: () => string | null;
  /** The fix a failing run names when `STAINLEX_E2E_TOOLCHAINS=1` and the check cannot run. */
  baselineCheckFix: string;
  /** The task that owns installing what the check needs, named in the skip title. */
  baselineCheckOwner: string;
  /** The milestone whose task ships the target's writer, named in the writer cases' titles. */
  writerOwner: string;
  /**
   * The target's config entry for the writer cases. The Go writer needs a module path (F23), so the Go
   * entry names one through `go_module_path_override` (settled when Go shipped, task 520-G).
   */
  targetConfig: string;
}

/** The baseline test failure a break must cause. */
interface IExpectedBaselineFailure {
  testFile: string;
  symbol: string;
}

/** What a baseline compile check found and raised. */
interface IBaselineRun {
  outcome: IBaselineCompileOutcome;
  diagnostics: readonly IDiagnostic[];
}

/** A head and the base classified against it, twice, so the two results can be compared. */
interface IClassifiedPair {
  classification: IBreakingClassification;
  classificationAgain: IBreakingClassification;
  headDirectory: string;
}

/**
 * Replaces every occurrence of a text, failing when the count differs from what the edit expects.
 *
 * @param text - the file's text.
 * @param needle - the exact text to replace.
 * @param replacement - what replaces each occurrence.
 * @param count - how many occurrences the file must hold.
 * @returns the patched text.
 * @throws Error when the file holds a different number of occurrences.
 */
function replaceExactly(text: string, needle: string, replacement: string, count: number): string {
  const found = text.split(needle).length - 1;
  if (found !== count) {
    throw new Error(
      `The fixture patch expects ${String(count)} of ${JSON.stringify(needle)}, found ${String(found)}.`,
    );
  }
  return text.replaceAll(needle, replacement);
}

/**
 * Finds the uv-managed CPython the Python goldens are generated with.
 *
 * @returns the interpreter's path.
 * @throws Error naming the uv command when that Python is not installed.
 */
function findGoldenInterpreter(): string {
  const found = spawnSync('uv', ['python', 'find', goldenPythonVersion, '--offline'], {
    encoding: 'utf8',
  });
  if (found.status !== 0) {
    throw new Error(
      `CPython ${goldenPythonVersion} is not installed. Run \`uv python install ${goldenPythonVersion}\` once (it needs the network); \`uv python find ${goldenPythonVersion} --offline\` must find it.`,
    );
  }
  return found.stdout.trim();
}

/** Set to `1` to make a missing pyright or Go module cache fail the suite instead of skipping its case. */
const toolchainsRequired = env.STAINLEX_E2E_TOOLCHAINS === '1';

const pythonExecutable = findGoldenInterpreter();
const toolchain: IToolchain = {
  resolve: (kind) => (kind === ToolchainKind.python ? pythonExecutable : 'go'),
};
const processRunner = new ChildProcessService(new EnvService(), childProcessKillGraceMs * 5);

/**
 * Says why pyright cannot run, if it cannot.
 *
 * @returns the reason, or `null` when the golden interpreter has pyright.
 */
function findPyrightBlocker(): string | null {
  const probe = spawnSync(pythonExecutable, ['-m', 'pyright', '--version'], { encoding: 'utf8' });
  return probe.status === 0
    ? null
    : 'pyright is not installed for the golden CPython (python -m pyright fails offline)';
}

/**
 * Says why the reference Go SDK cannot be compiled, if it cannot: its dependencies are not in the
 * module cache, and the check never fetches.
 *
 * @param cacheDirectory - the pinned SDK's directory.
 * @returns the reason, or `null` when `go list -deps -test` resolves every package offline.
 */
function findGoModulesBlocker(cacheDirectory: string): string | null {
  const probe = spawnSync('go', ['list', '-deps', '-test', './...'], {
    cwd: join(referenceCache, cacheDirectory),
    encoding: 'utf8',
    env: { ...env, GOPROXY: 'off', GOFLAGS: '-mod=readonly' },
  });
  return probe.status === 0
    ? null
    : `the module cache of ${cacheDirectory} is empty (go list -deps fails with GOPROXY=off)`;
}

const targets: readonly IReaderTarget[] = [
  {
    target: 'python',
    cacheDirectory: 'anthropic-sdk-python-0.90.0-source',
    reader: new PythonSurfaceReader(toolchain, processRunner),
    rules: new PythonCompatibilityRules(),
    checkCommands: pythonBaselineCheckCommands,
    breakingEdits: [
      {
        path: 'src/anthropic/resources/messages/messages.py',
        edit: (text) =>
          replaceExactly(
            replaceExactly(
              replaceExactly(text, 'def count_tokens(', 'def count_tokens_estimate(', 2),
              'self.count_tokens = ',
              'self.count_tokens_estimate = ',
              4,
            ),
            'messages.count_tokens,',
            'messages.count_tokens_estimate,',
            4,
          ),
      },
    ],
    additiveEdits: [
      {
        path: 'src/anthropic/resources/models.py',
        edit: (text) =>
          replaceExactly(
            text,
            'def retrieve(\n        self,\n        model_id: str,\n        *,\n',
            'def retrieve(\n        self,\n        model_id: str,\n        *,\n        note: str | Omit = omit,\n',
            2,
          ),
      },
    ],
    expectedBreaks: [
      {
        kind: SurfaceChangeKind.renamed,
        path: 'Anthropic.messages.count_tokens_estimate',
        verdict: CompatibilityVerdict.breaking,
      },
      {
        kind: SurfaceChangeKind.renamed,
        path: 'AsyncAnthropic.messages.count_tokens_estimate',
        verdict: CompatibilityVerdict.breaking,
      },
    ],
    expectedAdditive: [
      {
        kind: SurfaceChangeKind.changed,
        path: 'Anthropic.models.retrieve',
        verdict: CompatibilityVerdict.additive,
      },
      {
        kind: SurfaceChangeKind.changed,
        path: 'AsyncAnthropic.models.retrieve',
        verdict: CompatibilityVerdict.additive,
      },
    ],
    expectedBaselineFailure: {
      testFile: 'tests/api_resources/test_messages.py',
      symbol: 'count_tokens',
    },
    findBaselineCheckBlocker: findPyrightBlocker,
    baselineCheckFix:
      'Install pyright for the golden interpreter: uv pip install pyright --python <uv python find 3.13.5>',
    baselineCheckOwner: "pyright, pending the user's toolchain install (M5a)",
    writerOwner: 'M5a',
    targetConfig: '{ package_name: acme }',
  },
  {
    target: 'go',
    cacheDirectory: 'hypeman-go-0.21.0-source',
    reader: new GoSurfaceReader(toolchain, processRunner),
    rules: new GoCompatibilityRules(),
    checkCommands: goBaselineCheckCommands,
    breakingEdits: [
      {
        path: 'health.go',
        edit: (text) =>
          replaceOnce(text, 'func (r *HealthService) Check(', 'func (r *HealthService) Probe('),
      },
    ],
    additiveEdits: [
      {
        path: 'volume.go',
        edit: (text) =>
          replaceOnce(
            text,
            'type VolumeListParams struct {\n',
            'type VolumeListParams struct {\n\t// Filter volumes by name prefix.\n\tPrefix param.Opt[string] `query:"prefix,omitzero" json:"-"`\n',
          ),
      },
    ],
    expectedBreaks: [
      {
        kind: SurfaceChangeKind.renamed,
        path: 'HealthService#Probe',
        verdict: CompatibilityVerdict.breaking,
      },
    ],
    expectedAdditive: [
      {
        kind: SurfaceChangeKind.added,
        path: 'VolumeListParams#Prefix',
        verdict: CompatibilityVerdict.additive,
      },
    ],
    expectedBaselineFailure: { testFile: 'health_test.go', symbol: 'Check' },
    findBaselineCheckBlocker: () => findGoModulesBlocker('hypeman-go-0.21.0-source'),
    baselineCheckFix:
      'Fill the module cache: run `go mod download` in test/reference/.cache/hypeman-go-0.21.0-source once (needs the network), or use the M5b Go seed',
    baselineCheckOwner: 'Go module cache, M5b seed',
    writerOwner: 'M5b',
    targetConfig:
      '{ package_name: acme, options: { go_module_path_override: example.invalid/acme-go } }',
  },
];

/**
 * Runs git in a directory with the fixed commit identity and none of the variables a git hook exports.
 *
 * @param directory - where it runs.
 * @param args - the arguments.
 * @throws Error when git fails.
 */
function git(directory: string, args: readonly string[]): void {
  const inherited = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
    cwd: directory,
    env: { ...inherited, ...fixedCommitEnvironment },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

/**
 * Copies a directory into a fresh one and commits it to `main`.
 *
 * @param source - the directory to copy.
 * @param directory - the repository's directory, created.
 * @returns the repository's directory.
 */
function commitCopy(source: string, directory: string): string {
  cpSync(source, directory, { recursive: true });
  git(directory, ['init', '-b', 'main']);
  git(directory, ['add', '-A']);
  git(directory, ['commit', '-m', 'baseline']);
  return directory;
}

/**
 * Builds a spec repository that configures a target besides TypeScript, commits it and applies the
 * head's edits to its working tree.
 *
 * @param pair - the target.
 * @param directory - the repository's directory, created.
 * @param edits - the head's edit to each file, by path.
 * @returns the repository's directory.
 */
function createWriterSpecRepository(
  pair: IReaderTarget,
  directory: string,
  edits: Readonly<Record<string, (text: string) => string>>,
): string {
  cpSync(specRepositoryFixture, directory, { recursive: true });
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(
    configPath,
    replaceOnce(
      readFileSync(configPath, 'utf8'),
      '  typescript: { package_name: acme }',
      `  typescript: { package_name: acme }\n  ${pair.target}: ${pair.targetConfig}`,
    ),
  );
  git(directory, ['init', '-b', 'main']);
  git(directory, ['add', '-A']);
  git(directory, ['commit', '-m', 'baseline']);
  for (const [path, edit] of Object.entries(edits)) {
    const file = join(directory, path);
    writeFileSync(file, edit(readFileSync(file, 'utf8')));
  }
  return directory;
}

/**
 * Runs the built CLI's plain `diff main --format json` over a spec repository with a head edit and
 * removes the repository on every path.
 *
 * @param pair - the target.
 * @param name - the repository's directory name under the target's scratch directory.
 * @param edits - the head's edit to each file, by path.
 * @returns the parsed result, or `null` when the CLI did not succeed.
 */
async function runWriterDiff(
  pair: IReaderTarget,
  name: string,
  edits: Readonly<Record<string, (text: string) => string>>,
): Promise<IDiffJsonReport | null> {
  const directory = join(scratchRoot, pair.target, name);
  try {
    mkdirSync(directory, { recursive: true });
    createWriterSpecRepository(pair, directory, edits);
    const outcome = await runCli(directory, ['diff', 'main', '--format', 'json']);
    return outcome.exitCode === ExitCode.success
      ? (JSON.parse(outcome.stdout) as IDiffJsonReport)
      : null;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Finds out whether the target's writer is shipped: a diff of a renamed model lists the target only
 * when the core builds it. A preview writer, or none, is not built.
 *
 * @param pair - the target.
 * @returns whether the diff names the target.
 */
function isWriterShipped(pair: IReaderTarget): boolean {
  const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
  if (!existsSync(cliPath)) {
    throw new Error(`The CLI is not built at ${cliPath}. Run pnpm build first.`);
  }
  const directory = join(scratchRoot, pair.target, 'probe');
  try {
    mkdirSync(directory, { recursive: true });
    createWriterSpecRepository(pair, directory, { 'stainless.yml': renameModel });
    const probe = spawnSync(process.execPath, [cliPath, 'diff', 'main', '--format', 'json'], {
      cwd: directory,
      encoding: 'utf8',
    });
    if (probe.status !== ExitCode.success) {
      throw new Error(
        `The ${pair.target} writer probe failed, exit ${String(probe.status)}: ${probe.stderr}`,
      );
    }
    return (JSON.parse(probe.stdout) as IDiffJsonReport).targets.some(
      ({ target }) => target === pair.target,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe.each(targets)('F41 on the $target pinned base and scripted head', (pair) => {
  const baseDirectory = join(referenceCache, pair.cacheDirectory);
  const targetScratch = join(scratchRoot, pair.target);
  const classifier = new BreakingClassifierService(new SurfaceDiffService(), [pair.rules]);
  const baselineBlocker = pair.findBaselineCheckBlocker();
  if (baselineBlocker !== null && toolchainsRequired) {
    throw new Error(`STAINLEX_E2E_TOOLCHAINS=1 but ${baselineBlocker}. ${pair.baselineCheckFix}`);
  }
  const isShipped = isWriterShipped(pair);
  let breaking: IClassifiedPair;
  let additive: IClassifiedPair;

  /**
   * Makes a head from the pinned SDK with one set of edits and classifies it against the pinned SDK
   * twice, each time from a fresh read of both.
   *
   * @param name - the head's directory name under the target's scratch directory.
   * @param edits - the edits that make it.
   * @returns the head's directory and both classifications.
   */
  async function classifyHead(name: string, edits: readonly IFileEdit[]): Promise<IClassifiedPair> {
    const headDirectory = join(targetScratch, name);
    cpSync(baseDirectory, headDirectory, { recursive: true });
    for (const { path, edit } of edits) {
      const file = join(headDirectory, path);
      writeFileSync(file, edit(readFileSync(file, 'utf8')));
    }
    const classify = async (): Promise<IBreakingClassification> =>
      classifier.classify(
        await pair.reader.read(baseDirectory),
        await pair.reader.read(headDirectory),
      );
    return {
      classification: await classify(),
      classificationAgain: await classify(),
      headDirectory,
    };
  }

  /**
   * Runs the target's baseline compile check: the pinned SDK committed as a repository's baseline,
   * its tests laid over a head's output.
   *
   * @param name - the repository's directory name under the target's scratch directory.
   * @param headDirectory - the head's output.
   * @returns the failures it found and the diagnostics it raised.
   */
  async function checkBaseline(name: string, headDirectory: string): Promise<IBaselineRun> {
    const repositoryPath = commitCopy(baseDirectory, join(targetScratch, name));
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const service = new BaselineCompileCheckService(
      new GitRepositoryService(processRunner, 'git'),
      processRunner,
      toolchain,
      { timeoutMs: testTimeoutMs, outputLimitChars: 1_000_000 },
    );
    const outcome = await service.check(
      {
        target: pair.target,
        reader: pair.reader,
        newOutputDirectory: headDirectory,
        buildConfigFiles: null,
        baseConfigFiles: null,
        checkCommands: pair.checkCommands,
        repositoryPath,
        releaseBranch: 'main',
      },
      collector,
    );
    return { outcome, diagnostics: collector.list() };
  }

  beforeAll(async () => {
    rmSync(targetScratch, { recursive: true, force: true });
    breaking = await classifyHead('breaking', pair.breakingEdits);
    additive = await classifyHead('additive', pair.additiveEdits);
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(targetScratch, { recursive: true, force: true });
  });

  it('the known break is breaking, and it makes the result breaking', () => {
    const { classification } = breaking;

    expect(classification.isBreaking).toBe(true);
    expect(
      classification.changes.map(({ change, verdict }) => ({
        kind: change.kind,
        path: change.path,
        verdict,
      })),
    ).toEqual(pair.expectedBreaks);
  });

  it('a known additive change is additive and breaks nothing', () => {
    const { classification } = additive;

    expect(classification.isBreaking).toBe(false);
    expect(
      classification.changes.map(({ change, verdict }) => ({
        kind: change.kind,
        path: change.path,
        verdict,
      })),
    ).toEqual(pair.expectedAdditive);
  });

  it('two reads of the same base and head classify to the same bytes', () => {
    expect(JSON.stringify(breaking.classificationAgain)).toBe(
      JSON.stringify(breaking.classification),
    );
    expect(JSON.stringify(additive.classificationAgain)).toBe(
      JSON.stringify(additive.classification),
    );
    expect(JSON.stringify(breaking.classification)).not.toContain(
      scratchRoot.replaceAll('\\', '/'),
    );
  });

  it.skipIf(baselineBlocker !== null)(
    `the baseline compile check fails the break's test and passes the additive one${baselineBlocker === null ? '' : ` [skipped: ${pair.baselineCheckOwner}]`}`,
    async () => {
      const broken = await checkBaseline('baseline-breaking', breaking.headDirectory);
      const compatible = await checkBaseline('baseline-additive', additive.headDirectory);

      expect(
        broken.outcome.failures.map(({ testFile, symbol }) => ({ testFile, symbol })),
      ).toContainEqual(pair.expectedBaselineFailure);
      expect(JSON.stringify(broken)).not.toContain('stainlex-baseline-');
      expect(compatible.outcome.failures).toEqual([]);
      expect(compatible.diagnostics).toEqual([]);
    },
    testTimeoutMs,
  );

  it.skipIf(!isShipped)(
    `the writer case: a renamed model in the spec is a breaking change on the target${isShipped ? '' : ` [skipped until ${pair.writerOwner} ships the writer]`}`,
    async () => {
      const report = await runWriterDiff(pair, 'rename', { 'stainless.yml': renameModel });
      const changes = report?.targets.find(({ target }) => target === pair.target)?.changes ?? [];

      expect(changes.map(({ verdict }) => verdict)).toContain(CompatibilityVerdict.breaking);
    },
    testTimeoutMs,
  );

  it.skipIf(!isShipped)(
    `the writer case: a new optional parameter in the spec is additive on the target${isShipped ? '' : ` [skipped until ${pair.writerOwner} ships the writer]`}`,
    async () => {
      const report = await runWriterDiff(pair, 'optional', {
        'openapi.yml': addOptionalParameter,
      });
      const changes = report?.targets.find(({ target }) => target === pair.target)?.changes ?? [];

      expect(changes.length).toBeGreaterThan(0);
      expect(changes.map(({ verdict }) => verdict)).not.toContain(CompatibilityVerdict.breaking);
      expect(changes.map(({ verdict }) => verdict)).toContain(CompatibilityVerdict.additive);
    },
    testTimeoutMs,
  );
});
