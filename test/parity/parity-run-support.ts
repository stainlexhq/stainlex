import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  ChildProcessService,
  checkCommandTimeoutMs,
  childProcessKillGraceMs,
  EnvService,
} from '@stainlex/core';
import {
  createMigrateModule,
  type IParityResult,
  type ParityRunnerService,
} from '@stainlex/migrate';
import { createMockServerModule } from '@stainlex/mock-server';
import { GitBranchService, GitRepositoryService } from '@stainlex/repo';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import {
  type IProcessRunner,
  type IToolchain,
  NodeFileSystem,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { isMap, isScalar, parseDocument } from 'yaml';

import type { IBuildRefusal, IRefusingCode } from './interfaces/i-build-refusal.js';
import type { ICliDiagnostic } from './interfaces/i-cli-diagnostic.js';
import type { IConflictMeasurement } from './interfaces/i-conflict-measurement.js';
import type { ICustomCodeOverlay } from './interfaces/i-custom-code-overlay.js';
import type { INotedParityResult } from './interfaces/i-noted-parity-result.js';
import type { IPairingProbeOutcome } from './interfaces/i-pairing-probe-outcome.js';
import type { IPinnedSpecReference } from './interfaces/i-pinned-spec-reference.js';
import { childOutputLimitChars } from './parity-workspace.js';

/**
 * What the M7 parity proof's TypeScript, Python and Go runs (tasks 633, 634 and 635) share: the
 * repository root, the process and git services, the parity runner's wiring, the pinned-file checks,
 * the derived config's cut, the refusal and result files, the baseline commit and the config's
 * idempotency header.
 */

/** The stainlex checkout. */
export const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

/** The cache `pnpm reference:fetch` stores the pinned specs and SDK trees in, relative to the root. */
export const referenceCache = 'test/reference/.cache';

/** The one reader of the process environment. */
export const envService = new EnvService();

/** Runs every child process the parity runs start. */
export const childProcessService = new ChildProcessService(envService, childProcessKillGraceMs);

/** The owner of a fixture re-owned by user decision D107 (2026-12-04). */
export const phase3Owner = 'phase 3';

/** Why D107 re-owns a fixture to phase 3. */
export const phase3Reason =
  'Refused by keys a later phase owns; re-owned to phase 3 by user decision D107 (2026-12-04). The refusals are kept as recorded.';

/** Why isaacus's rows (TypeScript and Python) are open: they are the newest runtime's, and decide nothing (D276). */
export const isaacusReason =
  "Builds since 2027-01-01 (F46 T4), so D107 no longer holds for it. Check 2's rows are members and optional arguments of a newer runtime, and check 3 has no request to compare. They are measured and decide nothing (D276); Python's two are accepted by the owner's decision D277 (2027-01-02).";

/**
 * Why phase 3 owns hypeman's check 3 (TypeScript and Go): its baseline's tests send no request, as
 * hypeman's mock tests are disabled upstream, so the wire part is re-owned by user decision D108
 * (2026-12-05). What those tests send once they are switched on is held apart, at no difference
 * (`expectSkippedTestsRecorded`; F46, T3).
 */
export const wireReownedReason =
  "The baseline's tests send no request (hypeman's mock tests are disabled upstream), so the wire check's rows are re-owned to phase 3 by user decision D108 (2026-12-05).";

/**
 * Why phase 3 owns anthropic-ts's open rows: its check 1 cannot be cleared by a stainlex fix, so user
 * decision D111 (2026-12-06) re-owns it, and check 3 cannot run without it.
 */
export const anthropicTypescriptReownedReason =
  "Check 1's 39 rows are 28 hand edits inside generated files and the implicit-any rows they cause, 8 names only Anthropic's private config gives, and 3 nock rows (nock is not seeded), so no stainlex fix clears them and check 3 cannot run; re-owned to phase 3 by user decision D111 (2026-12-06). hypeman-ts stays the tier A TypeScript fixture.";

/**
 * Why phase 3 owns anthropic-go's refusals: writing them all would still leave check 1 failing on
 * hand edits inside generated files, so user decision D112 (2026-12-06) re-owns the fixture.
 */
export const anthropicGoReownedReason =
  'Its refusals (91 at D112, 71 on 2027-01-01) stay recorded; writing them all would still leave check 1 failing on hand edits inside generated files (`Input json.RawMessage`, `CalculateNonStreamingTimeout`), the same blocker as D111; re-owned to phase 3 by user decision D112 (2026-12-06).';

/** The severities that refuse a build. */
const refusingSeverities: readonly string[] = ['error', 'fatal'];

/**
 * Fixed identity and dates for the baseline commit, so the same baseline tree always has the same
 * commit hash and `parity-result.json` is the same bytes on every run (P3).
 */
const baselineCommitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'stainlex-parity',
  GIT_AUTHOR_EMAIL: 'parity@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'stainlex-parity',
  GIT_COMMITTER_EMAIL: 'parity@example.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

/**
 * Creates the parity runner on a toolchain, wired by the migrate module as the composition root
 * wires it.
 *
 * @param toolchain - the toolchain its checks and suites run on: production's for TypeScript and Go,
 *   the seeded venv's Python for Python.
 * @param processRunner - what runs its checks and suites: `childProcessService`, or for Go a runner
 *   that gives every command the seeded offline module environment.
 * @returns the runner.
 */
export function createParityRunner(
  toolchain: IToolchain,
  processRunner: IProcessRunner,
): ParityRunnerService {
  return createMigrateModule(
    createConfigModule(createSourcePositionsModule().yamlSourceService),
    {
      fileSystem: new NodeFileSystem(),
      gitRepositoryService: new GitRepositoryService(childProcessService, 'git'),
      gitBranchService: new GitBranchService(childProcessService, 'git'),
    },
    { now: () => new Date(0) },
    {
      processRunner,
      toolchain,
      mockServer: createMockServerModule(childProcessService).mockServer,
      limits: { timeoutMs: checkCommandTimeoutMs, outputLimitChars: childOutputLimitChars },
      inheritedPythonPath: null,
      // The seeded interpreter and the seeded pyright (`STAINLEX_TOOLCHAIN_PYRIGHT`): no PATH tool, and no
      // uv install, since CI runs this offline.
      checkEnvironments: {
        lease: (target) =>
          Promise.resolve({
            environment:
              target === 'python'
                ? {
                    pythonInterpreter: toolchain.resolve(ToolchainKind.python),
                    pyright: toolchain.resolve(ToolchainKind.pyright),
                  }
                : null,
            release: () => Promise.resolve(),
          }),
      },
    },
  ).parityRunnerService;
}

/**
 * Says whether a parsed `reference.json` pins a spec.
 *
 * @param value - the parsed file.
 * @returns `true` when it has the spec's cache file name and SHA-256.
 */
function isPinnedSpecReference(value: unknown): value is IPinnedSpecReference {
  return (
    typeof value === 'object' &&
    value !== null &&
    'specCacheFile' in value &&
    typeof value.specCacheFile === 'string' &&
    'specSha256' in value &&
    typeof value.specSha256 === 'string'
  );
}

/**
 * Reads a file a fixture pins by hash, refusing a missing or changed one.
 *
 * @param path - the file's absolute path.
 * @param sha256 - the SHA-256 it must have.
 * @param fetchHint - the command that fetches it, named in the error.
 * @returns the file's text.
 * @throws Error naming the fetch command when the file is missing or its SHA-256 differs.
 */
export function readPinnedFile(path: string, sha256: string, fetchHint: string): string {
  if (!existsSync(path)) {
    throw new Error(`${path} is missing; ${fetchHint}.`);
  }
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error(`${path} is not the pinned file; ${fetchHint}.`);
  }
  return bytes.toString('utf8');
}

/**
 * Reads a fixture's pinned spec path, refusing a missing or changed spec.
 *
 * @param referencePath - the fixture's `reference.json`, relative to the repository root.
 * @param cacheDirectory - the cache its fetcher stores the spec in, relative to the repository root.
 * @param fetchHint - the command that fetches the spec, named in the error.
 * @returns the spec's absolute path.
 * @throws Error when `reference.json` pins no spec, or naming the fetch command when the spec is
 *   missing or its SHA-256 differs.
 */
export function requirePinnedSpec(
  referencePath: string,
  cacheDirectory: string,
  fetchHint: string,
): string {
  const reference: unknown = JSON.parse(readFileSync(join(repositoryRoot, referencePath), 'utf8'));
  if (!isPinnedSpecReference(reference)) {
    throw new Error(`${referencePath} pins no spec.`);
  }
  const specPath = join(repositoryRoot, cacheDirectory, reference.specCacheFile);
  readPinnedFile(specPath, reference.specSha256, fetchHint);
  return specPath;
}

/**
 * Cuts a derived config's `targets` to one target alone, as the M3 parity check cuts it to
 * TypeScript. Only a stainlex-derived (tier B) config is ever cut; a real config is never edited.
 *
 * @param configText - the config.
 * @param targetKey - the target kept, as `targets` names it (`python`, `go`).
 * @returns the config with only that target.
 */
export function toSingleTargetConfig(configText: string, targetKey: string): string {
  const config = parseDocument(configText);
  const targets = config.get('targets');
  if (!isMap(targets)) {
    return configText;
  }
  targets.items = targets.items.filter(({ key }) => isScalar(key) && key.value === targetKey);
  return config.toString();
}

/**
 * Lists the codes that refused a build, each with its count and distinct messages.
 *
 * @param diagnostics - the build's diagnostics: the CLI report's, or core's own.
 * @returns the refusing codes, sorted by code.
 */
export function listRefusingCodes(diagnostics: readonly ICliDiagnostic[]): IRefusingCode[] {
  const byCode = new Map<string, string[]>();
  for (const { code, severity, message } of diagnostics) {
    if (refusingSeverities.includes(severity)) {
      byCode.set(code, [...(byCode.get(code) ?? []), message]);
    }
  }
  return [...byCode.entries()]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([code, messages]) => ({
      code,
      count: messages.length,
      messages: [...new Set(messages)].sort(),
    }));
}

/**
 * Writes a JSON result: two-space indented, LF, a final newline, no timestamp.
 *
 * @param path - the file.
 * @param value - what to write.
 */
export function writeResultFile(
  path: string,
  value:
    | IBuildRefusal
    | INotedParityResult
    | ICustomCodeOverlay
    | IConflictMeasurement
    | IPairingProbeOutcome,
): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/**
 * Rewrites the runner's `parity-result.json` with the fixture's baseline note beside the result, so
 * a label such as an UNCONFIRMED generated/next pair travels with the verdict.
 *
 * @param path - the result file the runner wrote.
 * @param result - the runner's result.
 * @param baselineNote - what the baseline is.
 */
export function noteParityResult(path: string, result: IParityResult, baselineNote: string): void {
  writeResultFile(path, { ...result, baselineNote });
}

/**
 * Commits a baseline tree already copied into a directory as a fresh repository, with a fixed
 * identity and date, and points the baseline ref at it.
 *
 * @param repositoryPath - the directory holding the tree.
 * @param fixtureId - the fixture, named in the commit message.
 * @param baselineRef - the full ref the parity runner resolves.
 */
export function commitBaselineRepository(
  repositoryPath: string,
  fixtureId: string,
  baselineRef: string,
): void {
  const git = (...args: string[]): void => {
    execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd: repositoryPath,
      stdio: 'ignore',
      env: { ...envService.resolveProcessEnvironment(), ...baselineCommitEnvironment },
    });
  };
  git('init', '--quiet', '--initial-branch=baseline');
  git('add', '--all');
  git('commit', '--quiet', '-m', `${fixtureId} baseline`);
  git('update-ref', baselineRef, 'HEAD');
}

/**
 * Reads a config's idempotency header (`client_settings.idempotency.header`), lower case.
 *
 * @param configText - the config.
 * @returns the header, or `null` when the config names none.
 */
export function readIdempotencyHeader(configText: string): string | null {
  const header: unknown = parseDocument(configText).getIn([
    'client_settings',
    'idempotency',
    'header',
  ]);
  return typeof header === 'string' ? header.toLowerCase() : null;
}
