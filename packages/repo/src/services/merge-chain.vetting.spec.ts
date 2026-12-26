import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IIntegratedTreeCheckOutcome } from '../interfaces/i-integrated-tree-check-outcome.js';
import type { IIntegratedTreeCheckRequest } from '../interfaces/i-integrated-tree-check-request.js';
import type { IQueuePickOutcome } from '../interfaces/i-queue-pick-outcome.js';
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

/** The custom file the scripted check reads, which imports `listAccounts` from the client. */
const customPath = 'src/lib/report.ts';

/** A custom file that never compiles: once on `next`, the integrated branch already fails. */
const brokenPath = 'src/lib/broken.ts';

/** The generated client. */
const clientPath = 'src/client.ts';

/** A custom file that imports a package the machine may lack: flagged whenever the environment is broken. */
const helpersPath = 'src/lib/helpers.ts';

/** What a machine that lacks the `ws` package prints for a custom file that imports it (TS2307). */
const missingModuleError = `${helpersPath}: error TS2307: Cannot find module 'ws'`;

/** What the same machine prints for a generated client that imports `tar-stream` (TS2307). */
const newMissingModuleError = `${clientPath}: error TS2307: Cannot find module 'tar-stream'`;

/** Git's empty tree, which every repository holds. */
const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/**
 * The error lines the scripted check prints for a tree: one per flagged file, except the
 * unresolved-module files, and one per `BROKEN` in the client, so a repeated error is repeated.
 *
 * @param client - the generated client's text.
 * @param flaggedPaths - the flagged files.
 * @param isHelpersUnresolved - whether the helpers file's error is an unresolved module.
 * @returns the lines, sorted.
 */
function listErrorLines(
  client: string,
  flaggedPaths: readonly string[],
  isHelpersUnresolved: boolean,
): string[] {
  const brokenCount = client.split('BROKEN').length - 1;
  const isClientCovered = brokenCount > 0 || client.includes('NEWMODULE');
  const files = flaggedPaths
    .filter((path) => !isHelpersUnresolved || path !== helpersPath)
    .filter((path) => path !== clientPath || !isClientCovered)
    .map((path) => `${path}: error TS2724`);
  return [...files, ...new Array<string>(brokenCount).fill(`${clientPath}: error TS2724`)].sort();
}

/**
 * A type check that flags the custom report when the client no longer exports `listAccounts`, a
 * broken custom file whenever it is present, and the client and the custom helpers in every tree
 * when the machine lacks what the check needs; recording each tree it saw.
 */
class ScriptedTreeCheck implements IIntegratedTreeCheck {
  /** Each tree checked, by directory. */
  readonly checkedTrees: string[] = [];

  /** Whether the machine lacks the SDK's dependencies, so the client fails in every tree. */
  isEnvironmentBroken = false;

  /** Whether the machine lacks a package a custom file imports: an unresolved-module error. */
  isModuleMissing = false;

  /** Whether the trees are a CLI's, checked against the Go SDK of the same run. */
  isCheckedAgainstDependency = false;

  /**
   * Lists the files the scripted check flags in a tree.
   *
   * @param client - the generated client's text.
   * @param has - whether the tree holds a path.
   * @param missesModule - whether the helpers file's imported package is missing.
   * @returns the flagged files, sorted.
   */
  private listFlaggedPaths(
    client: string,
    has: (path: string) => boolean,
    missesModule: boolean,
  ): string[] {
    const isClientFlagged = ['BROKEN', 'ODDFORMAT', 'NEWMODULE'].some((marker) =>
      client.includes(marker),
    );
    return [
      ...(missesModule ? [helpersPath] : []),
      ...(isClientFlagged || this.isEnvironmentBroken ? [clientPath] : []),
      ...(this.isEnvironmentBroken && has(helpersPath) ? [helpersPath] : []),
      ...(has(brokenPath) ? [brokenPath] : []),
      ...(has(customPath) && !client.includes('listAccounts') ? [customPath] : []),
    ].sort();
  }

  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    const { treeDirectory } = request;
    this.checkedTrees.push(treeDirectory);
    const has = (path: string): boolean => existsSync(join(treeDirectory, path));
    const client = readFileSync(join(treeDirectory, clientPath), 'utf8');
    const missesModule = this.isModuleMissing && has(helpersPath);
    const isCrashing = client.includes('CRASH');
    const isUnreadable = client.includes('ODDFORMAT');
    const isNewModuleMissing = client.includes('NEWMODULE');
    const flaggedPaths = this.listFlaggedPaths(client, has, missesModule);
    return Promise.resolve({
      isPassed: flaggedPaths.length === 0 && !isCrashing,
      command: 'tsc --noEmit -p tsconfig.json',
      outputExcerpt: flaggedPaths.map((path) => `${path}(1,1): error TS2724`).join('\n'),
      flaggedPaths: isCrashing ? [] : flaggedPaths,
      errors: isUnreadable || isCrashing ? [] : listErrorLines(client, flaggedPaths, missesModule),
      unresolvedModuleErrors: [
        ...(missesModule ? [missingModuleError] : []),
        ...(isNewModuleMissing ? [newMissingModuleError] : []),
      ],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: this.isCheckedAgainstDependency,
      treeModuleNames: [],
    });
  }
}

let scratchDirectory: string;
let repositoryPath: string;
let service: MergeChainService;
let check: ScriptedTreeCheck;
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
 * Commits a generated client on `generated`.
 *
 * @param exported - the function the client exports.
 * @param body - its body, so two builds differ.
 * @returns the generated commit.
 */
function generate(exported: string, body: string): string {
  const client = `export function ${exported}(): string[] {\n  return [${body}];\n}\n`;
  return commitOn('generated', [[clientPath, client]], 'chore: update generated SDK');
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
    vetting: {
      check,
      target: 'typescript',
      collector,
      log: {
        alreadyFailingCommits: [],
        inconclusiveCommits: [],
        environmentErrors: new Set(),
        followOnErrors: new Set(),
        command: '',
      },
      isOpeningReview: true,
    },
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

describe('MergeChainService post-merge vetting (task 570-V)', () => {
  beforeEach(() => {
    scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-merge-vet-spec-'));
    repositoryPath = createRepository(scratchDirectory, 'sdk', 'main', [
      [clientPath, 'export function listAccounts(): string[] {\n  return [];\n}\n'],
    ]);
    const root = git(repositoryPath, ['rev-parse', 'HEAD']);
    git(repositoryPath, ['branch', 'generated']);
    git(repositoryPath, ['branch', 'next']);
    commitOn(
      'next',
      [[customPath, "import { listAccounts } from '../client';\n"]],
      `custom report\n\nStainlex-Generated-Commit: ${root}`,
    );
    service = new MergeChainService(
      new GitRepositoryService(new RecordingProcessRunner(), gitExecutable),
    );
    check = new ScriptedTreeCheck();
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterEach(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('lands a pick whose merged tree passes the check, having checked that tree once', async () => {
    generate('listAccounts', '""');

    const outcome = await pickVetted();

    expect(outcome.conflict).toBeNull();
    expect(outcome.landed).toHaveLength(1);
    expect(check.checkedTrees).toHaveLength(1);
    expect(check.checkedTrees.every((tree) => !existsSync(tree))).toBe(true);
    expect(collector.list()).toEqual([]);
  });

  it('sends a clean merge that breaks custom code to a marked review naming the flagged file', async () => {
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    const renaming = generate('listAllAccounts', '');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toEqual({
      previousGenerated: outcome.base,
      conflictingCommit: renaming,
      conflictingPaths: [customPath],
      isMergeVetFailure: true,
    });
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(check.checkedTrees).toHaveLength(3);
    expect(check.checkedTrees.every((tree) => !existsSync(tree))).toBe(true);
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
    const [diagnostic] = collector.list();
    expect(diagnostic?.message).toContain(renaming);
    expect(diagnostic?.message).toContain(`tsc --noEmit -p tsconfig.json) in ${customPath}`);
    expect(diagnostic?.message).toContain('merges cleanly');
    expect(diagnostic?.message).toContain('which the generated code alone passes');
  });

  it('lands picks onto a branch that already fails, with one Warning for the whole run', async () => {
    commitOn('next', [[brokenPath, 'export const broken: number = "";\n']], 'broken custom code');
    const first = generate('listAccounts', '"a"');
    const second = generate('listAccounts', '"b"');

    const outcome = await pickVetted();

    expect(outcome).toMatchObject({ conflict: null, landed: [first, second] });
    expect(listRaised()).toEqual([['Repo/MergeVetAlreadyFailing', 'warning']]);
    expect(collector.list()[0]?.message).toContain(`${first}, ${second}`);
  });

  it('never excuses a failure by an earlier one when the target is checked against another of the same run (M10 task 835)', async () => {
    // The new Go SDK breaks this file, so the tree before the pick fails with the very same error.
    commitOn('next', [[brokenPath, 'export const broken: number = "";\n']], 'custom code');
    check.isCheckedAgainstDependency = true;
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    const pick = generate('listAccounts', '"a"');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: pick,
      conflictingPaths: [brokenPath],
      isMergeVetFailure: true,
    });
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
  });

  it('skips the parent check on a first pick onto an empty tree, never calling it already failing', async () => {
    const emptyRoot = git(repositoryPath, ['commit-tree', emptyTree, '-m', 'empty first commit']);
    git(repositoryPath, ['branch', '--force', 'generated', emptyRoot]);
    git(repositoryPath, ['branch', '--force', 'next', emptyRoot]);
    check.isEnvironmentBroken = true;
    const first = generate('listAccounts', '');

    const outcome = await pickVetted();

    expect(outcome).toMatchObject({ conflict: null, landed: [first] });
    expect(check.checkedTrees).toHaveLength(2);
    expect(listRaised()).toEqual([['Repo/MergeVetInconclusive', 'warning']]);
  });

  it('checks a full SDK parent with no generated trailer, landing an environment failure as already failing', async () => {
    git(repositoryPath, ['branch', '--force', 'next', 'main']);
    commitOn('next', [[helpersPath, "import httpx from 'httpx';\n"]], 'custom helpers');
    check.isEnvironmentBroken = true;
    const pick = generate('listAccounts', '"a"');

    const outcome = await pickVetted();

    expect(outcome).toMatchObject({ conflict: null, landed: [pick] });
    expect(check.checkedTrees).toHaveLength(2);
    expect(listRaised()).toEqual([['Repo/MergeVetAlreadyFailing', 'warning']]);
  });

  it('fails a merge that adds an error in a generated file though its parent has unresolved-module errors (G2)', async () => {
    commitOn('next', [[helpersPath, "import ws from 'ws';\n"]], 'custom helpers');
    check.isModuleMissing = true;
    const breaking = generate('listAccounts', 'BROKEN');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: breaking,
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([
      ['Repo/MergeVetFailed', 'warning'],
      ['Repo/MergeVetEnvironment', 'note'],
    ]);
    expect(check.checkedTrees).toHaveLength(2);
    const [failure, note] = collector.list();
    expect(failure?.message).not.toContain('generated code alone pass');
    expect(note?.message).toContain('type check (tsc --noEmit -p tsconfig.json)');
  });

  it('lands a merge that only carries its parent errors, noting the unresolved modules once (G2)', async () => {
    commitOn('next', [[helpersPath, "import ws from 'ws';\n"]], 'custom helpers');
    check.isModuleMissing = true;
    const first = generate('listAccounts', '"a"');
    const second = generate('listAccounts', '"b"');

    const outcome = await pickVetted();

    expect(outcome).toMatchObject({ conflict: null, landed: [first, second] });
    expect(listRaised()).toEqual([
      ['Repo/MergeVetAlreadyFailing', 'warning'],
      ['Repo/MergeVetEnvironment', 'note'],
    ]);
    const note = collector.list()[1];
    expect(note?.message).toContain(missingModuleError);
    expect(note?.message.split(missingModuleError)).toHaveLength(2);
  });

  it('fails a merge that repeats an error its failing parent already prints (G2, multiset)', async () => {
    generate('listAccounts', 'BROKEN');
    await pickVetted();
    collector = new DiagnosticCollector(diagnosticCatalogue);
    const repeating = generate('listAccounts', 'BROKEN, BROKEN');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: repeating,
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
  });

  it('fails a merge whose output holds no readable error while its parent fails, saying so (G2)', async () => {
    commitOn('next', [[brokenPath, 'export const broken: number = "";\n']], 'broken custom code');
    const crashing = generate('listAccounts', 'CRASH');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({
      conflictingCommit: crashing,
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
    expect(collector.list()[0]?.message).toContain('no error could be read from its output');
    expect(collector.list()[0]?.message).toContain(
      'the code before it fails too, but an output with no readable error is never taken for that failure',
    );
  });

  it('falls back to the flagged files when no error line was read, so a new flagged file fails (G2)', async () => {
    commitOn('next', [[brokenPath, 'export const broken: number = "";\n']], 'broken custom code');
    const odd = generate('listAccounts', 'ODDFORMAT');

    const outcome = await pickVetted();

    expect(outcome.landed).toEqual([]);
    expect(outcome.conflict).toMatchObject({ conflictingCommit: odd, isMergeVetFailure: true });
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
  });

  it('fails a merge whose only new failure is an unresolved module in a file the parent did not flag (G2)', async () => {
    commitOn('next', [[helpersPath, "import ws from 'ws';\n"]], 'custom helpers');
    check.isModuleMissing = true;
    const importing = generate('listAccounts', 'NEWMODULE');

    const outcome = await pickVetted();

    expect(outcome.conflict).toMatchObject({
      conflictingCommit: importing,
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([
      ['Repo/MergeVetFailed', 'warning'],
      ['Repo/MergeVetEnvironment', 'note'],
    ]);
    expect(collector.list()[0]?.message).toContain(
      'flagging files that the code before it, which fails too, does not flag',
    );
  });

  it('lands a pick whose errors stay in generated files that fail alone too, raising Inconclusive', async () => {
    const pick = generate('listAccounts', '"a"');

    const outcome = await service.pickQueue(repositoryPath, 'next', 'generated', {
      onPicked: null,
      resolution: null,
      vetting: {
        check: new ScriptedGeneratorCheck(check),
        target: 'typescript',
        collector,
        log: {
          alreadyFailingCommits: [],
          inconclusiveCommits: [],
          environmentErrors: new Set(),
          followOnErrors: new Set(),
          command: '',
        },
        isOpeningReview: true,
      },
    });

    expect(outcome).toMatchObject({ conflict: null, landed: [pick] });
    expect(listRaised()).toEqual([['Repo/MergeVetInconclusive', 'warning']]);
    expect(collector.list()[0]?.message).toContain(pick);
  });

  it('reviews a custom-code break the failing generated tree lacks, never saying the generated code passes (G2 round 2)', async () => {
    const renaming = generate('listAllAccounts', '"a"');

    const outcome = await service.pickQueue(repositoryPath, 'next', 'generated', {
      onPicked: null,
      resolution: null,
      vetting: {
        check: new ScriptedGeneratorCheck(check),
        target: 'typescript',
        collector,
        log: {
          alreadyFailingCommits: [],
          inconclusiveCommits: [],
          environmentErrors: new Set(),
          followOnErrors: new Set(),
          command: '',
        },
        isOpeningReview: true,
      },
    });

    expect(outcome.conflict).toMatchObject({
      conflictingCommit: renaming,
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
    const message = collector.list()[0]?.message ?? '';
    expect(message).not.toContain('generated code alone pass');
    expect(message).toContain('custom files the generated code alone lacks');
  });

  it('still reviews a new error in custom code when the machine fails every tree', async () => {
    check.isEnvironmentBroken = true;
    const renaming = generate('listAllAccounts', '');

    const outcome = await pickVetted();

    expect(outcome.conflict).toMatchObject({
      conflictingCommit: renaming,
      conflictingPaths: [clientPath, customPath],
      isMergeVetFailure: true,
    });
    expect(listRaised()).toEqual([['Repo/MergeVetFailed', 'warning']]);
    expect(collector.list()[0]?.message).not.toContain('generated code alone pass');
  });
});

/**
 * A check under which a generated client returning `"a"` or `"b"` fails, as a generator change that
 * does not compile on this machine would: the tree before the pick passes, and the generated and
 * merged trees fail in the generated client alone.
 */
class ScriptedGeneratorCheck implements IIntegratedTreeCheck {
  /**
   * @param inner - the scripted check, for the custom-code rules.
   */
  constructor(private readonly inner: ScriptedTreeCheck) {}

  /** {@inheritDoc IIntegratedTreeCheck.check} */
  async check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    const client = readFileSync(join(request.treeDirectory, clientPath), 'utf8');
    const isGeneratorBroken = client.includes('"a"') || client.includes('"b"');
    const outcome = await this.inner.check(request);
    const flaggedPaths = isGeneratorBroken
      ? [...new Set([...outcome.flaggedPaths, clientPath])].sort()
      : outcome.flaggedPaths;
    const errors = flaggedPaths.map((path) => `${path}: error TS2724`);
    return { ...outcome, isPassed: flaggedPaths.length === 0, flaggedPaths, errors };
  }
}
