import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IIntegratedTreeCheckOutcome } from '../interfaces/i-integrated-tree-check-outcome.js';
import type { IIntegratedTreeCheckRequest } from '../interfaces/i-integrated-tree-check-request.js';
import type { IQueuePickOutcome } from '../interfaces/i-queue-pick-outcome.js';
import type { IQueuePickVetting } from '../interfaces/i-queue-pick-vetting.js';
import type { IIntegratedTreeCheck } from '../ports/integrated-tree-check.port.js';
import {
  commitFiles,
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';
import { MergeChainService } from './merge-chain.service.js';

/** The generated client. */
const clientPath = 'src/sdk/_client.py';

/** The custom module, which imports `list_accounts` from the client. */
const customPath = 'src/sdk/lib/report.py';

/** The generated test file every tree holds. */
const testPath = 'tests/test_client.py';

/** A generated test file only a regeneration adds. */
const newTestPath = 'tests/test_accounts.py';

/** A generated test module: it imports pytest, which this machine lacks, and marks one test. */
const testModule =
  'import pytest\n\n\n@pytest.mark.parametrize("x", [1])\ndef test_x(x: int) -> None:\n    assert x\n';

/** The command the scripted check reports, as pyright on the toolchain's Python runs. */
const command = 'pyright --pythonpath /opt/python/bin/python';

/** What seeded pyright 1.1.399 prints for `import pytest` without pytest (checked by hand). */
const missingPytest = 'error: Import "pytest" could not be resolved (reportMissingImports)';

/** What the same pyright prints for each `@pytest.mark` use without pytest: the follow-on errors. */
const followOnErrors = [
  'error: Type of "mark" is unknown (reportUnknownMemberType)',
  'error: Type of "parametrize" is unknown (reportUnknownMemberType)',
  'error: Untyped function decorator obscures type of function; ignoring decorator (reportUntypedFunctionDecorator)',
];

/** What pyright prints for the custom module once the client no longer defines `list_accounts`. */
const customError = 'error: "list_accounts" is unknown import symbol (reportAttributeAccessIssue)';

/** A local module a generated test imports, which a regeneration may remove. */
const legacyPath = 'src/sdk/_legacy.py';

/** The generated test that imports {@link legacyPath}. */
const legacyTestPath = 'tests/test_legacy.py';

/** What pyright prints for that test once the local module is gone: unresolved, then a follow-on. */
const missingLegacy = 'error: Import "sdk._legacy" could not be resolved (reportMissingImports)';

/** The follow-on of the missing local module, of the same unknown kind as pytest's. */
const legacyFollowOn = 'error: Type of "legacy_name" is unknown (reportUnknownVariableType)';

/** A top-level local package a generated test imports, which a regeneration may rename. */
const renamedPackagePath = 'src/oldname/__init__.py';

/** The generated test that imports {@link renamedPackagePath}'s package. */
const renamedPackageTestPath = 'tests/test_oldname.py';

/** What pyright prints for that test once the package is gone: unresolved, then a follow-on. */
const missingOldname = 'error: Import "oldname" could not be resolved (reportMissingImports)';

/** The follow-on of the missing local package. */
const oldnameFollowOn = 'error: Type of "thing" is unknown (reportUnknownVariableType)';

/** How the environment note introduces the follow-on errors it left out. */
const followOnIntroduction =
  'These errors, of an unknown or untyped kind, are in files whose third-party import is unresolved';

/** A real type error a generator regression prints in the generated client. */
const clientTypeError =
  'error: Argument of type "int" cannot be assigned to parameter "x" of type "str" (reportArgumentType)';

/**
 * A pyright run on a machine whose Python lacks pytest: each test file that imports it prints an
 * unresolved import and, per `@pytest.mark` use, the follow-on errors; the custom module fails once
 * the client no longer defines `list_accounts`. Records each tree it saw.
 */
class ScriptedPyrightCheck implements IIntegratedTreeCheck {
  /** Each tree checked, by directory. */
  readonly checkedTrees: string[] = [];

  /**
   * Adds what pyright prints for one test file: pytest unresolved and its follow-ons per
   * `@pytest.mark` use, and the removed local module with its follow-on.
   *
   * @param treeDirectory - the tree.
   * @param file - the test file's name under `tests/`.
   * @param errors - receives the errors.
   * @param unresolvedModuleErrors - receives the unresolved-import errors.
   */
  private readTestFile(
    treeDirectory: string,
    file: string,
    errors: string[],
    unresolvedModuleErrors: string[],
  ): void {
    const text = readFileSync(join(treeDirectory, 'tests', file), 'utf8');
    if (text.includes('import pytest')) {
      unresolvedModuleErrors.push(`tests/${file}: ${missingPytest}`);
    }
    if (text.includes('sdk._legacy') && !existsSync(join(treeDirectory, legacyPath))) {
      unresolvedModuleErrors.push(`tests/${file}: ${missingLegacy}`);
      errors.push(`tests/${file}: ${legacyFollowOn}`);
    }
    if (text.includes('from oldname') && !existsSync(join(treeDirectory, 'src', 'oldname'))) {
      unresolvedModuleErrors.push(`tests/${file}: ${missingOldname}`);
      errors.push(`tests/${file}: ${oldnameFollowOn}`);
    }
    for (let use = 1; use < text.split('@pytest.mark').length; use += 1) {
      errors.push(...followOnErrors.map((error) => `tests/${file}: ${error}`));
    }
  }

  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    const { treeDirectory } = request;
    this.checkedTrees.push(treeDirectory);
    const testsDirectory = join(treeDirectory, 'tests');
    const testFiles = existsSync(testsDirectory) ? readdirSync(testsDirectory).sort() : [];
    const unresolvedModuleErrors: string[] = [];
    const errors: string[] = [];
    for (const file of testFiles) {
      this.readTestFile(treeDirectory, file, errors, unresolvedModuleErrors);
    }
    const client = readFileSync(join(treeDirectory, clientPath), 'utf8');
    if (existsSync(join(treeDirectory, customPath)) && !client.includes('def list_accounts')) {
      errors.push(`${customPath}: ${customError}`);
    }
    if (client.includes('TYPEERROR')) {
      errors.push(`${clientPath}: ${clientTypeError}`);
    }
    const lines = [...errors, ...unresolvedModuleErrors];
    return Promise.resolve({
      isPassed: lines.length === 0,
      command,
      outputExcerpt: lines.join('\n'),
      flaggedPaths: [...new Set(lines.map((line) => line.split(': ')[0] ?? ''))].sort(),
      errors: errors.sort(),
      unresolvedModuleErrors: unresolvedModuleErrors.sort(),
      isUnresolvedImportCascading: true,
      isCheckedAgainstDependency: false,
      treeModuleNames: listTreeModuleNames(treeDirectory),
    });
  }
}

/**
 * Lists a tree's top-level Python modules as the real check does: each directory and `.py` file at
 * its root and under `src/`.
 *
 * @param treeDirectory - the tree.
 * @returns the names without extension, sorted.
 */
function listTreeModuleNames(treeDirectory: string): string[] {
  const names = [treeDirectory, join(treeDirectory, 'src')]
    .filter((root) => existsSync(root))
    .flatMap((root) => readdirSync(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() || entry.name.endsWith('.py'))
    .map((entry) => entry.name.replace(/\.py$/u, ''));
  return [...new Set(names)].sort();
}

let scratchDirectory: string;
let repositoryPath: string;
let service: MergeChainService;
let check: ScriptedPyrightCheck;
let collector: DiagnosticCollector;

/**
 * Commits files on a branch, then returns to `main`.
 *
 * @param branch - the branch.
 * @param files - each file's path and content.
 * @param message - the commit message.
 * @returns the new commit.
 */
function commitOn(branch: string, files: ReadonlyArray<[string, string]>, message: string): string {
  git(repositoryPath, ['checkout', '--quiet', branch]);
  const commit = commitFiles(repositoryPath, files, message);
  git(repositoryPath, ['checkout', '--quiet', 'main']);
  return commit;
}

/**
 * Commits a regeneration on `generated`: a client defining one function, and a new test file.
 *
 * @param defined - the function the client defines.
 * @returns the generated commit.
 */
function regenerate(defined: string, body = '["a"]'): string {
  return commitOn(
    'generated',
    [
      [clientPath, `def ${defined}() -> list[str]:\n    return ${body}\n`],
      [newTestPath, testModule],
    ],
    'chore: update generated SDK',
  );
}

/**
 * Makes a run's vetting for the Python target over the scripted check.
 *
 * @returns the vetting.
 */
function createVetting(): IQueuePickVetting {
  return {
    check,
    target: 'python',
    collector,
    log: {
      alreadyFailingCommits: [],
      inconclusiveCommits: [],
      environmentErrors: new Set(),
      followOnErrors: new Set(),
      command: '',
    },
    isOpeningReview: true,
  };
}

/**
 * Cherry-picks the queue with the scripted check vetting each pick.
 *
 * @returns how the queue ended.
 */
function pickVetted(): Promise<IQueuePickOutcome> {
  return service.pickQueue(repositoryPath, 'next', 'generated', {
    onPicked: null,
    resolution: null,
    vetting: createVetting(),
  });
}

/**
 * Lists the codes and severities raised.
 *
 * @returns each diagnostic's code and severity.
 */
function listRaised(): string[][] {
  return collector.list().map(({ code, severity }) => [code, severity]);
}

describe('MergeChainService post-merge vetting of a Python SDK whose dependencies are missing (G2 round 2)', () => {
  beforeEach(() => {
    scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-merge-vet-python-spec-'));
    repositoryPath = createRepository(scratchDirectory, 'sdk', 'main', [
      [clientPath, 'def list_accounts() -> list[str]:\n    return []\n'],
      [testPath, testModule],
      [legacyPath, 'def legacy_name() -> None:\n    pass\n'],
      [legacyTestPath, 'from sdk._legacy import legacy_name\n\nlegacy_name()\n'],
      [renamedPackagePath, 'def thing() -> None:\n    pass\n'],
      [renamedPackageTestPath, 'from oldname import thing\n\nthing()\n'],
    ]);
    const root = git(repositoryPath, ['rev-parse', 'HEAD']);
    git(repositoryPath, ['branch', 'generated']);
    git(repositoryPath, ['branch', 'next']);
    commitOn(
      'next',
      [[customPath, 'from sdk._client import list_accounts\n']],
      `custom report\n\nStainlex-Generated-Commit: ${root}`,
    );
    service = new MergeChainService(
      new GitRepositoryService(new RecordingProcessRunner(), gitExecutable),
    );
    check = new ScriptedPyrightCheck();
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterEach(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('lands a regeneration whose only new errors follow from the missing pytest, noting them with the command', async () => {
    const pick = regenerate('list_accounts');

    const outcome = await pickVetted();

    expect(outcome).toMatchObject({ conflict: null, landed: [pick] });
    expect(check.checkedTrees).toHaveLength(2);
    expect(listRaised()).toEqual([
      ['Repo/MergeVetAlreadyFailing', 'warning'],
      ['Repo/MergeVetEnvironment', 'note'],
    ]);
    const note = collector.list()[1];
    expect(note?.message).toContain(`type check (${command})`);
    expect(note?.message).toContain(`${newTestPath}: ${missingPytest}`);
    expect(note?.message).toContain(`${newTestPath}: ${followOnErrors[0] ?? ''}`);
    expect(note?.message).toContain(followOnIntroduction);
    expect(note?.message).not.toContain('generated code alone');
  });

  it('still fails a regeneration that breaks custom code under the same missing pytest, saying the code before it fails too', async () => {
    const renaming = regenerate('list_all_accounts');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: renaming,
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([
      ['Repo/MergeVetFailed', 'warning'],
      ['Repo/MergeVetEnvironment', 'note'],
    ]);
    const [failure, note] = collector.list();
    expect(failure?.message).not.toContain('generated code alone pass');
    expect(failure?.message).toContain('the code before it, which fails too, does not print');
    expect(note?.message).toContain(`type check (${command})`);
    expect(note?.message).not.toContain(customError);
  });

  it('fails a generator regression in a generated file under the same missing pytest (fix round 1)', async () => {
    const regressing = regenerate('list_accounts', '["a"]  # TYPEERROR');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: regressing,
      isMergeVetFailure: true,
    });
    expect(listRaised()[0]).toEqual(['Repo/MergeVetFailed', 'warning']);
    expect(collector.list()[0]?.message).toContain('which fails too, does not print');
  });

  it('fails a regeneration that removes a local module a test imports, whose follow-on is no environment fact (fix round 1)', async () => {
    git(repositoryPath, ['checkout', '--quiet', 'generated']);
    rmSync(join(repositoryPath, legacyPath));
    const removing = commitFiles(repositoryPath, [], 'chore: update generated SDK');
    git(repositoryPath, ['checkout', '--quiet', 'main']);

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: removing,
      isMergeVetFailure: true,
    });
    expect(listRaised()[0]).toEqual(['Repo/MergeVetFailed', 'warning']);
  });

  it('fails a regeneration that renames a top-level local package a test still imports (fix round 2)', async () => {
    git(repositoryPath, ['checkout', '--quiet', 'generated']);
    git(repositoryPath, ['mv', 'src/oldname', 'src/newname']);
    const renaming = commitFiles(repositoryPath, [], 'chore: update generated SDK');
    git(repositoryPath, ['checkout', '--quiet', 'main']);

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: renaming,
      isMergeVetFailure: true,
    });
    expect(listRaised()[0]).toEqual(['Repo/MergeVetFailed', 'warning']);
  });

  it("lets a merged review's resolution that carries only the follow-on errors resume integration", async () => {
    const generatedCommit = regenerate('list_accounts');
    const resolution = commitOn('next', [[newTestPath, testModule]], 'fix: merge the regeneration');
    const vetting = createVetting();

    const isReady = await service.vetting.isReviewReady(
      vetting,
      {
        repositoryPath,
        target: 'python',
        integratedBranch: 'next',
        committedGenerated: null,
        isPushing: false,
        isResuming: true,
        treeCheck: check,
      },
      {
        openingMerge: resolution,
        conflictingCommit: generatedCommit,
        conflictingPaths: [newTestPath],
        isMergeVetReview: true,
        mergedTip: resolution,
        localBranches: [],
        remoteBranches: [],
      },
      false,
    );

    expect(isReady).toBe(true);
    expect(collector.list()).toEqual([]);
    expect(vetting.log.alreadyFailingCommits).toEqual([generatedCommit]);
    expect([...vetting.log.followOnErrors]).toContain(`${newTestPath}: ${followOnErrors[0] ?? ''}`);
  });
});
