import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { type ICliRun, resolveSuiteScratchRoot, runJson, testTimeoutMs } from './e2e-support.js';
import { F37SdkRepository } from './m6-f37-sdk-repository.js';
import { writeAcmeWorkspace } from './m6-f37-suite-support.js';

/**
 * A config branch through the built `stainlex build --integrate --config-branch` (569-W), on the
 * TypeScript target: `codegen/feature-x` takes the build, `integrated/feature-x` takes it through
 * the cherry-pick, the AST merge and post-merge vetting with the production check (the writer's
 * `tsc --noEmit`), and `generated` and `next` never move. Each build regenerates the acme SDK from
 * one spec variant (`test/fixtures/repo/spec-variants`), each adding one optional field to
 * `Account`.
 */

const scratchRoot = resolveSuiteScratchRoot('m6-f37-config-branch');

/** The generated file whose `Account` interface every variant grows. */
const accountsPath = 'src/resources/accounts.ts';

/** The last field variant `01` generates, which the custom function is added after. */
const field01Anchor = '  field_01?: string;\n}\n';

/**
 * `Account`'s closing line with a custom comment, so the next generated field, inserted right above
 * it, conflicts in git; the AST merge settles it, because the comment is text outside declarations.
 */
const markedClose = '  field_01?: string;\n} // Custom: greetAccount below.\n';

/** A custom top-level function right after `Account`. */
const greetFunction = [
  '',
  '/** Greets an account by name: custom code beside a generated interface. */',
  'export function greetAccount(account: Account): string {',
  "  return 'Hello, '.concat(account.name);",
  '}',
  '',
].join('\n');

/** A custom file that compiles only while `Account` has no field beyond `field_02`. */
const shapePath = 'src/lib/shape.ts';
const shapeCheck = [
  "import type { Account } from '../resources/accounts';",
  '',
  "type KnownField = 'id' | 'name' | 'nickname' | 'field_01' | 'field_02';",
  '',
  '/** True only while every field of `Account` is known: custom code a new field breaks. */',
  'type IsKnownShape = Exclude<keyof Account, KnownField> extends never ? true : false;',
  '',
  'export const isKnownShape: IsKnownShape = true;',
  '',
].join('\n');

describe('F37 config branches through build --integrate (569-W)', () => {
  let sdk: F37SdkRepository | undefined;

  afterEach(async () => {
    await sdk?.stop();
    sdk = undefined;
  });

  it(
    'integrates feature-x: a resolvable conflict lands with Repo/SemanticMergeApplied, and a vetting failure is refused',
    async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      sdk = await F37SdkRepository.create(join(scratchRoot, 'scenario'));
      const repository = sdk;
      const workspace = join(repository.clone, '..', 'workspace');
      const runIntegrate = (
        variant: string,
        extraArguments: readonly string[] = [],
      ): Promise<ICliRun> => {
        writeAcmeWorkspace(workspace, {
          specVariant: variant,
          isBindingHealth: false,
          targets: [
            {
              target: 'typescript',
              configKeys: 'package_name: acme, production_repo: acme/acme-sdk',
              outputPath: '../../clone',
            },
          ],
        });
        return runJson(workspace, ['build', '--integrate', '--skip-tests', ...extraArguments]);
      };
      const tipOf = (branch: string): string => repository.git(['rev-parse', branch]);
      expect((await runIntegrate('01')).result.error).toBeNull();
      repository.commitByHand(
        'next',
        (worktree) => {
          const accounts = F37SdkRepository.readFile(worktree, accountsPath);
          expect(accounts).toContain(field01Anchor);
          const withGreet = accounts.replace(field01Anchor, `${markedClose}${greetFunction}`);
          F37SdkRepository.writeFile(worktree, accountsPath, withGreet);
          F37SdkRepository.writeFile(worktree, shapePath, shapeCheck);
        },
        'custom code on next',
      );
      const generatedBefore = tipOf('generated');
      const nextBefore = tipOf('next');

      const resolvable = await runIntegrate('02', ['--config-branch', 'feature-x']);

      expect(resolvable.result.error).toBeNull();
      expect(resolvable.result.writtenTargets).toMatchObject([
        { target: 'typescript', committedBranch: 'codegen/feature-x' },
      ]);
      const resolvableCodes = resolvable.result.diagnostics.map(({ code }) => code);
      expect(resolvableCodes).toContain('Repo/SemanticMergeApplied');
      expect(resolvableCodes.filter((code) => code.startsWith('Repo/MergeVet'))).toEqual([]);
      const integratedAccounts = repository.git(['show', `integrated/feature-x:${accountsPath}`]);
      expect(integratedAccounts).toContain('field_02?: string;');
      expect(integratedAccounts).toContain('export function greetAccount');
      expect(repository.git(['rev-parse', 'codegen/feature-x~1'])).toBe(generatedBefore);
      expect(tipOf('feature-x')).toBe(tipOf('integrated/feature-x'));
      expect(tipOf('generated')).toBe(generatedBefore);
      expect(tipOf('next')).toBe(nextBefore);
      const integratedBefore = tipOf('integrated/feature-x');

      const breaking = await runIntegrate('03', ['--config-branch', 'feature-x']);

      expect(breaking.outcome.exitCode).toBe(1);
      expect(breaking.result.error).toMatchObject({ code: 'configBranchConflict' });
      expect(breaking.result.error?.message).toContain(
        `merges cleanly but fails the type check in ${shapePath}`,
      );
      const vetFailure = breaking.result.diagnostics.find(
        ({ code }) => code === 'Repo/MergeVetFailed',
      );
      expect(vetFailure?.message).toContain(
        'the commit does not land and the queue stops there (ON-61: a config branch opens no review)',
      );
      expect(vetFailure?.fix).toContain('configBranchConflict');
      expect(vetFailure?.fix).not.toContain('integrated--merge-conflict');
      expect(tipOf('integrated/feature-x')).toBe(integratedBefore);
      expect(tipOf('feature-x')).toBe(integratedBefore);
      expect(tipOf('generated')).toBe(generatedBefore);
      expect(tipOf('next')).toBe(nextBefore);
    },
    testTimeoutMs,
  );
});
