import { posix } from 'node:path';

import {
  type IConfigDocument,
  type IConfigModule,
  type IGithubPublishConfig,
  type IReleaseAssetConfig,
  type ISkippableTargetConfig,
  findTargetsNamingRepository,
  type IStainlessConfig,
  resolveProductionRepo,
  resolveReleaseBranch,
  resolveRepositorySlug,
} from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import type { GitPathHistoryService, IReleaseAsset } from '@stainlex/repo';

import { releaseAssetContentType } from '../constants/release-mode.constant.js';
import { ReleaseModeRefusedException } from '../exceptions/release-mode-refused.exception.js';
import type { IDependentCli } from '../interfaces/i-dependent-cli.js';
import type { IReleaseAssetSource } from '../interfaces/i-release-asset-source.js';
import type { IReleaseTarget } from '../interfaces/i-release-target.js';

/**
 * Resolves the release settings of the SDK repository a release run is in, from `stainless.yml`,
 * and reads the release assets (F38, F39; M6 task 591).
 *
 * @remarks
 * An SDK repository does not hold `stainless.yml`, so the workflow names it with `config_path`. The
 * target is the one whose `production_repo` names the repository the run is in (`owner/repo`,
 * compared ignoring case and any `#branch`): a stainlex rule, UNCONFIRMED against Stainless, whose
 * hosted service knew the repository of each target. Every key read here is used, never dropped
 * (P1): `publish.release.branch`, `publish.release.prerelease`, `publish.github.release_assets` and
 * `codeflow.reviewers`.
 */
export class ReleaseTargetService {
  /**
   * @param configModule - loads and validates `stainless.yml`.
   * @param pathHistory - reads each release asset's bytes from the release commit's tree.
   */
  constructor(
    private readonly configModule: IConfigModule,
    private readonly pathHistory: GitPathHistoryService,
  ) {}

  /**
   * Loads the config and resolves the repository's target.
   *
   * @param configPath - the `stainless.yml` the workflow names.
   * @param repository - `owner/repo`, the repository the run is in.
   * @param collector - receives the config's Errors and Fatals when it is invalid or malformed, each
   *   with its location. Its Notes and Warnings (a default applied, a deprecated key) concern the
   *   build that reads the whole config, which reports them, so they are not repeated in every
   *   release run.
   * @returns the target's release settings.
   * @throws ConfigFileNotFoundException when the file does not exist.
   * @throws PipelineStoppedException when the file is not well-formed YAML or JSON; its located
   *   Fatal is in `collector`.
   * @throws ReleaseModeRefusedException when the config is invalid, or no target or more than one
   *   names the repository, or an asset entry has no path.
   */
  resolveTarget(
    configPath: string,
    repository: string,
    collector: DiagnosticCollector,
  ): IReleaseTarget {
    const { configLoaderService, configValidationService } = this.configModule;
    const configCollector = new DiagnosticCollector(diagnosticCatalogue);
    let config: IStainlessConfig | null = null;
    let document: IConfigDocument | null = null;
    try {
      document = configLoaderService.load(configPath, configCollector);
      config = configValidationService.validate(document, configCollector);
    } finally {
      if (config === null) {
        const blocking = [DiagnosticSeverity.error, DiagnosticSeverity.fatal];
        configCollector
          .list()
          .filter((finding) => blocking.includes(finding.severity))
          .forEach((finding) => collector.add(finding));
      }
    }
    if (config === null) {
      throw new ReleaseModeRefusedException(`${configPath} is not a valid config`);
    }
    const [name, target] = this.findTarget(config, repository);
    const suppressionRules = this.configModule.diagnosticIgnoreRuleService.toSuppressionRules(
      config,
      document.positions,
      configCollector,
    );
    return { ...this.toReleaseTarget(name, target, config), suppressionRules };
  }

  /**
   * Reads the release keys of the repository's target.
   *
   * @param name - the target's name.
   * @param target - its block in `targets`.
   * @param config - the whole config, for `codeflow.reviewers` and the release branch.
   * @returns the release settings but the ignore rules, each key's default applied. The release branch comes from
   *   `resolveReleaseBranch`, F38's order shared by every reader of a release branch:
   *   `publish.release.branch`, then the `#branch` of `production_repo`, then `main`.
   */
  private toReleaseTarget(
    name: string,
    target: ISkippableTargetConfig,
    config: IStainlessConfig,
  ): Omit<IReleaseTarget, 'suppressionRules'> {
    const { release = {}, github = {} } = target.publish ?? {};
    return {
      name,
      releaseBranch: resolveReleaseBranch(config.targets, name, config.organization.github_org),
      prerelease: release.prerelease ?? false,
      assets: this.listAssets(name, github.release_assets, config),
      reviewers: config.codeflow?.reviewers ?? [],
      ...this.readCliSettings(name, config),
    };
  }

  /**
   * Lists the files to attach: the target's own, then those its MCP server's `publish.github.release_assets` names
   * (F31, D198), because one release ships both packages. A name the target already uses is attached once.
   */
  private listAssets(
    name: string,
    entries: IGithubPublishConfig['release_assets'] = [],
    config: IStainlessConfig,
  ): IReleaseAssetSource[] {
    const mcpEntries = name === 'typescript' ? this.listMcpAssetEntries(config) : [];
    const assets = [...entries, ...mcpEntries].map((entry) => this.toAssetSource(entry));
    return assets.filter(
      (asset, index) => assets.findIndex((other) => other.name === asset.name) === index,
    );
  }

  /** The entries under the MCP server's own `publish.github.release_assets`. */
  private listMcpAssetEntries({
    targets,
  }: IStainlessConfig): ReadonlyArray<string | IReleaseAssetConfig> {
    const mcpServer = targets?.typescript?.options?.mcp_server;
    return typeof mcpServer === 'object' ? (mcpServer.publish?.github?.release_assets ?? []) : [];
  }

  /** What only a CLI's release and its Go SDK's read (M10 task 833). */
  private readCliSettings(
    name: string,
    config: IStainlessConfig,
  ): Pick<IReleaseTarget, 'cliModulePath' | 'dependentCli'> {
    return {
      cliModulePath: name === 'cli' ? this.resolveCliModulePath(config) : null,
      dependentCli: name === 'go' ? this.findDependentCli(config) : null,
    };
  }

  /** The CLI's module path as `build` resolves it: `go_module_path_override`, else its repository's address. */
  private resolveCliModulePath({ organization, targets }: IStainlessConfig): string | null {
    const override = targets?.cli?.options?.go_module_path_override;
    const slug = resolveRepositorySlug(
      resolveProductionRepo(targets?.cli?.production_repo, organization.github_org),
    );
    return override ?? (slug === null ? null : `github.com/${slug}`);
  }

  /** The CLI built on the Go SDK, or `null` when the config has none or skips it. */
  private findDependentCli({ organization, targets }: IStainlessConfig): IDependentCli | null {
    const cli = targets?.cli;
    return cli === undefined || cli.skip === true
      ? null
      : {
          productionRepo:
            resolveProductionRepo(cli.production_repo, organization.github_org) ?? null,
          pinnedSdkVersion: cli.options?.go_sdk_version ?? null,
        };
  }

  /**
   * Reads each asset's bytes from the release commit's tree, through git, never from the checkout.
   *
   * @param repositoryPath - the SDK repository's clone.
   * @param releaseCommit - the merge commit being released, whose tree every asset path is read in.
   * @param assets - the assets the target names.
   * @returns each asset's name, media type and bytes, in config order.
   * @throws ReleaseModeRefusedException when a path leaves the repository, or the commit holds no
   *   regular file there: a missing file, a directory, or a symlink wherever it points.
   * @remarks
   * Reading the tree, not the checkout, makes the assets exactly what was merged whatever ref
   * `actions/checkout` put on disk, and a symlink can never carry a file from outside the repository
   * into a public release (task 591 review, I2 and I3).
   */
  async readAssets(
    repositoryPath: string,
    releaseCommit: string,
    assets: readonly IReleaseAssetSource[],
  ): Promise<IReleaseAsset[]> {
    const read: IReleaseAsset[] = [];
    for (const asset of assets) {
      const path = posix.normalize(asset.path.replaceAll('\\', '/'));
      const isInside =
        path !== '.' &&
        !posix.isAbsolute(path) &&
        !/^[A-Za-z]:/.test(path) &&
        !path.split('/').includes('..');
      if (!isInside) {
        throw new ReleaseModeRefusedException(
          `the release asset '${asset.path}' is not a path inside the repository`,
        );
      }
      const bytes = await this.pathHistory.readFileBytesAt(repositoryPath, releaseCommit, path);
      if (bytes === null) {
        throw new ReleaseModeRefusedException(
          `the release asset '${asset.path}' is not a regular file in ${releaseCommit}; a symlink is refused`,
        );
      }
      read.push({ name: asset.name, contentType: releaseAssetContentType, bytes });
    }
    return read;
  }

  /**
   * Picks the one target whose `production_repo` names the repository.
   *
   * @throws ReleaseModeRefusedException when none or more than one does.
   */
  private findTarget(
    config: IStainlessConfig,
    repository: string,
  ): [string, ISkippableTargetConfig] {
    const names = findTargetsNamingRepository(
      config.targets,
      repository,
      config.organization.github_org,
    );
    const [name] = names;
    const target = name === undefined ? undefined : { ...config.targets }[name];
    if (name === undefined || target === undefined || names.length > 1) {
      const found = names.length === 0 ? 'none' : names.join(', ');
      throw new ReleaseModeRefusedException(
        `exactly one target's production_repo must name ${repository}, and ${found} does`,
      );
    }
    return [name, target];
  }

  /**
   * Names an asset entry: a bare path is shown by its file name, an object by its `name` when it
   * has one. Naming a bare path by its file name is a stainlex choice, UNCONFIRMED.
   *
   * @throws ReleaseModeRefusedException when an object entry has no path.
   */
  private toAssetSource(entry: string | IReleaseAssetConfig): IReleaseAssetSource {
    const path = typeof entry === 'string' ? entry : (entry.path ?? '');
    if (path === '') {
      throw new ReleaseModeRefusedException('a publish.github.release_assets entry has no path');
    }
    const name = typeof entry === 'string' ? undefined : entry.name;
    return { name: name ?? posix.basename(path.replaceAll('\\', '/')), path };
  }
}
