import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore, EnvService, type IBuildOutcome } from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The ten spec variants: `04` adds fields to `Account`, `05` also rewords its `nickname` doc. */
const variantsDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/repo/spec-variants/', import.meta.url),
);

/** The generated file that declares `Account`. */
const accountsPath = 'src/resources/accounts.ts';

/**
 * Core's `mergedConfigBranch` (F37 and F40, the config branch's merge into its parent, as the
 * action's `merge` mode passes `merge_branch`) through the real pipeline: the acme fixture, whose
 * TypeScript output path is a local clone of a local bare repository named `acme/acme-sdk.git`, as
 * in `build-integrate.acceptance.spec.ts`. Config branch `feature-x` is built through the CLI, given
 * a custom file, and merged into `next` by a pushing build, whose copy the production `tsc` vets.
 * Each test runs two integrating builds or more, so the limit is raised.
 */
describe(
  'build --integrate with mergedConfigBranch: a config branch merged into next after the integration',
  { timeout: 180_000 },
  () => {
    let root: string;
    let workspace: string;
    let clone: string;
    let remote: string;

    /**
     * Runs git in a directory in an isolated environment, so no `GIT_*` variable a git hook exported
     * reaches it.
     *
     * @param cwd - where it runs.
     * @param args - the subcommand and its arguments.
     * @returns what it printed on stdout, trimmed.
     */
    function git(cwd: string, args: readonly string[]): string {
      const child = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
        cwd,
        encoding: 'utf8',
        env: new EnvService().resolveIsolatedEnvironment({
          GIT_AUTHOR_NAME: 'spec',
          GIT_AUTHOR_EMAIL: 'spec@example.invalid',
          GIT_COMMITTER_NAME: 'spec',
          GIT_COMMITTER_EMAIL: 'spec@example.invalid',
        }),
      });
      expect(child.status, `git ${args.join(' ')}: ${child.stderr}`).toBe(0);
      return child.stdout.trim();
    }

    /**
     * Builds config branch feature-x through the CLI.
     *
     * @returns the exit code.
     */
    function buildFeature(): Promise<ExitCode> {
      return new CliProgramService(
        () =>
          createStainlexCore({
            clock: { now: () => new Date(0) },
            random: { nextFloat: () => 0.5 },
          }),
        new CapturingReporter(),
        new ExitCodeService(),
        new FakeHostProcess(),
      ).run(
        [
          'node',
          'stainlex',
          'build',
          '--integrate',
          '--skip-tests',
          '--config-branch',
          'feature-x',
        ],
        workspace,
      );
    }

    /**
     * Builds config branch feature-x through the CLI, then commits a custom file on feature-x.
     *
     * @param content - the custom file's content.
     */
    async function buildFeatureWithCustomFile(content: string): Promise<void> {
      expect(await buildFeature()).toBe(ExitCode.success);
      git(clone, ['checkout', '--quiet', 'feature-x']);
      mkdirSync(join(clone, 'src', 'lib'), { recursive: true });
      writeFileSync(join(clone, 'src', 'lib', 'feature.ts'), content);
      git(clone, ['add', 'src/lib/feature.ts']);
      git(clone, ['commit', '--quiet', '-m', 'feature custom code']);
      git(clone, ['checkout', '--quiet', 'main']);
    }

    /**
     * Edits the generated accounts file on a branch of the clone, then returns to `main`.
     *
     * @param branch - the branch.
     * @param before - what runs on the branch first, in order.
     * @param edit - makes the new text from the old one.
     * @param message - the commit message.
     */
    function editAccounts(
      branch: string,
      before: ReadonlyArray<readonly string[]>,
      edit: (text: string) => string,
      message: string,
    ): void {
      git(clone, ['checkout', '--quiet', branch]);
      for (const gitArguments of before) {
        git(clone, gitArguments);
      }
      const text = readFileSync(join(clone, accountsPath), 'utf8');
      expect(edit(text)).not.toBe(text);
      writeFileSync(join(clone, accountsPath), edit(text));
      git(clone, ['add', accountsPath]);
      git(clone, ['commit', '--quiet', '-m', message]);
      git(clone, ['checkout', '--quiet', 'main']);
    }

    /**
     * Runs `build --integrate --push` through core, as the action does.
     *
     * @param mergedConfigBranch - the config branch its `merge` mode merges: feature-x by default,
     *   `null` for a build that merges none.
     * @param onBuilt - runs once the targets are built, before anything is committed or integrated.
     * @returns the build's outcome.
     */
    function buildMerging(
      mergedConfigBranch: string | null = 'feature-x',
      onBuilt?: () => void,
    ): Promise<IBuildOutcome> {
      return createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      }).build({
        startDirectory: workspace,
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
        failOn: FailOnThreshold.error,
        isTestStepSkipped: true,
        isIntegrating: true,
        isPushing: true,
        isResuming: false,
        mergedConfigBranch: mergedConfigBranch ?? undefined,
        commitMessageSource: {
          resolveMessages: () => {
            onBuilt?.();
            return Promise.resolve(new Map());
          },
        },
      });
    }

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'stainlex-merge-config-branch-spec-'));
      workspace = join(root, 'workspace');
      cpSync(fixtureDirectory, workspace, { recursive: true });
      const configPath = join(workspace, 'stainlex.yml');
      writeFileSync(
        configPath,
        replaceOnce(
          readFileSync(configPath, 'utf8'),
          'typescript: { package_name: acme }',
          'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }',
        ),
      );
      remote = join(root, 'remotes', 'acme', 'acme-sdk.git');
      mkdirSync(remote, { recursive: true });
      git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
      git(remote, ['config', 'receive.denyNonFastForwards', 'true']);
      clone = join(workspace, 'out', 'typescript');
      mkdirSync(clone, { recursive: true });
      git(clone, ['init', '--quiet', '--initial-branch=main']);
      writeFileSync(join(clone, 'README.md'), '# acme\n');
      git(clone, ['add', '--all']);
      git(clone, ['commit', '--quiet', '-m', 'first']);
      git(clone, ['branch', 'generated']);
      writeFileSync(join(clone, 'custom.ts'), 'export const custom = 1;\n');
      git(clone, ['add', '--all']);
      git(clone, ['commit', '--quiet', '-m', 'custom code']);
      git(clone, ['branch', 'next']);
      git(clone, ['remote', 'add', 'origin', remote]);
      git(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it("copies feature-x's custom code onto next once it passes the type check, and pushes next", async () => {
      await buildFeatureWithCustomFile('export const feature = 1;\n');

      const outcome = await buildMerging();

      expect(outcome.error).toBeNull();
      expect(git(clone, ['show', 'next:src/lib/feature.ts'])).toBe('export const feature = 1;');
      expect(
        git(clone, [
          'log',
          '-1',
          '--format=%(trailers:key=Stainlex-Config-Branch-Commit,valueonly)',
          'next',
        ]),
      ).toBe(`feature-x ${git(clone, ['rev-parse', 'feature-x'])}`);
      expect(git(remote, ['rev-parse', 'next'])).toBe(git(clone, ['rev-parse', 'next']));
    });

    it('f37-acceptance-4: a conflict resolved on feature-x opens no review in the build that merges feature-x', async () => {
      const customDoc = 'The nickname, as the dashboard shows it.';
      const useSpec = (variant: string): void => {
        cpSync(join(variantsDirectory, `openapi-${variant}.yml`), join(workspace, 'openapi.yml'));
      };
      useSpec('04');
      expect((await buildMerging(null)).error).toBeNull();
      editAccounts('next', [], (text) => text.replace('The nickname.', customDoc), 'custom doc');
      useSpec('05');
      expect(await buildFeature()).toBe(ExitCode.failed);
      const generatedCommit = git(clone, ['rev-parse', 'codegen/feature-x']);
      editAccounts(
        'integrated/feature-x',
        [['cherry-pick', '--no-commit', '--strategy-option=theirs', generatedCommit]],
        (text) => text.replace("The account's nickname.", customDoc),
        `resolve\n\nStainlex-Generated-Commit: ${generatedCommit}`,
      );
      expect(await buildFeature()).toBe(ExitCode.success);

      const outcome = await buildMerging();

      expect(outcome.error).toBeNull();
      const codes = outcome.diagnostics.map(({ code }) => code);
      expect(codes).toContain('Repo/ResolutionReplayed');
      expect(codes).not.toContain('Repo/ConflictPrOpened');
      const accounts = git(clone, ['show', `next:${accountsPath}`]);
      expect(accounts).toContain(customDoc);
      expect(accounts).toContain('field_05');
      expect(git(remote, ['rev-parse', 'next'])).toBe(git(clone, ['rev-parse', 'next']));
    });

    // On a fresh CI runner the two branches are on origin only. The integration itself looks at them when it
    // meets a conflict that was solved on the config branch, so they have to be there before it starts.
    it("has feature-x and integrated/feature-x as local branches before the integration starts, from origin's", async () => {
      await buildFeatureWithCustomFile('export const feature = 1;\n');
      const branches = ['feature-x', 'integrated/feature-x'];
      git(clone, ['push', '--quiet', 'origin', ...branches]);
      const pushed = git(clone, ['rev-parse', ...branches]);
      git(clone, ['branch', '--quiet', '--delete', '--force', ...branches]);
      const nextBefore = git(clone, ['rev-parse', 'next']);
      let found = '';

      const outcome = await buildMerging('feature-x', () => {
        expect(git(clone, ['rev-parse', 'next'])).toBe(nextBefore);
        found = git(clone, ['rev-parse', ...branches.map((branch) => `refs/heads/${branch}`)]);
      });

      expect(outcome.error).toBeNull();
      expect(found).toBe(pushed);
      expect(git(remote, ['show', 'next:src/lib/feature.ts'])).toBe('export const feature = 1;');
    });

    it('refuses a copy that fails the type check with configBranchConflict: next keeps the integration only, and no review opens (ON-61)', async () => {
      await buildFeatureWithCustomFile("export const feature: number = 'one';\n");

      const outcome = await buildMerging();

      expect(outcome.error?.code).toBe('configBranchConflict');
      expect(outcome.error?.message).toContain(
        'merges cleanly but fails the type check in src/lib/feature.ts',
      );
      expect(outcome.diagnostics.map(({ code }) => code)).toContain('Repo/MergeVetFailed');
      expect(git(clone, ['ls-tree', '--name-only', 'next', '--', 'src/lib/feature.ts'])).toBe('');
      expect(git(remote, ['rev-parse', 'next'])).toBe(git(clone, ['rev-parse', 'next']));
      expect(git(clone, ['branch', '--list', '*merge-conflict'])).toBe('');
    });
  },
);
