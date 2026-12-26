import { compareOrdinal } from '@stainlex/surface';
import {
  type IRegistryPublishingModel,
  type ISdkModel,
  type ITargetPackageModel,
  mcpServerPackageDirectory,
  mcpServerPublishDirectory,
  npmRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import {
  type IOutputFile,
  npmWorkflowNodeVersion,
  packageManagerCommands,
  pinnedCheckoutActionReference,
  pinnedDownloadArtifactActionReference,
  pinnedSetupNodeActionReference,
  pinnedUploadArtifactActionReference,
} from '@stainlex/writer-kit';

import {
  buildNpmPublishScript,
  npmPublishScriptPath,
  npmPublishWorkflowPath,
  npmTokenVariable,
} from '../constants/npm-publish.constant.js';
import {
  checkNpmPackagesScript,
  checkNpmPackagesScriptPath,
  uploadReleaseAssetsScript,
  uploadReleaseAssetsScriptPath,
} from '../constants/npm-release-scripts.constant.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRepositoryCheck } from '../interfaces/i-repository-check.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';

/** The workflow artifact, and the folder, that hold the release assets between the two jobs. */
const releaseAssetsName = 'release-assets';

/** Installs the SDK's packages and those of the packages beside it (F34). */
const sdkBootstrapCommand = 'bash ./scripts/bootstrap';

/**
 * Publishes the TypeScript package, and the MCP server package beside it, to npm: `.github/workflows/publish-npm.yml` and
 * `bin/publish-npm`, from `targets.typescript.publish.npm` (F39, M6 task 579).
 *
 * @remarks
 * The workflow is shaped from the bot-only `hy-ts publish-npm.yml@22f83f9` and
 * `is-ts publish-npm.yml@3c85fd3` (release workflow observed, §5.2): name `Publish NPM`, run when a
 * release is published and by hand, one `publish` job on `ubuntu-latest` that checks out, sets up
 * Node (20 there, {@link npmWorkflowNodeVersion} here), installs and runs `bash ./bin/publish-npm`. Under OIDC the job holds
 * `contents: read, id-token: write` and passes no token (`hy-ts :15-17`); with a token it passes
 * `NPM_TOKEN` from the secret of that name (`is-ts :42-43`). Actions are pinned by SHA (§6).
 * Stainlex's own, UNCONFIRMED choices:
 * - `contents: read` for the job that publishes, always. A package with a release asset adds a second job, the only one
 *   with `contents: write`: it runs no install and no build, and attaches what the first job built to the release
 *   (M9 task 757). `is-ts` gives `contents: write` to its one job;
 * - every package published to npm, in `directory` order, from its own directory (task 725); the MCP server's
 *   from the folder its build fills (`mcpServerPublishDirectory`);
 * - an SDK with an MCP server installs through `scripts/bootstrap`, which installs the server's packages too:
 *   the build the script runs compiles both;
 * - the secret is `secrets.NPM_TOKEN` alone: the observed `<ORG>_NPM_TOKEN ||` prefix has no
 *   documented derivation;
 * - pnpm is installed by the step `ci.yml` uses (`npm install --global pnpm`), not
 *   `pnpm/action-setup@v4` (`hy-ts :27-28`), which needs a `packageManager` field the generated
 *   `package.json` does not have;
 * - `release_environment` is the job's `environment` (F39 "Must do" names it the publish job's
 *   environment; the line is observed in `an-ts publish-npm.yml:15`), written as a quoted YAML
 *   string so free text cannot change the workflow;
 * - the header comment names no repository URL.
 */
export class NpmRegistryPublisher implements IRegistryPublisher {
  /** npm. */
  readonly registry: string = npmRegistry;

  /**
   * Lists the workflow and the script, when a package of the SDK is published to npm.
   *
   * @param model - the SDK model: its npm entry, and the package manager that installs and builds.
   * @returns the workflow, then the script; with an MCP server, also what attaches its bundle to the release and what
   *   the release doctor checks npm with; none when npm publishing is off.
   */
  listFiles(model: ISdkModel): IOutputFile[] {
    const npm = this.findNpmPublishing(model);
    if (npm === null) {
      return [];
    }
    const npmPackages = this.listNpmPackages(model);
    const hasMcpServer = model.targetPackages.some(
      ({ directory }) => directory === mcpServerPackageDirectory,
    );
    const assetPaths = npmPackages.flatMap(({ directory, releaseAssetPattern }) =>
      releaseAssetPattern === null ? [] : [`${directory}/${releaseAssetPattern}`],
    );
    const commands = packageManagerCommands[model.client.packageManager];
    return [
      {
        path: npmPublishWorkflowPath,
        content: this.buildWorkflow(
          npm,
          hasMcpServer ? sdkBootstrapCommand : commands.install,
          commands.setupSteps,
          assetPaths,
        ),
      },
      {
        path: npmPublishScriptPath,
        content: buildNpmPublishScript(
          `${commands.runScript} build`,
          npmPackages.map(({ directory }) =>
            directory === mcpServerPackageDirectory ? mcpServerPublishDirectory : directory,
          ),
        ),
      },
      ...(assetPaths.length === 0
        ? []
        : [{ path: uploadReleaseAssetsScriptPath, content: uploadReleaseAssetsScript }]),
      ...(npmPackages.length === 1
        ? []
        : [{ path: checkNpmPackagesScriptPath, content: checkNpmPackagesScript }]),
    ];
  }

  /**
   * Lists `NPM_TOKEN` when npm publishing uses a token; nothing under OIDC (F39 acceptance 1).
   *
   * @param model - the SDK model.
   * @returns the token check, or none.
   */
  listDoctorChecks(model: ISdkModel): IDoctorCheck[] {
    const npm = this.findNpmPublishing(model);
    return npm?.authMethod === RegistryAuthMethod.token
      ? [
          {
            registry: this.registry,
            variableName: npmTokenVariable,
            releaseEnvironment: npm.releaseEnvironment,
          },
        ]
      : [];
  }

  /**
   * Has the release doctor ask npm whether a release can publish every package of an SDK that has more than one (M9 task
   * 757). An SDK alone keeps the doctor it had.
   *
   * @param model - the SDK model.
   * @returns the check, or none.
   */
  listRepositoryChecks(model: ISdkModel): IRepositoryCheck[] {
    const npmPackages = this.listNpmPackages(model);
    return npmPackages.length < 2
      ? []
      : [
          {
            test: `bash ./${checkNpmPackagesScriptPath} ${npmPackages.map(({ directory }) => directory).join(' ')}`,
            problem: 'npm would refuse this release: see the lines above.',
          },
        ];
  }

  /** Finds the first npm entry of the SDK's packages, or `null` when none is published to npm. */
  private findNpmPublishing(model: ISdkModel): IRegistryPublishingModel | null {
    return (
      this.listNpmPackages(model)
        .flatMap(({ registries }) => registries)
        .find(({ registry }) => registry === this.registry) ?? null
    );
  }

  /** Lists the packages published to npm, in `directory` order, so the output is deterministic (P3). */
  private listNpmPackages(model: ISdkModel): ITargetPackageModel[] {
    return model.targetPackages
      .filter(({ registries }) => registries.some(({ registry }) => registry === this.registry))
      .sort((left, right) => compareOrdinal(left.directory, right.directory));
  }

  /**
   * Writes the workflow.
   *
   * @param npm - the auth method and the environment.
   * @param install - the package manager's install command.
   * @param setupSteps - the steps that install the package manager on the runner, if any.
   * @param assetPaths - the patterns of the files a second job attaches to the release; none for no such job.
   */
  private buildWorkflow(
    npm: IRegistryPublishingModel,
    install: string,
    setupSteps: string,
    assetPaths: readonly string[],
  ): string {
    const isOidc = npm.authMethod === RegistryAuthMethod.oidc;
    const environment =
      npm.releaseEnvironment === null
        ? ''
        : `    environment: ${JSON.stringify(npm.releaseEnvironment)}\n`;
    const permissions = isOidc
      ? `    permissions:\n      contents: read\n      id-token: write\n`
      : `    permissions:\n      contents: read\n`;
    const tokenEnvironment = isOidc
      ? ''
      : `        env:\n          ${npmTokenVariable}: \${{ secrets.${npmTokenVariable} }}\n`;
    return `# Runs when a GitHub release is published. Run it by hand to publish again after a failure.
name: Publish NPM
on:
  workflow_dispatch:

  release:
    types: [published]

jobs:
  publish:
    name: publish
    runs-on: ubuntu-latest
${environment}${permissions}
    steps:
      - uses: ${pinnedCheckoutActionReference}

      - name: Set up Node
        uses: ${pinnedSetupNodeActionReference}
        with:
          node-version: '${npmWorkflowNodeVersion}'

${setupSteps}      - name: Install dependencies
        run: |
          ${install}

      - name: Publish to NPM
        run: |
          bash ./${npmPublishScriptPath}
${tokenEnvironment}${this.buildAssetSteps(assetPaths)}`;
  }

  /**
   * Writes the end of the workflow that attaches files to the GitHub release: the last step of the publish job, which
   * keeps the files, and the job that may write to the release.
   *
   * @param assetPaths - the files' patterns, from the SDK's root.
   * @returns the text; empty without a pattern.
   */
  private buildAssetSteps(assetPaths: readonly string[]): string {
    return assetPaths.length === 0
      ? ''
      : `
      - name: Keep the release assets for the next job
        uses: ${pinnedUploadArtifactActionReference}
        with:
          name: ${releaseAssetsName}
          path: |
${assetPaths.map((path) => `            ${path}\n`).join('')}          if-no-files-found: error
          overwrite: true

  # The only job that may write to the repository. It installs and builds nothing.
  upload_release_assets:
    name: upload release assets
    needs: publish
    runs-on: ubuntu-latest
    permissions:
      contents: write

    steps:
      - uses: ${pinnedCheckoutActionReference}
        with:
          persist-credentials: false

      - name: Get the release assets
        uses: ${pinnedDownloadArtifactActionReference}
        with:
          name: ${releaseAssetsName}
          path: ${releaseAssetsName}

      - name: Attach them to the GitHub release
        run: |
          bash ./${uploadReleaseAssetsScriptPath} ${releaseAssetsName}
        env:
          GH_REPO: \${{ github.repository }}
          GH_TOKEN: \${{ github.token }}
          RELEASE_TAG: \${{ github.event.release.tag_name }}
`;
  }
}
