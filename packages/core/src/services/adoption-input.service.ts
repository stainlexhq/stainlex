import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

import { type IJsonObject, type ITargetsConfig, resolveProductionRepo } from '@stainlex/config';
import { FailOnThreshold } from '@stainlex/diagnostics';
import {
  type IAdoptionInputCandidate,
  type IAdoptionWorkspace,
  type IPairedConfigCommit,
  inputsUnpinnedCode,
  shortHashLength,
} from '@stainlex/migrate';
import type { ISpecDocument } from '@stainlex/openapi';

import type { IAdoptRequest } from '../interfaces/i-adopt-request.js';
import type { IAdoptionInputParts } from '../interfaces/i-adoption-input-parts.js';
import type { IAdoptionInputs } from '../interfaces/i-adoption-inputs.js';
import type { IBuildLoaded } from '../interfaces/i-build-loaded.js';
import type { IBuildSourceRequest } from '../interfaces/i-build-source-request.js';

/** Rung 1's name for a candidate from the flags. */
const flagsOrigin = '--spec and --config';

/**
 * Measures `adopt`'s candidate spec and config for the input-pinning ladder (F46, M7 design §3.3
 * step 2): loads them through the build's own stages up to the SDK model, writing nothing, and
 * returns the evidence the ladder compares with the repository.
 *
 * @remarks
 * - The candidate is `--spec` and `--config` when given. Otherwise it is rung 4's one config-repo
 *   commit, whose tree is written from the scratch clone's copy into the clone's `.git` and loaded
 *   with the workspace file's `stainless_config` and `openapi_spec` as explicit paths, so discovery
 *   never walks up into the user's directories (task 620). A commit whose workspace file names no
 *   spec is not measured.
 * - Hashes are over the raw bytes as read (`config_hash` and `openapi_spec_hash` are MD5s of the raw
 *   files, reference SDKs v1 §3); the SHA-256 and blob id of the spec are taken only for a
 *   single-file spec.
 * - The endpoint count is the SDK model's `configuredEndpointCount`, the number `build` writes as
 *   `configured_endpoints`.
 * - The exported transformed spec is compared with stainlex's transformed document as parsed data,
 *   so key order and formatting do not count. The front end refuses a path that does not exist
 *   (P1), so a given path is read; a file that is not YAML or JSON raises `YamlSyntaxException`.
 * - The run's own findings are the build's and `lint`'s to report, not adopt's. Only the config's
 *   reasoned rules for `Adoption/InputsUnpinned` are kept, so a bare `true` never confirms inputs.
 */
export class AdoptionInputService {
  /**
   * @param parts - the build, the hash service, the YAML parser and the git service.
   */
  constructor(private readonly parts: IAdoptionInputParts) {}

  /**
   * Measures the candidate from `--spec` and `--config`.
   *
   * @param request - the candidate's sources and the exported transformed spec's path.
   * @returns the candidate, or `null` when no sources were given or the config or spec did not load,
   *   with the reasoned suppression rules, the sources and the targets' `production_repo`.
   * @throws DomainException for a deliberate failure, such as a missing spec.
   */
  async measureCandidate(request: IAdoptRequest): Promise<IAdoptionInputs> {
    if (request.candidateSources === null) {
      return { candidate: null, suppressionRules: [], sources: null, productionRepositories: {} };
    }
    return this.measureSources(request.candidateSources, flagsOrigin, request.transformedSpecPath);
  }

  /**
   * Measures rung 4's one config-repo commit as the candidate, when `--spec` and `--config` were
   * not given (task 620, hand-off 1).
   *
   * @param workspace - the scratch clone, which holds the commit and receives its tree.
   * @param pairedCommit - the commit and the inputs its workspace file names.
   * @param transformedSpecPath - the exported transformed spec, or `null`.
   * @returns what {@link measureCandidate} returns, for the commit's config and spec.
   * @throws GitCommandFailedException when the commit's tree cannot be written.
   * @throws DomainException for a deliberate failure, such as a missing spec.
   */
  async measureConfigCommit(
    workspace: IAdoptionWorkspace,
    pairedCommit: IPairedConfigCommit,
    transformedSpecPath: string | null,
  ): Promise<IAdoptionInputs> {
    const { commit, paths } = pairedCommit;
    if (paths.specPath === null) {
      return { candidate: null, suppressionRules: [], sources: null, productionRepositories: {} };
    }
    const { clonePath, inputsRoot } = workspace;
    await this.parts.gitRepositoryService.archiveRevision(clonePath, commit.commit, inputsRoot);
    const sources: IBuildSourceRequest = {
      startDirectory: inputsRoot,
      configOverride: paths.configPath,
      specOverrides: [paths.specPath],
      isVerbose: false,
      allowRemoteRefs: false,
    };
    const origin = `config-repo commit ${commit.commit.slice(0, shortHashLength)} (${paths.configPath}, ${paths.specPath})`;
    return this.measureSources(sources, origin, transformedSpecPath);
  }

  /**
   * Loads sources up to the SDK model and measures them.
   *
   * @param sources - where the candidate is read from.
   * @param origin - rung 1's name for it.
   * @param transformedSpecPath - the exported transformed spec, or `null`.
   * @returns the candidate (`null` when the config or spec did not load), the reasoned rules, the
   *   sources and the targets' `production_repo`.
   */
  private async measureSources(
    sources: IBuildSourceRequest,
    origin: string,
    transformedSpecPath: string | null,
  ): Promise<IAdoptionInputs> {
    const { loaded, model, suppressionRules } = await this.parts.buildService.inspectModel({
      ...sources,
      failOn: FailOnThreshold.never,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });
    const reasonedRules = suppressionRules.filter(
      ({ code, reason }) => code === inputsUnpinnedCode && reason !== null,
    );
    const spec = loaded?.spec ?? null;
    if (spec === null || loaded === null) {
      return {
        candidate: null,
        suppressionRules: reasonedRules,
        sources,
        productionRepositories: {},
      };
    }
    const candidate: IAdoptionInputCandidate = {
      ...this.toCandidate(loaded, spec, origin, model?.configuredEndpointCount ?? null),
      transformedSpecMatch: await this.compareTransformedSpec(
        transformedSpecPath,
        spec.bundledDocument,
      ),
    };
    return {
      candidate,
      suppressionRules: reasonedRules,
      sources,
      productionRepositories: this.listProductionRepositories(loaded),
    };
  }

  /**
   * Lists each target's resolved `production_repo` (`resolveProductionRepo`), which picks the target that is T1 (task 620).
   *
   * @param loaded - what the run loaded; a config that did not validate has no targets.
   * @returns the resolved `production_repo` by target name, for the targets that set one.
   */
  private listProductionRepositories(loaded: IBuildLoaded): Readonly<Record<string, string>> {
    const targets: ITargetsConfig = loaded.config?.targets ?? {};
    const githubOrg = loaded.config?.organization.github_org;
    const repositories: Record<string, string> = {};
    for (const target of Object.keys(targets)) {
      const productionRepo = this.isListedTarget(targets, target)
        ? resolveProductionRepo(targets[target]?.production_repo, githubOrg)
        : undefined;
      if (typeof productionRepo === 'string') {
        repositories[target] = productionRepo;
      }
    }
    return repositories;
  }

  /**
   * Tells whether the `targets` section holds a block under a name.
   *
   * @param targets - the config's `targets` section.
   * @param name - a target name.
   * @returns whether it is one of the section's keys, which narrows the name to them.
   */
  private isListedTarget(targets: ITargetsConfig, name: string): name is keyof ITargetsConfig {
    return Object.hasOwn(targets, name);
  }

  /**
   * Measures a loaded config and spec, all but the transformed-spec comparison.
   *
   * @param loaded - what the run loaded.
   * @param spec - the loaded spec.
   * @param origin - rung 1's name for the candidate.
   * @param configuredEndpointCount - the SDK model's count, or `null` when it was not built.
   * @returns the candidate's hashes, blob ids and count.
   */
  private toCandidate(
    loaded: IBuildLoaded,
    spec: ISpecDocument,
    origin: string,
    configuredEndpointCount: number | null,
  ): Omit<IAdoptionInputCandidate, 'transformedSpecMatch'> {
    const { inputHashService } = this.parts.openapiModule;
    const { pathHistory } = this.parts.gitRepositoryService;
    const configBytes = loaded.configDocument.rawBytes;
    const [onlySpecFile] = spec.sourceFiles;
    const singleSpec = spec.sourceFiles.length === 1 ? (onlySpecFile ?? null) : null;
    return {
      origin,
      configPath: loaded.workspace.configPath,
      configMd5: inputHashService.md5Hex(configBytes),
      specMd5: inputHashService.hashSpecSources(spec.sourceFiles),
      specSha256: singleSpec === null ? null : inputHashService.sha256Hex(singleSpec.rawBytes),
      configBlobId: pathHistory.computeBlobId(configBytes),
      specBlobId: singleSpec === null ? null : pathHistory.computeBlobId(singleSpec.rawBytes),
      configuredEndpointCount,
    };
  }

  /**
   * Compares the exported transformed spec with stainlex's, as parsed data.
   *
   * @param path - the exported file, or `null` when none was given.
   * @param transformed - stainlex's spec after `openapi.transforms`.
   * @returns whether they are equal; `null` when no file was given.
   * @throws YamlSyntaxException when the file is not one well-formed YAML or JSON document.
   */
  private async compareTransformedSpec(
    path: string | null,
    transformed: IJsonObject,
  ): Promise<boolean | null> {
    if (path === null) {
      return null;
    }
    const exported = this.parts.yamlSourceService.parse(path, await readFile(path));
    return isDeepStrictEqual(exported.data, transformed);
  }
}
