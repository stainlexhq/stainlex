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
  packageManagerCommands,
  pinnedCheckoutActionReference,
  pinnedSetupNodeActionReference,
} from '@stainlex/writer-kit';

import {
  buildNpmPublishScript,
  npmPublishScriptPath,
  npmPublishWorkflowPath,
  npmTokenVariable,
} from '../constants/npm-publish.constant.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';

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
 * Node 20, installs and runs `bash ./bin/publish-npm`. Under OIDC the job holds
 * `contents: read, id-token: write` and passes no token (`hy-ts :15-17`); with a token it passes
 * `NPM_TOKEN` from the secret of that name (`is-ts :42-43`). Actions are pinned by SHA (§6).
 * Stainlex's own, UNCONFIRMED choices:
 * - `contents: read` unless a package declares a release asset, when the job holds `contents: write`
 *   for the upload (`is-ts` has `contents: write`, which its MCP upload step needs; M8 task 725);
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
   * @returns the workflow, then the script; none when npm publishing is off.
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
    const commands = packageManagerCommands[model.client.packageManager];
    return [
      {
        path: npmPublishWorkflowPath,
        content: this.buildWorkflow(
          npm,
          hasMcpServer ? sdkBootstrapCommand : commands.install,
          commands.setupSteps,
          npmPackages.some(({ releaseAssetPattern }) => releaseAssetPattern !== null),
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
   * @param hasReleaseAsset - whether a package uploads a release asset, which needs `contents: write`.
   */
  private buildWorkflow(
    npm: IRegistryPublishingModel,
    install: string,
    setupSteps: string,
    hasReleaseAsset: boolean,
  ): string {
    const isOidc = npm.authMethod === RegistryAuthMethod.oidc;
    const environment =
      npm.releaseEnvironment === null
        ? ''
        : `    environment: ${JSON.stringify(npm.releaseEnvironment)}\n`;
    const contents = hasReleaseAsset ? 'write' : 'read';
    const permissions = isOidc
      ? `    permissions:\n      contents: ${contents}\n      id-token: write\n`
      : `    permissions:\n      contents: ${contents}\n`;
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
          node-version: '20'

${setupSteps}      - name: Install dependencies
        run: |
          ${install}

      - name: Publish to NPM
        run: |
          bash ./${npmPublishScriptPath}
${tokenEnvironment}`;
  }
}
