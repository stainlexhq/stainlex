import {
  type IRegistryPublishingModel,
  type ISdkModel,
  jsrRegistry,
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
  buildJsrConfig,
  jsrConfigPath,
  jsrPublishScript,
  jsrPublishScriptPath,
  jsrPublishWorkflowPath,
  jsrTokenVariable,
} from '../constants/jsr-publish.constant.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';

/**
 * Publishes the TypeScript package to JSR: `jsr.json`, `.github/workflows/publish-jsr.yml` and `bin/publish-jsr`, from
 * `targets.typescript.publish.jsr` (F39).
 *
 * @remarks
 * No pinned SDK publishes to JSR (release workflow observed, §8), so all of it is stainlex's own, UNCONFIRMED, in the
 * shape of `publish-npm.yml`: run when a release is published and by hand, one `publish` job, actions pinned by SHA,
 * `release_environment` as a quoted YAML string. Under OIDC the job holds `contents: read, id-token: write`, as JSR's
 * own example does (https://jsr.io/docs/publishing-packages, read 2027-01-01), and passes no token. The dependencies
 * are installed because Deno reads their versions from `node_modules`. The MCP server beside the SDK is not published
 * to JSR: it is a program, and npm is where it is run from.
 */
export class JsrRegistryPublisher implements IRegistryPublisher {
  /** JSR. */
  readonly registry: string = jsrRegistry;

  /**
   * Lists the workflow, the script and JSR's config file, when the package is published to JSR.
   *
   * @param model - the SDK model: its JSR entry, and the package manager that installs.
   * @returns the three files; none when JSR publishing is off.
   */
  listFiles(model: ISdkModel): IOutputFile[] {
    const jsr = this.findJsrPublishing(model);
    if (jsr?.packageName === undefined) {
      return [];
    }
    return [
      { path: jsrPublishWorkflowPath, content: this.buildWorkflow(jsr, model) },
      { path: jsrPublishScriptPath, content: jsrPublishScript },
      { path: jsrConfigPath, content: buildJsrConfig(jsr.packageName) },
    ];
  }

  /**
   * Lists `JSR_TOKEN` when JSR publishing uses a token; nothing under OIDC.
   *
   * @param model - the SDK model.
   * @returns the token check, or none.
   */
  listDoctorChecks(model: ISdkModel): IDoctorCheck[] {
    const jsr = this.findJsrPublishing(model);
    return jsr?.authMethod === RegistryAuthMethod.token
      ? [
          {
            registry: this.registry,
            variableName: jsrTokenVariable,
            releaseEnvironment: jsr.releaseEnvironment,
          },
        ]
      : [];
  }

  /** Finds the JSR entry of the TypeScript package, or `undefined` when it is not published to JSR. */
  private findJsrPublishing(model: ISdkModel): IRegistryPublishingModel | undefined {
    return model.targetPackages
      .flatMap(({ registries }) => registries)
      .find(({ registry }) => registry === this.registry);
  }

  /**
   * Writes the workflow.
   *
   * @param jsr - the auth method and the environment.
   * @param model - the SDK model, for its package manager.
   */
  private buildWorkflow(jsr: IRegistryPublishingModel, model: ISdkModel): string {
    const isOidc = jsr.authMethod === RegistryAuthMethod.oidc;
    const { install, setupSteps } = packageManagerCommands[model.client.packageManager];
    const environment =
      jsr.releaseEnvironment === null
        ? ''
        : `    environment: ${JSON.stringify(jsr.releaseEnvironment)}\n`;
    const permissions = `    permissions:\n      contents: read\n${isOidc ? '      id-token: write\n' : ''}`;
    const tokenEnvironment = isOidc
      ? ''
      : `        env:\n          ${jsrTokenVariable}: \${{ secrets.${jsrTokenVariable} }}\n`;
    return `# Runs when a GitHub release is published. Run it by hand to publish again after a failure.
name: Publish JSR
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

      - name: Publish to JSR
        run: |
          bash ./${jsrPublishScriptPath}
${tokenEnvironment}`;
  }
}
