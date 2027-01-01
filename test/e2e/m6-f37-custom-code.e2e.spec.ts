import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { IIntegratedTreeCheck } from '@stainlex/repo';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { listForcedPushArguments } from '../support/forced-push-arguments.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runJson, testTimeoutMs } from './e2e-support.js';
import type { IF37Build } from './interfaces/i-f37-build.js';
import { installSeededPython } from './m5-python-suite-support.js';
import { f37Languages } from './m6-f37-languages.js';
import { createdRemotes, F37SdkRepository, remoteTipMoves } from './m6-f37-sdk-repository.js';
import {
  buildSpecVariant,
  listForceLiterals,
  recordedGit,
  runGit,
  writeAcmeWorkspace,
} from './m6-f37-suite-support.js';
import { createF37TreeCheck } from './m6-f37-tree-check.js';

/**
 * F37 acceptance 1 to 5 on the TypeScript, Python and Go targets, end to end (M6b task 570). One run
 * of the built CLI generates the three acme SDKs from the acme spec (`00`), and one from each of the
 * ten spec variants in `test/fixtures/repo/spec-variants` (`01` to `10`, each adding one field to
 * `Account`; `05` also rewords the `nickname` doc line). Acceptances 1, 2, 4 and 5 then commit those
 * builds onto `generated` (4 also onto `codegen/feature-x`) of a clone of a local bare repository and
 * run the merge chain `build --integrate --push` runs, with the conflict review opened on the
 * scripted GitHub API; every git command those services run is recorded for acceptance 5. Acceptance 3
 * runs the built `stainlex build --integrate --push` itself, with `keep_files` in `stainlex.yml`.
 * Each pick is vetted by the production type check, and the Python one sees the SDK's dependencies,
 * so no pick may land unvetted.
 */

const scratchRoot = resolveSuiteScratchRoot('m6-f37-custom-code');

/** The variants, in the order the scenarios regenerate them. */
const variants: readonly string[] = [
  '00',
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
];

/** The generated `nickname` doc text, and what acceptances 2, 4 and 5 make of it on `next`. */
const generatedNicknameDoc = 'The nickname.';
const customNicknameDoc = 'The nickname, as the dashboard shows it.';

/** The same doc text as variant `05` rewords it. */
const rewordedNicknameDoc = "The account's nickname.";

/** What vetting raises when a pick lands unvetted, or is refused. */
const vettingCodes: readonly string[] = [
  'Repo/MergeVetFailed',
  'Repo/MergeVetInconclusive',
  'Repo/MergeVetAlreadyFailing',
  'Repo/MergeVetEnvironment',
];

/** The paths stainlex's own production code names with `--force` or `+refs/`, and why each is safe. */
const allowedForceLiterals: readonly string[] = [
  // The leased delete of a conflict review branch: `push --force-with-lease=<ref>:<tip> --delete`.
  `packages/repo/src/services/git-branch.service.ts: \`--force-with-lease=${'$'}{ref}:${'$'}{tip}\``,
  // A fetch into a fresh mirror clone (`GitCloneService`), never a push.
  "packages/repo/src/services/git-clone.service.ts: '+refs/*:refs/*'",
  // `git worktree remove --force` of a scratch worktree stainlex made.
  "packages/repo/src/services/scratch-worktree.service.ts: '--force'",
];

/** Every build of this file, by variant, then by target. */
const builds = new Map<string, ReadonlyMap<string, IF37Build>>();

beforeAll(async () => {
  rmSync(scratchRoot, { recursive: true, force: true });
  mkdirSync(scratchRoot, { recursive: true });
  const checkEnvironment = {
    ...resolveSeededCheckEnvironment(repositoryRoot),
    STAINLEX_TOOLCHAIN_PYTHON: await installSeededPython(scratchRoot),
  };
  for (const [name, value] of Object.entries(checkEnvironment)) {
    vi.stubEnv(name, value);
  }
  for (const variant of [...variants, 'health']) {
    builds.set(variant, await buildSpecVariant(scratchRoot, variant));
  }
}, 20 * testTimeoutMs);

afterAll(() => {
  vi.unstubAllEnvs();
});

describe.each(f37Languages)('F37 acceptance on $target (custom-code preservation)', (language) => {
  const { target, accountPath, customFilePath, customFileText } = language;
  let treeCheck: IIntegratedTreeCheck;
  let sdk: F37SdkRepository | undefined;
  let scenario = 0;

  /**
   * Returns a build made in `beforeAll`.
   *
   * @param variant - its name.
   * @returns the build.
   */
  function build(variant: string): IF37Build {
    const found = builds.get(variant)?.get(target);
    if (found === undefined) {
      throw new Error(`no ${variant} build of ${target}`);
    }
    return found;
  }

  /**
   * Creates a fresh SDK repository for one scenario.
   *
   * @returns the repository.
   */
  async function createSdk(): Promise<F37SdkRepository> {
    scenario += 1;
    sdk = await F37SdkRepository.create(
      join(scratchRoot, 'scenarios', target, String(scenario)),
      target,
      treeCheck,
    );
    return sdk;
  }

  beforeAll(async () => {
    treeCheck = await createF37TreeCheck();
  }, testTimeoutMs);

  afterEach(async () => {
    await sdk?.stop();
    sdk = undefined;
  });

  it(
    'f37-acceptance-1: a custom function in a lib directory survives ten regenerations, and the invariant after each shows only it',
    async () => {
      const repository = await createSdk();
      expect((await repository.regenerate(build('00'))).isIntegrated).toBe(true);
      repository.commitByHand(
        'next',
        (worktree) => F37SdkRepository.writeFile(worktree, customFilePath, customFileText),
        'add a custom method',
      );

      for (const variant of variants.slice(1)) {
        const regeneration = await repository.regenerate(build(variant));

        expect(regeneration.committedGenerated, variant).not.toBeNull();
        expect(regeneration.isIntegrated, variant).toBe(true);
        expect(regeneration.codes, variant).not.toContain('Repo/CustomCodeChanged');
        expectVetted(regeneration.codes);
        expect(repository.git(['diff', '--name-only', 'generated', 'next']), variant).toBe(
          customFilePath,
        );
        expect(repository.git(['show', `next:${customFilePath}`])).toBe(customFileText.trimEnd());
        expect(
          repository.git([
            'log',
            '-1',
            '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
            'next',
          ]),
        ).toBe(regeneration.committedGenerated);
      }
      expect(repository.git(['rev-parse', 'next'])).toBe(
        runGit(repository.remote, ['rev-parse', 'next']),
      );
    },
    // Eleven picks, each with a type check in a process of its own.
    3 * testTimeoutMs,
  );

  it(
    'f37-acceptance-2: a conflict PR opens on the scripted API, two later builds queue, and after its merge both reach next in order',
    async () => {
      const repository = await createSdk();
      await repository.regenerate(build('04'));
      editNicknameOnNext(repository, accountPath);
      const nextBeforeConflict = repository.git(['rev-parse', 'next']);

      const conflicting = await repository.regenerate(build('05'));

      expect(conflicting.codes).toContain('Repo/ConflictPrOpened');
      expectOneOpenReview(repository);

      const queued: string[] = [];
      for (const variant of ['06', '07']) {
        const paused = await repository.regenerate(build(variant));
        expect(paused.codes, variant).toContain('Repo/IntegrationPaused');
        expect(paused.committedGenerated, variant).not.toBeNull();
        queued.push(paused.committedGenerated ?? '');
      }
      expectOneOpenReview(repository);
      expect(repository.git(['rev-parse', 'next'])).toBe(nextBeforeConflict);
      expect(runGit(repository.remote, ['rev-parse', 'generated'])).toBe(queued[1]);

      await resolveReview(repository, accountPath);
      const resumed = await repository.regenerate(null);

      expect(resumed.isIntegrated).toBe(true);
      expect(resumed.codes).not.toContain('Repo/CustomCodeChanged');
      const carried = repository
        .git([
          'log',
          '--first-parent',
          '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
          'next',
        ])
        .split('\n')
        .filter((line) => line !== '');
      expect(carried.slice(0, 2)).toEqual([queued[1], queued[0]]);
      const account = repository.git(['show', `next:${accountPath}`]);
      expect(account).toContain(customNicknameDoc);
      expect(account).toContain('field_07');
      expectVetted(resumed.codes);
      expect(runGit(repository.remote, ['branch', '--list', '*merge-conflict'])).toBe('');
      expect(repository.git(['diff', '--name-only', 'generated', 'next'])).toBe(accountPath);
    },
    testTimeoutMs,
  );

  it(
    'f37-acceptance-3: a keep_files path in stainlex.yml that the generator deletes is untouched, with Repo/KeepFileKept',
    async () => {
      const repository = await createSdk();
      const workspace = join(repository.clone, '..', 'workspace');
      const keptPath = language.healthPath;
      const runIntegrate = async (isBindingHealth: boolean): Promise<readonly string[]> => {
        writeAcmeWorkspace(workspace, {
          specVariant: '00',
          isBindingHealth,
          targets: [
            {
              target,
              configKeys: `${language.configKeys}, production_repo: acme/acme-sdk, keep_files: [${keptPath}]`,
              outputPath: '../../clone',
            },
          ],
        });
        const { result } = await runJson(workspace, [
          'build',
          '--integrate',
          '--push',
          '--skip-tests',
        ]);
        expect(result.error).toBeNull();
        return result.diagnostics.map(({ code }) => code);
      };
      await runIntegrate(true);
      const keptBlob = repository.git(['rev-parse', `generated:${keptPath}`]);
      expect(existsSync(join(build('00').tree, keptPath))).toBe(false);

      const codes = await runIntegrate(false);

      expect(codes).toContain('Repo/KeepFileKept');
      // The built CLI vets the pick with the production check (570-V): `tsc --noEmit`, pyright or
      // `go vet`. It passes; it never lands unvetted.
      expectVetted(codes);
      for (const branch of ['generated', 'next']) {
        expect(runGit(repository.remote, ['rev-parse', `${branch}:${keptPath}`]), branch).toBe(
          keptBlob,
        );
      }
      expect(repository.git(['diff', '--name-only', 'generated', 'next'])).toBe('');
    },
    // Two CLI builds, each with its own child limit.
    2 * testTimeoutMs,
  );

  it(
    'f37-acceptance-4: a conflict resolved on feature-x is not reopened on next by the build that merges it, nor by the next one',
    async () => {
      const repository = await createSdk();
      await repository.regenerate(build('04'));
      editNicknameOnNext(repository, accountPath);
      await expect(repository.buildConfigBranch('feature-x', build('05'))).rejects.toMatchObject({
        code: 'configBranchConflict',
        conflictingPaths: [accountPath],
      });
      resolveOnConfigBranch(repository, accountPath);
      expect(await repository.buildConfigBranch('feature-x', null)).toBe(true);
      repository.commitByHand(
        'feature-x',
        (worktree) => F37SdkRepository.writeFile(worktree, customFilePath, customFileText),
        'custom code of feature-x',
      );

      const merging = await repository.regenerate(build('05'), 'feature-x');

      expect(merging.isIntegrated).toBe(true);
      expect(merging.codes).toContain('Repo/ResolutionReplayed');
      expectVetted(merging.codes);
      const following = await repository.regenerate(build('06'));
      expect(following.isIntegrated).toBe(true);
      expectVetted(following.codes);
      expect(repository.api.listPulls('acme', 'acme-sdk')).toEqual([]);
      const account = repository.git(['show', `next:${accountPath}`]);
      expect(account).toContain(customNicknameDoc);
      expect(account).toContain('field_06');
      expect(repository.git(['diff', '--name-only', 'generated', 'next']).split('\n')).toEqual(
        [accountPath, customFilePath].sort(),
      );
      expect(runGit(repository.remote, ['rev-parse', 'next'])).toBe(
        repository.git(['rev-parse', 'next']),
      );
    },
    testTimeoutMs,
  );

  it(
    'f37-acceptance-5: never force-push: push arguments, fast-forward tips, and no force literal',
    async () => {
      const repository = await createSdk();
      const ownPushesFrom = recordedGit.listPushArguments().length;
      await repository.regenerate(build('04'));
      editNicknameOnNext(repository, accountPath);
      await repository.regenerate(build('05'));
      await resolveReview(repository, accountPath);
      await repository.regenerate(null);

      const pushes = recordedGit.listPushArguments();
      expect(pushes.slice(ownPushesFrom).some((args) => args.includes('--delete'))).toBe(true);
      for (const args of pushes) {
        expect(listForcedPushArguments(args), args.join(' ')).toEqual([]);
      }
      // A fixture precondition, not a product check: the guard is that every push above succeeded
      // against it, and that every tip a regeneration moved on a remote is a fast-forward.
      for (const remote of createdRemotes) {
        expect(runGit(remote, ['config', '--get', 'receive.denyNonFastForwards'])).toBe('true');
      }
      expect(remoteTipMoves.length).toBeGreaterThan(0);
      for (const { remote, before, after } of remoteTipMoves) {
        runGit(remote, ['merge-base', '--is-ancestor', before, after]);
      }
      expect(listForceLiterals()).toEqual([...allowedForceLiterals].sort());
    },
    testTimeoutMs,
  );
});

/**
 * Asserts that every pick of a run passed its type check: none landed unvetted or was refused.
 *
 * @param codes - the run's diagnostic codes.
 */
function expectVetted(codes: readonly string[]): void {
  expect(codes.filter((code) => vettingCodes.includes(code))).toEqual([]);
}

/**
 * Resolves the `nickname` conflict in a worktree that has it: keeps the generator's file with the
 * custom doc text, and stages it.
 *
 * @param worktree - the worktree, stopped at the conflict.
 * @param accountPath - the conflicting file.
 */
function keepCustomNickname(worktree: string, accountPath: string): void {
  runGit(worktree, ['checkout', '--theirs', '--', accountPath]);
  const theirs = F37SdkRepository.readFile(worktree, accountPath);
  const resolved = theirs.replace(rewordedNicknameDoc, customNicknameDoc);
  expect(resolved).not.toBe(theirs);
  F37SdkRepository.writeFile(worktree, accountPath, resolved);
  runGit(worktree, ['add', '--', accountPath]);
}

/**
 * Resolves a conflicting build of `feature-x` the way the `configBranchConflict` error says:
 * cherry-picks the generated commit onto `integrated/feature-x` by hand and records it.
 *
 * @param repository - the SDK repository, whose last `feature-x` build conflicted.
 * @param accountPath - the conflicting file.
 */
function resolveOnConfigBranch(repository: F37SdkRepository, accountPath: string): void {
  const worktree = join(repository.clone, '..', 'feature');
  const generatedCommit = repository.git(['rev-parse', 'codegen/feature-x']);
  repository.git(['worktree', 'add', '--quiet', worktree, 'integrated/feature-x']);
  runGit(worktree, ['cherry-pick', '--no-commit', generatedCommit], true);
  keepCustomNickname(worktree, accountPath);
  const trailer = `Stainlex-Generated-Commit: ${generatedCommit}`;
  runGit(worktree, ['commit', '--quiet', '-m', `resolve the nickname\n\n${trailer}`]);
  repository.git(['worktree', 'remove', worktree]);
}

/**
 * Resolves the conflict review the way a human does locally: merges `generated--merge-conflict`
 * into `integrated--merge-conflict` with a merge commit, keeps the generator's file with the custom
 * doc line, pushes the review's base branch, then closes the pull request on the scripted API (it
 * has no merge route; stainlex reads the merge from git alone).
 *
 * @param repository - the SDK repository with an open review.
 * @param accountPath - the conflicting file.
 */
async function resolveReview(repository: F37SdkRepository, accountPath: string): Promise<void> {
  const branch = 'integrated--merge-conflict';
  const worktree = join(repository.clone, '..', 'review');
  repository.git(['worktree', 'add', '--quiet', worktree, branch]);
  runGit(worktree, ['merge', '--no-ff', '--no-edit', 'generated--merge-conflict'], true);
  keepCustomNickname(worktree, accountPath);
  runGit(worktree, ['commit', '--quiet', '--no-edit']);
  repository.git(['worktree', 'remove', worktree]);
  repository.git(['push', '--quiet', 'origin', branch]);
  repository.git(['fetch', '--quiet', 'origin']);
  const closed = await fetch(`${repository.api.origin}/repos/acme/acme-sdk/pulls/1`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state: 'closed' }),
  });
  expect(closed.status).toBe(200);
}

/**
 * Rewords the generated `nickname` doc line on `next` by hand: custom code on a line variant 05
 * changes too.
 *
 * @param repository - the SDK repository, integrated up to variant 04.
 * @param accountPath - the generated file that declares `Account`.
 */
function editNicknameOnNext(repository: F37SdkRepository, accountPath: string): void {
  repository.commitByHand(
    'next',
    (worktree) => {
      const text = F37SdkRepository.readFile(worktree, accountPath);
      const edited = text.replace(generatedNicknameDoc, customNicknameDoc);
      expect(edited).not.toBe(text);
      F37SdkRepository.writeFile(worktree, accountPath, edited);
    },
    'reword the nickname doc line',
  );
}

/**
 * Asserts the scripted API holds exactly one pull request, open, from `generated--merge-conflict`
 * into `integrated--merge-conflict`.
 *
 * @param repository - the SDK repository.
 */
function expectOneOpenReview(repository: F37SdkRepository): void {
  const pulls = repository.api.listPulls('acme', 'acme-sdk');
  expect(pulls.map(({ state, head, base }) => [state, head.ref, base.ref])).toEqual([
    ['open', 'generated--merge-conflict', 'integrated--merge-conflict'],
  ]);
}
