import { dirname, join, relative } from 'node:path';

import {
  type IJsonObject,
  isJsonObject,
  isJsonValue,
  resolveProductionRepo,
  resolveRepositorySlug,
  stainlexConfigFileName,
  toPosixPath,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  type YamlEditService,
  type YamlSourceService,
  YamlSyntaxException,
} from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import { cliTargetName, goTargetName, newTargetNames } from '../constants/new-target.constant.js';
import { importedOutputDirectory } from '../constants/speakeasy-files.constant.js';
import type { ICliObstacle } from '../interfaces/i-cli-obstacle.js';
import { reportImportFinding, reportPartialMapping } from './import-finding.js';

const setupReason =
  'stainlex 0.3 ignored cli, docs and openapi with a Warning, so an import must not leave one that stops the build (R92)';

/** The key that leaves the CLI out. */
const cliSkipPath: readonly string[] = ['targets', cliTargetName, 'skip'];

/**
 * Sets up the targets stainlex 0.3 ignored in an imported project (R92), so a project whose
 * SDKs were built before is built after the import: each gets the output path `init` gives a new
 * project, and a CLI that cannot be built gets `skip: true`.
 *
 * @remarks
 * - Whether a CLI can be built is read from the config alone, so the same config always derives the same
 *   text (P3): a half-finished import is recognised, and `adopt` can derive the file again.
 * - Every edit inserts text and keeps every other byte, line endings included.
 */
export class NewTargetSetupService {
  /**
   * @param yamlSourceService - reads the config.
   * @param yamlEditService - writes `skip: true` into it.
   */
  constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly yamlEditService: YamlEditService,
  ) {}

  /**
   * Tells whether {@link skipUnbuildableCli} would change a config.
   *
   * @param configText - the config, with or without a byte-order mark.
   * @returns whether it enables a CLI that cannot be built.
   */
  isCliUnbuildable(configText: string): boolean {
    return this.findCliObstacle(this.readConfig(configText)) !== null;
  }

  /**
   * Sets `skip: true` on an enabled `targets.cli` with no Go SDK, or no repository for its Go module.
   *
   * @param configText - the config, with or without a byte-order mark.
   * @param collector - receives a Warning saying why, and how to turn the target on.
   * @returns the text; the same text when the CLI can be built or is not enabled.
   */
  skipUnbuildableCli(configText: string, collector: DiagnosticCollector): string {
    const obstacle = this.findCliObstacle(this.readConfig(configText));
    if (obstacle === null) {
      return configText;
    }
    reportPartialMapping(
      collector,
      `targets.${cliTargetName} has \`skip: true\` now, because ${obstacle.reason}. The SDKs are built as before.`,
      `To build the CLI, ${obstacle.fix}, remove \`skip: true\` from targets.${cliTargetName} in ${stainlexConfigFileName}, and add targets.${cliTargetName}.output_path to .stainlex/workspace.json.`,
      setupReason,
    );
    // The line added ends in LF, so a file of CRLF lines is edited as LF and put back.
    const lineFeedText = configText.replaceAll('\r\n', '\n');
    const isCrlf = lineFeedText.replaceAll('\n', '\r\n') === configText;
    const skipped = this.yamlEditService.insertIn(
      isCrlf ? lineFeedText : configText,
      cliSkipPath,
      true,
    );
    return isCrlf ? skipped.replaceAll('\n', '\r\n') : skipped;
  }

  /**
   * Lists the enabled new targets a workspace file gives no output path.
   *
   * @param configText - the config, after {@link skipUnbuildableCli}.
   * @param workspace - the workspace file's keys.
   * @returns their names, in the order they are written; none when its `targets` is not a mapping, which
   *   discovery reports.
   */
  listTargetsWithoutPath(configText: string, workspace: IJsonObject): readonly string[] {
    const paths = workspace.targets ?? {};
    if (!isJsonObject(paths)) {
      return [];
    }
    const targets = this.readObject(this.readConfig(configText), 'targets');
    return newTargetNames.filter(
      (target) =>
        this.isEnabled(targets, target) && this.readObject(paths, target).output_path === undefined,
    );
  }

  /**
   * Adds the output path of each target {@link listTargetsWithoutPath} lists, `sdks/<target>` in the
   * project, as `init` writes it for a new one.
   *
   * @param configText - the config, after {@link skipUnbuildableCli}.
   * @param workspace - the workspace file's keys, its paths relative to its folder.
   * @param workspaceFilePath - where the file is written, absolute; its folder is in the project's root.
   * @param collector - receives a Note per path.
   * @returns the keys; the same object when no path is missing.
   */
  addOutputPaths(
    configText: string,
    workspace: IJsonObject,
    workspaceFilePath: string,
    collector: DiagnosticCollector,
  ): IJsonObject {
    const missing = this.listTargetsWithoutPath(configText, workspace);
    if (missing.length === 0) {
      return workspace;
    }
    const directory = dirname(workspaceFilePath);
    const paths = this.readObject(workspace, 'targets');
    const added = missing.map((target): [string, IJsonObject] => {
      const outputPath = toPosixPath(
        relative(directory, join(dirname(directory), importedOutputDirectory, target)),
      );
      this.reportOutputPath(target, outputPath, collector);
      return [target, { ...this.readObject(paths, target), output_path: outputPath }];
    });
    return { ...workspace, targets: { ...paths, ...Object.fromEntries(added) } };
  }

  /** The Note of an output path nothing in the project names. */
  private reportOutputPath(
    target: string,
    outputPath: string,
    collector: DiagnosticCollector,
  ): void {
    reportImportFinding(collector, {
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `targets.${target}.output_path is \`${outputPath}\` in .stainlex/workspace.json, a guess: nothing in the project says where the ${target} target is written.`,
      fix: `Check the path, or set \`skip: true\` on targets.${target} in ${stainlexConfigFileName} to leave the target out.`,
      reason: setupReason,
    });
  }

  /**
   * Finds what stops the CLI from being built, by the rules the SDK model derives its repository by (D209).
   *
   * @param config - the config.
   * @returns why, and what to do about it; `null` when nothing does or the CLI is not enabled.
   */
  private findCliObstacle(config: IJsonObject): ICliObstacle | null {
    const targets = this.readObject(config, 'targets');
    if (!this.isEnabled(targets, cliTargetName)) {
      return null;
    }
    if (!this.isEnabled(targets, goTargetName)) {
      return {
        reason: `the CLI is written over the Go SDK, and targets.${goTargetName} is not enabled`,
        fix: `enable targets.${goTargetName} with a package_name and a production_repo`,
      };
    }
    return this.hasCliModule(config, targets)
      ? null
      : {
          reason: 'nothing names the repository of its Go module',
          fix: `set targets.${cliTargetName}.production_repo (\`owner/repo\`)`,
        };
  }

  /** Whether a key gives the CLI's Go module: its path, its repository, or the Go SDK's. */
  private hasCliModule(config: IJsonObject, targets: IJsonObject): boolean {
    const cli = this.readObject(targets, cliTargetName);
    const { github_org: githubOrg } = this.readObject(config, 'organization');
    const { production_repo: repository = this.readObject(targets, goTargetName).production_repo } =
      cli;
    const slug = resolveRepositorySlug(
      resolveProductionRepo(
        typeof repository === 'string' ? repository : null,
        typeof githubOrg === 'string' ? githubOrg : undefined,
      ),
    );
    return slug !== null || this.readObject(cli, 'options').go_module_path_override !== undefined;
  }

  /** Whether the config lists a target without `skip: true`. */
  private isEnabled(targets: IJsonObject, target: string): boolean {
    return isJsonObject(targets[target]) && this.readObject(targets, target).skip !== true;
  }

  /** The config's keys; none for a text that is no mapping, which the config check reports. */
  private readConfig(configText: string): IJsonObject {
    try {
      const { data } = this.yamlSourceService.parse(
        stainlexConfigFileName,
        new TextEncoder().encode(configText),
      );
      return isJsonValue(data) && isJsonObject(data) ? data : {};
    } catch (error) {
      if (error instanceof YamlSyntaxException) {
        return {};
      }
      throw error;
    }
  }

  /** A nested mapping, empty when the key holds none. */
  private readObject(value: IJsonObject, key: string): IJsonObject {
    const child = value[key];
    return isJsonObject(child) ? child : {};
  }
}
