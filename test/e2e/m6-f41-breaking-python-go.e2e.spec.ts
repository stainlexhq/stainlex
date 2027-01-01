import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  EnvService,
  type IChildProcessOutcome,
  type IDiffJsonReport,
} from '@stainlex/core';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ExitCode } from '../../apps/cli/src/enums/exit-code.enum.js';
import { createReleaseBreakFinder } from '../../packages/core/src/release.wiring.js';
import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { PYTHON_VERSION } from '../../tools/seed-python-wheelhouse.mjs';
import { planPyrightSeed } from '../../tools/seed-pyright.mjs';
import { startEgressSentinel } from '../support/egress-sentinel.mts';
import { replaceOnce } from '../support/replace-once.mjs';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { addOptionalParameter, renameModel } from '../support/spec-edits.mjs';
import {
  copyFixture,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runCli,
  runTool,
  testTimeoutMs,
} from './e2e-support.js';
import type { IF41DiffRun } from './interfaces/i-f41-diff-run.js';
import type { IF41LanguageCase } from './interfaces/i-f41-language-case.js';
import { f38Languages } from './m6-f38-languages.js';
import {
  commitOnNext,
  createReleaseServices,
  createSdkHistory,
  git,
  keepReleasePullRequest,
} from './m6-f38-release-support.js';
import { createCheckerVenv } from './python-typecheck-support.js';

/**
 * F41 acceptance 1 to 5 on Python and Go, end to end, as `m6-f41-breaking` has them on TypeScript: the built
 * `stainlex diff --breaking --sdk-repo` on the acme fixture, against an SDK repository that stainlex built and whose
 * baseline holds one test that names the model's type. The generated Go tests name none, so without that test only the
 * surface diff would see the rename there.
 *
 * - **Acceptance 3** commits the two builds as the release `v1.3.0` and `next`, finds the breaks as the action's
 *   `release` mode does (`createReleaseBreakFinder`) and opens the release PR on the scripted GitHub API.
 * - **The generated script** runs in the SDK repository as its workflow runs it. Rye, which has no offline install, is
 *   a stand-in that gives the seeded pyright the script's `rye run python -m pyright`; Go is the real one. No `GITHUB_`
 *   variable is left, so it runs as it would in the CI of any forge (D273).
 * - **Offline:** every child gets a proxy that records and refuses what is asked of a host beyond this machine.
 */
const scratchRoot = resolveSuiteScratchRoot('m6-f41-breaking-python-go');
const acmeFixture = join(repositoryRoot, 'test/fixtures/acme/m0');
const toPosix = (path: string): string => path.replaceAll('\\', '/');
const keepText = (text: string): string => text;

const languages: readonly IF41LanguageCase[] = [
  {
    target: 'python',
    configLine: 'python: { package_name: acme }',
    testPath: 'tests/api_resources/test_models.py',
    testText: [
      'from acme import Acme',
      'from acme.types import Account',
      '',
      '',
      'def test_created_account(client: Acme) -> None:',
      '    account: Account = client.accounts.create(name="name")',
      '    assert account.id',
      '',
    ].join('\n'),
    oldType: 'types.Account',
    newType: 'types.Customer',
    checkCommand: 'run python -m pyright',
  },
  {
    target: 'go',
    configLine:
      'go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go } }',
    testPath: 'models_test.go',
    testText: [
      'package acme_test',
      '',
      'import (',
      '\t"testing"',
      '',
      '\t"example.invalid/acme-go"',
      ')',
      '',
      'func TestAccountModel(t *testing.T) {',
      '\tvar account acme.Account',
      '\t_ = account.ID',
      '}',
      '',
    ].join('\n'),
    oldType: 'Account',
    newType: 'Customer',
    checkCommand: 'vet ./...',
  },
];

describe.each(languages)('F41 acceptance on $target', (language) => {
  const root = join(scratchRoot, language.target);
  let baseSdk = '';
  let renameRun: IF41DiffRun;
  let attempts: readonly string[] = [];

  /**
   * Writes the acme project for this target alone, with an edit to its config and its spec.
   *
   * @param name - its directory under the target's scratch directory.
   * @param editConfig - the edit to `stainlex.yml`.
   * @param editSpec - the edit to `openapi.yml`.
   * @returns the project's directory.
   */
  function writeProject(
    name: string,
    editConfig: (text: string) => string = keepText,
    editSpec: (text: string) => string = keepText,
  ): string {
    const directory = copyFixture(acmeFixture, join(root, name));
    writeFileSync(
      join(directory, '.stainlex/workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: { [language.target]: { output_path: `../out/${language.target}` } },
      }),
    );
    const configPath = join(directory, 'stainlex.yml');
    const config = replaceOnce(
      readFileSync(configPath, 'utf8'),
      'typescript: { package_name: acme }',
      language.configLine,
    );
    writeFileSync(configPath, editConfig(`${config}codeflow: { detect_breaking_changes: true }\n`));
    const specPath = join(directory, 'openapi.yml');
    writeFileSync(specPath, editSpec(readFileSync(specPath, 'utf8')));
    return directory;
  }

  /** Builds a project with the CLI and returns the SDK's directory. */
  async function buildSdk(project: string): Promise<string> {
    const outcome = await runCli(project, ['build', '--skip-tests']);
    if (outcome.exitCode !== 0) {
      throw new Error(`build exited ${String(outcome.exitCode)}:\n${outcome.output}`);
    }
    return join(project, 'out', language.target);
  }

  /** Commits an SDK, with the test that names the model's type, as a fresh repository's baseline. */
  function commitBaseline(name: string): string {
    const directory = copyFixture(baseSdk, join(root, name));
    mkdirSync(dirname(join(directory, language.testPath)), { recursive: true });
    writeFileSync(join(directory, language.testPath), language.testText);
    git(directory, ['init', '--quiet', '--initial-branch=main']);
    git(directory, ['add', '--all']);
    git(directory, ['commit', '--quiet', '-m', 'baseline']);
    return directory;
  }

  /**
   * Runs `diff main --breaking --sdk-repo` with the head's edits in the working tree, and records what any child
   * asked of a host beyond this machine.
   */
  async function runDiff(
    name: string,
    editConfig: (text: string) => string,
    editSpec: (text: string) => string = keepText,
  ): Promise<IF41DiffRun> {
    const project = writeProject(name);
    git(project, ['init', '--quiet', '--initial-branch=main']);
    git(project, ['add', '--all']);
    git(project, ['commit', '--quiet', '-m', 'baseline']);
    for (const [path, edit] of [
      ['stainlex.yml', editConfig],
      ['openapi.yml', editSpec],
    ] as const) {
      writeFileSync(join(project, path), edit(readFileSync(join(project, path), 'utf8')));
    }
    const sentinel = await startEgressSentinel();
    try {
      const args = [
        'diff',
        'main',
        '--breaking',
        '--sdk-repo',
        join(root, 'sdk'),
        '--format',
        'json',
      ];
      const { exitCode, stdout } = await runCli(project, args, testTimeoutMs, {
        ...sentinel.environment,
        NODE_USE_ENV_PROXY: '1',
      });
      attempts = [...attempts, ...sentinel.attempts.map((attempt) => attempt.target)];
      return { exitCode, stdout, report: JSON.parse(stdout) as IDiffJsonReport };
    } finally {
      await sentinel.stop();
    }
  }

  /** Lists the breaks of a report as `<target>:<symbol>`. */
  const listSymbols = (diagnostics: readonly IDiagnostic[]): string[] =>
    diagnostics.flatMap(({ location: { surface } }) =>
      surface === null ? [] : [`${surface.target}:${surface.symbol}`],
    );

  beforeAll(async () => {
    rmSync(root, { recursive: true, force: true });
    baseSdk = await buildSdk(writeProject('base'));
    commitBaseline('sdk');
    renameRun = await runDiff('rename', renameModel);
  }, testTimeoutMs * 2);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('f41-acceptance-1: a renamed model is caught by the surface diff and by the baseline compile check', () => {
    const { exitCode, report } = renameRun;
    const failures = report.diagnostics.filter(
      ({ code }) => code === 'Breaking/BaselineTestFailed',
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(report.targets[0]?.changes).toContainEqual({
      kind: 'renamed',
      path: language.newType,
      renamedFrom: language.oldType,
      verdict: 'breaking',
    });
    // The generated tests of Python name the type as well, so another file can fail too. A file's errors are one message.
    const ofTest = failures.filter(({ message }) =>
      message.startsWith(`The baseline test ${language.testPath} `),
    );
    expect(ofTest).toHaveLength(1);
    expect(ofTest[0]?.message).toContain('(symbol Account)');
  });

  it(
    'f41-acceptance-2: a new optional parameter is additive and breaks no baseline test',
    async () => {
      const { exitCode, report } = await runDiff('optional', keepText, addOptionalParameter);
      const verdicts = report.targets
        .flatMap(({ changes }) => changes)
        .map(({ verdict }) => verdict);

      expect(exitCode).toBe(ExitCode.success);
      expect(verdicts.length).toBeGreaterThan(0);
      expect(new Set(verdicts)).toEqual(new Set(['additive']));
      expect(listSymbols(report.diagnostics)).toEqual([]);
      expect(report.baselines.flatMap(({ checkedFiles }) => checkedFiles)).toContain(
        language.testPath,
      );
    },
    testTimeoutMs,
  );

  it(
    'f41-acceptance-3: a break at 1.3.0 gives a PR titled release: 2.0.0 that lists it',
    async () => {
      const headSdk = await buildSdk(writeProject('head', renameModel));
      const releaseLanguage = f38Languages.find(({ target }) => target === language.target);
      if (releaseLanguage === undefined) {
        throw new Error(`no release settings for ${language.target}`);
      }
      const history = createSdkHistory(join(root, 'history'), '1.3.0', releaseLanguage, baseSdk);
      commitOnNext(history, 'fix(api): api update', headSdk);
      const runner = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
      const breaks = await createReleaseBreakFinder(
        runner,
        new GitRepositoryService(runner, 'git'),
      ).findBreaks({
        repositoryPath: history.clonePath,
        baseRevision: 'v1.3.0',
        headRevision: 'next',
        targetName: language.target,
        suppressionRules: [],
      });
      const api = await startScriptedGithubApi();
      try {
        const services = createReleaseServices(api, {
          now: () => new Date('2027-01-01T10:00:00Z'),
        });
        await keepReleasePullRequest(
          history,
          services,
          new DiagnosticCollector(diagnosticCatalogue),
          { breaks: breaks ?? [] },
        );

        const [pull] = api.listPulls('o', 'r');
        expect(breaks?.map(({ symbol }) => symbol)).toContain(
          `${language.target}:${language.newType}`,
        );
        expect(pull?.title).toBe('release: 2.0.0');
        expect(pull?.body).toContain(`\`${language.target}:${language.newType}\``);
      } finally {
        await api.stop();
      }
    },
    testTimeoutMs * 2,
  );

  it(
    'f41-acceptance-4: a second run prints the same bytes, and neither asks anything of the network',
    async () => {
      const again = await runDiff('rename-in-another-directory', renameModel);

      expect(again.stdout).toBe(renameRun.stdout);
      expect(attempts).toEqual([]);
    },
    testTimeoutMs,
  );

  it(
    'f41-acceptance-5: an acknowledged break does not fail the check and is listed with its reason',
    async () => {
      const symbols = listSymbols(renameRun.report.diagnostics);
      const ignored = symbols.map(
        (symbol) => `      - { location: '${symbol}', reason: renamed on purpose }\n`,
      );
      const { exitCode, report } = await runDiff(
        'acknowledged',
        (text) =>
          `${renameModel(text)}diagnostics:\n  ignored:\n    Breaking/SurfaceChanged:\n${ignored.join('')}    Breaking/BaselineTestFailed:\n      - { reason: renamed on purpose }\n`,
      );

      expect(symbols.length).toBeGreaterThan(0);
      expect(exitCode).toBe(ExitCode.success);
      expect(listSymbols(report.diagnostics)).toEqual([]);
      expect(listSymbols(report.acknowledged.map(({ diagnostic }) => diagnostic))).toEqual(symbols);
      expect(new Set(report.acknowledged.map(({ reason }) => reason))).toEqual(
        new Set(['renamed on purpose']),
      );
    },
    testTimeoutMs,
  );

  it(
    'the script of the generated workflow, with nothing of GitHub, fails on the renamed model and passes on the added parameter',
    async () => {
      const repository = commitBaseline('workflow');
      const base = git(repository, ['rev-parse', 'HEAD']);
      const stubs = join(root, 'stubs');
      if (language.target === 'python') {
        mkdirSync(stubs, { recursive: true });
        const venvPython = await createCheckerVenv(root, PYTHON_VERSION);
        const pyright = `'${toPosix(process.execPath)}' '${toPosix(planPyrightSeed(repositoryRoot).entryPath)}'`;
        writeFileSync(
          join(stubs, 'rye'),
          `#!/usr/bin/env bash\n[[ "$*" == "${language.checkCommand}" ]] || exit 9\nexec ${pyright} --pythonpath '${toPosix(venvPython)}'\n`,
          { mode: 0o755 },
        );
      }
      /** Puts a head's SDK in place of the repository's files, its tests among them, and runs the script. */
      const runScript = async (headSdk: string): Promise<IChildProcessOutcome> => {
        git(repository, ['rm', '-r', '--quiet', '--cached', '.']);
        git(repository, ['clean', '-d', '--force', '--quiet', '-x']);
        cpSync(headSdk, repository, { recursive: true });
        return runTool(
          'bash',
          [
            '-c',
            `unset "\${!GITHUB_@}"; if env | grep -q "^GITHUB_"; then exit 8; fi; stubs='${toPosix(stubs)}'; if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi; PATH="$stubs:$PATH" exec bash ./scripts/detect-breaking-changes ${base}`,
          ],
          repository,
          { ...resolveSeededCheckEnvironment(repositoryRoot), GITHUB_SHA: 'of the caller' },
        );
      };

      const broken = await runScript(await buildSdk(writeProject('script-rename', renameModel)));
      expect(broken.exitCode, broken.output).not.toBe(0);
      expect(broken.output).toMatch(/Account/u);
      const added = await runScript(
        await buildSdk(writeProject('script-optional', keepText, addOptionalParameter)),
      );
      expect(added.exitCode, added.output).toBe(0);
    },
    testTimeoutMs * 2,
  );
});
