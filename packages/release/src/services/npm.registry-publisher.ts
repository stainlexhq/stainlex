import {
  type IRegistryPublishingModel,
  type ISdkModel,
  npmRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import {
  type IOutputFile,
  npmWorkflowNodeVersion,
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

/**
 * Publishes the TypeScript package to npm: `.github/workflows/publish-npm.yml` and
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
 * - `contents: read` in token mode (`is-ts` has `contents: write`, which its MCP upload step needs);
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
   * Lists the workflow and the script, when the TypeScript package is published to npm.
   *
   * @param model - the SDK model: its npm entry, and the package manager that installs and builds.
   * @returns the workflow, then the script; none when npm publishing is off.
   */
  listFiles(model: ISdkModel): IOutputFile[] {
    const npm = this.findNpmPublishing(model);
    if (npm === null) {
      return [];
    }
    const commands = packageManagerCommands[model.client.packageManager];
    return [
      {
        path: npmPublishWorkflowPath,
        content: this.buildWorkflow(npm, commands.install, commands.setupSteps),
      },
      { path: npmPublishScriptPath, content: buildNpmPublishScript(`${commands.runScript} build`) },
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

  /** Finds the npm entry of the TypeScript package, or `null` when it is not published to npm. */
  private findNpmPublishing(model: ISdkModel): IRegistryPublishingModel | null {
    return (
      model.targetPackages
        .flatMap(({ registries }) => registries)
        .find(({ registry }) => registry === this.registry) ?? null
    );
  }

  /**
   * Writes the workflow.
   *
   * @param npm - the auth method and the environment.
   * @param install - the package manager's install command.
   * @param setupSteps - the steps that install the package manager on the runner, if any.
   */
  private buildWorkflow(
    npm: IRegistryPublishingModel,
    install: string,
    setupSteps: string,
  ): string {
    const isOidc = npm.authMethod === RegistryAuthMethod.oidc;
    const environment =
      npm.releaseEnvironment === null
        ? ''
        : `    environment: ${JSON.stringify(npm.releaseEnvironment)}\n`;
    const permissions = isOidc
      ? '    permissions:\n      contents: read\n      id-token: write\n'
      : '    permissions:\n      contents: read\n';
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
${tokenEnvironment}`;
  }
}
