import { compareOrdinal } from '@stainlex/sdk-model';
import {
  buildShellScript,
  type IDependencyRelease,
  type IOutputFile,
  goTarget,
  renderMockScriptLines,
  renderMockTestPreludeLines,
  renderValidatorFlags,
  stampScriptFileHeader,
} from '@stainlex/writer-kit';

import { renderCliCiWorkflow } from '../constants/cli-ci-workflow.constant.js';
import { allCliRequirements, listCliGoSumLines } from '../constants/cli-go-sum.constant.js';
import {
  cliFormatLines,
  cliLintLines,
  cliTestRunLines,
  listCliScriptOutputs,
  toCliBootstrapLines,
  toCliBuildLines,
  toCliLinkLines,
  toCliRunLines,
  toCliUnlinkLines,
} from '../constants/cli-scripts.constant.js';
import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';

/**
 * Writes a CLI repository's package files: its CI, `.gitignore`, `go.mod`, `go.sum` and `scripts/` (F30, M10 task 810; design
 * §2 and §4.4).
 *
 * @remarks
 * - `go.mod` requires the Go SDK at its version and never replaces it, or `go install` of the CLI would
 *   fail (D200). The local SDK is `go.work`'s, outside the repository (M10 task 815).
 * - `go.sum` holds the Go SDK's own lines only once the SDK is released; `scripts/bootstrap` completes it.
 * - `ci.yml` is written here, not with the publish files, so `codeflow.publish_packages: false` keeps it, as in the Go SDK.
 * - `.stats.yml` is the artefacts package's, as for every target (`ArtefactKind.stats`).
 */
export class CliPackageFilesService {
  /**
   * Lists the files.
   *
   * @param context - what the CLI is written from.
   * @param dependencyReleases - what the Go SDK has released: empty in `build` (ruling R35).
   * @returns the files, in path order.
   */
  listFiles(
    context: ICliWriteContext,
    dependencyReleases: ReadonlyMap<string, IDependencyRelease>,
  ): IOutputFile[] {
    const sdkLines = dependencyReleases.get(goTarget)?.goSumLines ?? [];
    const isPublished = (context.model.cliTarget?.publish ?? null) !== null;
    return [
      { path: '.github/workflows/ci.yml', content: renderCliCiWorkflow(isPublished) },
      { path: '.gitignore', content: this.renderGitignore(context.identity) },
      { path: 'go.mod', content: this.renderGoMod(context.identity) },
      { path: 'go.sum', content: this.renderGoSum(sdkLines) },
      ...this.listScripts(context),
    ];
  }

  /**
   * Writes `go.sum`.
   *
   * @param sdkLines - the Go SDK's own lines; none before its release.
   * @returns the file's text.
   */
  renderGoSum(sdkLines: readonly string[]): string {
    return `${listCliGoSumLines(sdkLines).join('\n')}\n`;
  }

  /**
   * Writes `go.mod`: its direct requirements, then the indirect ones, as `go mod tidy` lays them out.
   *
   * @param identity - the CLI's Go module and the SDK's.
   * @returns the file's text.
   */
  renderGoMod({ goVersion, modulePath, sdkModulePath, sdkVersion }: ICliModuleIdentity): string {
    const requirements = [
      { path: sdkModulePath, version: sdkVersion, isIndirect: false },
      ...allCliRequirements,
    ].sort((first, second) => compareOrdinal(first.path, second.path));
    const blocks = [false, true].map((isIndirect) =>
      requirements
        .filter((requirement) => requirement.isIndirect === isIndirect)
        .map(({ path, version }) => `\t${path} ${version}${isIndirect ? ' // indirect' : ''}`)
        .join('\n'),
    );
    const requires = blocks.map((block) => `require (\n${block}\n)\n`).join('\n');
    return `module ${modulePath}\n\ngo ${goVersion}\n\n${requires}`;
  }

  /**
   * What the repository's own scripts and commands leave in it: the program, the mock server's log and the
   * man pages. A regeneration merges it as any other file, so what a user adds or removes stays.
   */
  private renderGitignore(identity: ICliModuleIdentity): string {
    return `${listCliScriptOutputs(identity).join('\n')}\n`;
  }

  /** The scripts, each headed by `settings.file_header`. */
  private listScripts({ identity, model }: ICliWriteContext): IOutputFile[] {
    const { arrayFormat, nestedFormat } = model.querySettings;
    const validatorFlags = renderValidatorFlags(arrayFormat, nestedFormat);
    return [
      buildShellScript('scripts/bootstrap', toCliBootstrapLines(identity)),
      buildShellScript('scripts/build', toCliBuildLines(identity)),
      buildShellScript('scripts/format', cliFormatLines),
      buildShellScript('scripts/link', toCliLinkLines(identity)),
      buildShellScript('scripts/lint', cliLintLines),
      buildShellScript('scripts/mock', renderMockScriptLines(validatorFlags)),
      buildShellScript('scripts/run', toCliRunLines(identity)),
      buildShellScript('scripts/test', [
        ...renderMockTestPreludeLines(validatorFlags),
        ...cliTestRunLines,
      ]),
      buildShellScript('scripts/unlink', toCliUnlinkLines(identity)),
    ].map((file) => stampScriptFileHeader(file, model.client.fileHeader));
  }
}
