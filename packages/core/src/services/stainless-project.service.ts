import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  ConfigFileNotFoundException,
  type StainlessFileScanService,
  toPosixPath,
} from '@stainlex/config';
import {
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { type ImportPipelineService, ImportSource } from '@stainlex/migrate';

import type { INamedProject } from '../interfaces/i-named-project.js';

/**
 * Finds the Stainless project a run is about when its config is not in the start directory: the one
 * `--config` names, or one in a folder below (R69).
 */
export class StainlessProjectService {
  /**
   * @param stainlessFileScanService - tells a Stainless config by its name, and where its project is.
   * @param importPipelineService - lists the Stainless configs git tracks below a directory.
   */
  constructor(
    private readonly stainlessFileScanService: StainlessFileScanService,
    private readonly importPipelineService: ImportPipelineService,
  ) {}

  /**
   * Finds the project a `--config` naming a Stainless config asks to import: the config's folder,
   * which need not be the one the command runs in.
   *
   * @param directory - the start directory, absolute.
   * @param configOverride - the `--config` value, or `null`.
   * @param from - the `--from` value, or `null`.
   * @returns the project's directory and source; the start directory and `from` as given when
   *   `--config` names no Stainless config, or `--from` names another source.
   * @throws ConfigFileNotFoundException when `--config` names a Stainless config that is not there and
   *   was not moved.
   */
  resolveNamedProject(
    directory: string,
    configOverride: string | null,
    from: ImportSource | null,
  ): INamedProject {
    const isStainlessSource = from === null || from === ImportSource.stainless;
    const isStainlessConfig =
      configOverride !== null &&
      this.stainlessFileScanService.isStainlessConfigName(configOverride);
    if (!isStainlessSource || !isStainlessConfig) {
      return { projectDirectory: directory, from };
    }
    const configPath = resolve(directory, configOverride);
    const isPresent = existsSync(configPath);
    if (!isPresent && this.stainlessFileScanService.findMovedConfig(configPath) === null) {
      throw new ConfigFileNotFoundException(toPosixPath(configPath));
    }
    return {
      projectDirectory: this.stainlessFileScanService.findProjectDirectory(configPath),
      // One that is gone was moved already, so there may be nothing left to import.
      from: isPresent ? ImportSource.stainless : from,
    };
  }

  /**
   * Refuses to guess a new config for a project that has a Stainless one in a folder below. A guess
   * would name the organization, the options and the packages differently, so the next build would
   * write another SDK.
   *
   * @param directory - the start directory, absolute.
   * @throws PipelineStoppedException with a fatal `Migration/NotMigrated` naming each config below,
   *   and the command that moves it.
   */
  async assertNoStainlessConfigBelow(directory: string): Promise<void> {
    const configs = await this.importPipelineService.findStainlessConfigsBelow(directory);
    if (configs.length === 0) {
      return;
    }
    const commands = configs.map((config) => `\`stainlex init --config ${config}\``);
    const isOnlyOne = configs.length === 1;
    const diagnostic: IDiagnostic = {
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.fatal,
      message: `This project already has ${isOnlyOne ? 'a Stainless config' : 'Stainless configs'} in a folder below (${configs.join(', ')}), so init guesses no new one. Run ${commands.join(' and ')} to move ${isOnlyOne ? 'it' : 'them'}.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Run ${commands.join(' and ')}. For a new project of its own, run \`stainlex init\` in that project's folder.`,
      detail: configs.join('\n'),
    };
    throw new PipelineStoppedException(diagnostic);
  }
}
