import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import type { IGitIdentity, IReviewRequestHost } from '@stainlex/repo';

import type { IStainlessRepoOptions } from '../../../../test/support/interfaces/i-stainless-repo-options.js';
import type { IStainlessRepository } from '../../../../test/support/interfaces/i-stainless-repository.js';
import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import type { IAdoptionDrift } from '../interfaces/i-adoption-drift.js';
import type { IAdoptionInputCandidate } from '../interfaces/i-adoption-input-candidate.js';
import type { IAdoptionInputPinning } from '../interfaces/i-adoption-input-pinning.js';
import type { IAdoptionIntegration } from '../interfaces/i-adoption-integration.js';
import type { IAdoptionInvariant } from '../interfaces/i-adoption-invariant.js';
import type { IAdoptionLayout } from '../interfaces/i-adoption-layout.js';
import type { IAdoptionOpenReleasePullRequest } from '../interfaces/i-adoption-open-release-pull-request.js';
import type { IAdoptionReleaseState } from '../interfaces/i-adoption-release-state.js';
import type { IAdoptionRegeneration } from '../interfaces/i-adoption-regeneration.js';
import type { IAdoptionRun } from '../interfaces/i-adoption-run.js';
import type { IAdoptionTreeRequest } from '../interfaces/i-adoption-tree-request.js';
import type { IAdoptionWorkspace } from '../interfaces/i-adoption-workspace.js';
import type { IAcceptanceServices } from './adopt-acceptance-services.spec-support.js';
import { writeFiles } from './parity-runner.spec-support.js';
import { gitExecutable } from './git-process-runner.spec-support.js';

/** S: the scripted spec, two operations, as the export holds it; its raw bytes are hashed. */
export const acceptanceSpecText =
  'openapi: 3.1.0\ninfo: { title: Records, version: 1.0.0 }\npaths:\n  /v1/records:\n    post: { responses: { "200": { description: ok } } }\n  /v1/records/{id}:\n    delete: { responses: { "200": { description: ok } } }\n';

/** C: the scripted config, as the export holds it. */
export const acceptanceConfigText = 'organization:\n  name: records\ntargets:\n  go: {}\n';

/** The endpoint count stainlex would bind for (S, C): the spec's two operations. */
const acceptanceEndpointCount = 2;

/** G1's author, as `--bot-identity` names the customer's codegen bot. */
export const acceptanceBotIdentity: IGitIdentity = {
  name: 'records-codegen[bot]',
  email: 'codegen@records.invalid',
};

/**
 * Hashes text as the pinning ladder hashes raw bytes.
 *
 * @param algorithm - `md5` or `sha256`.
 * @param text - the text, hashed as UTF-8.
 * @returns the lower-case hex digest.
 */
function digest(algorithm: string, text: string): string {
  return createHash(algorithm).update(text).digest('hex');
}

/** G0's `.stats.yml`: all four keys, with S's and C's real MD5s, so rung 2 and rung 3 pin. */
const acceptanceStats = [
  `configured_endpoints: ${String(acceptanceEndpointCount)}`,
  `openapi_spec_url: https://example.invalid/openapi-${digest('sha256', acceptanceSpecText)}.yml`,
  `openapi_spec_hash: ${digest('md5', acceptanceSpecText)}`,
  `config_hash: ${digest('md5', acceptanceConfigText)}`,
  '',
].join('\n');

/** A publish workflow and a custom edit in a generated file, both the customer's. */
export const acceptanceCustomFiles: ReadonlyArray<readonly [string, string]> = [
  ['README.md', '# SDK\n\nInstall it from the module proxy.\n'],
  ['.github/workflows/publish-release.yml', 'name: publish\non: release\n'],
];

/** One adoption to run: the repository, the flags and T1. */
export interface IAcceptanceScenario {
  /** The user's repository, a clone whose `origin` is the bare mirror. */
  sourcePath: string;
  /** Where stainlex runs, outside the repository. */
  startDirectory: string;
  /** `--frozen-at`. */
  frozenAt: Date;
  /** What rung 1 measured; `null` when no candidate loaded. */
  candidate: IAdoptionInputCandidate | null;
  /**
   * The files T1 changes over G0, by path. The scripted build output of target `go` is G0's tree
   * with these written over it; stainlex's real build is core's, which migrate cannot call.
   */
  regeneratedFiles: Readonly<Record<string, string>>;
  /** The pinned spec on disk, which the parity checks' mock serves. */
  specPath: string;
}

/** Steps 0 to 3 of one run: the scratch clone, every finding so far, and the step results. */
export interface IAdoptionStart {
  /** The scratch clone every step reads and writes. */
  workspace: IAdoptionWorkspace;
  /** Every finding of the run so far, in the order raised. */
  collector: DiagnosticCollector;
  /** The results of steps 0 to 3. */
  run: IAdoptionRun;
}

/** Steps 4 to 7 of one run, each `null` when it did not run. */
export interface IAdoptionSteps extends IAdoptionStart {
  /** Step 4, the classified drift; `null` when no T1 was written. */
  drift: IAdoptionDrift | null;
  /** Step 5, G1 and N1; `null` when no T1 was written or the drift is public. */
  integration: IAdoptionIntegration | null;
  /** Step 6; `null` when step 5 did not run, or deferred to a conflict review. */
  invariant: IAdoptionInvariant | null;
  /** Step 7; `null` when the layout step refused the repository. */
  releaseState: IAdoptionReleaseState | null;
  /** The open release PRs read from the forge for step 7; empty when none, or no layout. */
  openReleasePullRequests: readonly IAdoptionOpenReleasePullRequest[];
}

/**
 * Runs git with an empty environment and a fixed identity.
 *
 * @param repositoryPath - where git runs.
 * @param gitArguments - the subcommand and its arguments.
 * @returns stdout, trimmed.
 */
export function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(
    gitExecutable,
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t.invalid',
      ...gitArguments,
    ],
    { cwd: repositoryPath, env: {}, encoding: 'utf8' },
  );
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/**
 * Builds an adoptable scripted Go SDK repository: G0's `.stats.yml` pins S and C, N0 holds custom
 * code (one edit inside a generated file and a publish workflow) and the release files at `1.4.0`,
 * tagged `v1.4.0`. The bare mirror refuses non-fast-forward updates and is the working clone's
 * `origin`, fetched, as an exported repository is pushed to.
 *
 * @param parentDirectory - where the repository and its mirror are created.
 * @param name - the repository's directory name.
 * @param overrides - the builder options to vary.
 * @returns the working clone, its mirror and the two tips.
 */
export function buildAdoptableRepository(
  parentDirectory: string,
  name: string,
  overrides: Partial<IStainlessRepoOptions> = {},
): IStainlessRepository {
  const repository = buildStainlessRepository(parentDirectory, name, {
    sdk: 'go',
    manifestVersion: '1.4.0',
    releaseTag: 'v1.4.0',
    generatedExtraFiles: [['.stats.yml', acceptanceStats]],
    customerExtraFiles: acceptanceCustomFiles,
    ...overrides,
  });
  git(repository.mirrorPath, 'config', 'receive.denyNonFastForwards', 'true');
  git(repository.workingPath, 'remote', 'add', 'origin', repository.mirrorPath);
  git(repository.workingPath, 'fetch', '--quiet', 'origin');
  mkdirSync(join(parentDirectory, `${name}-start`));
  return repository;
}

/**
 * Measures a candidate the way the pipeline does: raw-byte hashes, blob ids and the endpoint count.
 *
 * @param services - the git service whose blob ids are used.
 * @param configText - C as given.
 * @returns the candidate.
 */
export function measureCandidate(
  services: IAcceptanceServices,
  configText: string = acceptanceConfigText,
): IAdoptionInputCandidate {
  const blobIds = services.gitRepositoryService.pathHistory;
  return {
    origin: '--spec and --config',
    configPath: '/acceptance/not-on-disk/stainless.yml',
    configMd5: digest('md5', configText),
    specMd5: digest('md5', acceptanceSpecText),
    specSha256: digest('sha256', acceptanceSpecText),
    configBlobId: blobIds.computeBlobId(Buffer.from(configText)),
    specBlobId: blobIds.computeBlobId(Buffer.from(acceptanceSpecText)),
    configuredEndpointCount: acceptanceEndpointCount,
    transformedSpecMatch: null,
  };
}

/**
 * Runs steps 0 to 3 as `adopt` does (M7 design §3.3): the scratch clone, the layout, the
 * preconditions, the workflow scan, the ladder and, only when the inputs are pinned and nothing
 * refused, T1 written from the scripted build output.
 *
 * @param services - the services.
 * @param scenario - the repository, the flags and T1.
 * @returns the clone, the collector and the step results.
 */
export async function startAdoption(
  services: IAcceptanceServices,
  scenario: IAcceptanceScenario,
): Promise<IAdoptionStart> {
  const module = services.migrateModule;
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const workspace = await module.adoptionWorkspaceService.createScratchClone({
    sourcePath: scenario.sourcePath,
    startDirectory: scenario.startDirectory,
    configRepositoryPath: null,
  });
  const repositoryPath = workspace.clonePath;
  const layoutRun = await module.adoptionLayoutService.detect({ repositoryPath, collector });
  const { layout } = layoutRun;
  if (layout === null) {
    return { workspace, collector, run: layoutRun };
  }
  const preconditions = await module.adoptionPreconditionService.checkPreconditions({
    repositoryPath,
    sourcePath: scenario.sourcePath,
    layout,
    frozenAt: scenario.frozenAt,
    collector,
  });
  await module.adoptionWorkflowScanService.scan({ repositoryPath, layout, collector });
  const inputPinning = await module.adoptionInputPinningService.pin({
    repositoryPath,
    layout,
    candidate: scenario.candidate,
    configRevision: null,
    collector,
  });
  const isRegenerable = preconditions.refusal === null && inputPinning.isPinned;
  const regeneration = isRegenerable
    ? await writeScriptedTree(services, { workspace, layout, target: 'go', collector }, scenario)
    : null;
  return { workspace, collector, run: { layout, preconditions, inputPinning, regeneration } };
}

/**
 * Writes T1 as step 3 does, from a scripted build output: G0's tree with the scenario's changes
 * written over it, under the clone's output root, then `writeRegeneratedTree`.
 *
 * @param services - the services.
 * @param treeRequest - the clone, its layout, the target and the collector.
 * @param scenario - the files T1 changes.
 * @returns the regeneration.
 */
async function writeScriptedTree(
  services: IAcceptanceServices,
  treeRequest: IAdoptionTreeRequest,
  scenario: IAcceptanceScenario,
): Promise<IAdoptionRegeneration> {
  const { workspace, layout, target } = treeRequest;
  const output = join(workspace.outputRoot, target);
  await services.gitRepositoryService.archiveRevision(
    workspace.clonePath,
    layout.generatedRef,
    output,
  );
  writeFiles(output, scenario.regeneratedFiles);
  return services.migrateModule.adoptionWorkspaceService.writeRegeneratedTree(treeRequest);
}

/**
 * Runs steps 4 and 5: the drift, then G1 and N1 unless the drift is public, which blocks them.
 *
 * @param services - the services.
 * @param start - steps 0 to 3; T1 must have been written.
 * @param specPath - the pinned spec.
 * @returns the drift and the integration (`null` for public drift).
 */
export async function classifyAndIntegrate(
  services: IAcceptanceServices,
  start: IAdoptionStart,
  specPath: string,
): Promise<Pick<IAdoptionSteps, 'drift' | 'integration'>> {
  const { workspace, collector, run } = start;
  const layout = requireLayout(run);
  const clonePath = workspace.clonePath;
  const drift = await services.adoptionDriftService.classify({
    clonePath,
    layout,
    target: 'go',
    formatter: null,
    specPath,
    idempotencyHeader: null,
    writerCheck: null,
    collector,
  });
  const integration = drift.hasPublicDrift
    ? null
    : await services.adoptionIntegrationService.integrate({
        clonePath,
        layout,
        target: 'go',
        botIdentity: acceptanceBotIdentity,
        generatorVersion: '0.0.0-acceptance',
        candidate: measureCandidate(services),
        inputPinning: requireInputPinning(run),
        drift,
        collector,
      });
  return { drift, integration };
}

/**
 * Runs every step of one adoption: 0 to 3, then 4 and 5 when T1 was written, 6 when N1 exists, and
 * 7 whenever the layout was read.
 *
 * @param services - the services.
 * @param scenario - the repository, the flags and T1.
 * @param host - the forge the open release PRs are read from.
 * @returns every step's result.
 */
export async function runAdoption(
  services: IAcceptanceServices,
  scenario: IAcceptanceScenario,
  host: IReviewRequestHost,
): Promise<IAdoptionSteps> {
  const start = await startAdoption(services, scenario);
  const isRegenerated = start.run.regeneration !== null;
  const { drift, integration } = isRegenerated
    ? await classifyAndIntegrate(services, start, scenario.specPath)
    : { drift: null, integration: null };
  return finishAdoption(services, { ...start, drift, integration }, host);
}

/**
 * Runs steps 6 and 7 after step 5.
 *
 * @param services - the services.
 * @param steps - steps 0 to 5.
 * @param host - the forge the open release PRs are read from.
 * @returns every step's result.
 */
export async function finishAdoption(
  services: IAcceptanceServices,
  steps: Pick<IAdoptionSteps, 'workspace' | 'collector' | 'run' | 'drift' | 'integration'>,
  host: IReviewRequestHost,
): Promise<IAdoptionSteps> {
  const { workspace, collector, run, integration } = steps;
  const module = services.migrateModule;
  const layout = run.layout;
  const invariant =
    layout === null || integration === null
      ? null
      : await services.adoptionInvariantService.verify({
          clonePath: workspace.clonePath,
          layout,
          integration,
          releaseManagedPaths: [],
          collector,
        });
  const openReleasePullRequests =
    layout === null
      ? []
      : await module.adoptionReleaseStateService.listOpenReleasePullRequests(host, layout);
  const releaseState =
    layout === null
      ? null
      : await module.adoptionReleaseStateService.read({
          repositoryPath: workspace.clonePath,
          layout,
          openReleasePullRequests,
          collector,
        });
  return { ...steps, invariant, releaseState, openReleasePullRequests };
}

/**
 * Narrows a run to its layout.
 *
 * @param run - steps 0 to 3.
 * @returns the layout.
 * @throws Error when the layout step refused the repository.
 */
export function requireLayout(run: IAdoptionRun): IAdoptionLayout {
  if (run.layout === null) {
    throw new Error('the layout step refused the repository');
  }
  return run.layout;
}

/**
 * Narrows a run to its input-pinning trace, which every run that wrote T1 has.
 *
 * @param run - steps 0 to 3.
 * @returns the trace.
 * @throws Error when the ladder did not run.
 */
function requireInputPinning(run: IAdoptionRun): IAdoptionInputPinning {
  if (run.inputPinning === null) {
    throw new Error('the input-pinning ladder did not run');
  }
  return run.inputPinning;
}

/**
 * Lists the `Adoption/*` findings of a run, each with its severity, in the order raised.
 *
 * @param diagnostics - the run's findings.
 * @returns each adoption code and its severity.
 */
export function listAdoptionCodes(diagnostics: readonly IDiagnostic[]): string[][] {
  return diagnostics
    .filter(({ code }) => code.startsWith('Adoption/'))
    .map(({ code, severity }) => [code, severity]);
}
