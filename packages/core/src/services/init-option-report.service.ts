import { resolve } from 'node:path';

import { type IConfigModule, type IStainlessConfig, toPosixPath } from '@stainlex/config';
import {
  DiagnosticSeverity,
  type IDiagnostic,
  type IDiagnosticsModule,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

import type { IInitRequest } from '../interfaces/i-init-request.js';

/**
 * Says which options of `init` asked for something the config of a project already set up does not
 * hold. `init` never changes a config, and would else ignore them without a word.
 */
export class InitOptionReportService {
  /**
   * @param configModule - loads the existing config.
   * @param diagnosticsModule - creates the collectors.
   */
  constructor(
    private readonly configModule: IConfigModule,
    private readonly diagnosticsModule: IDiagnosticsModule,
  ) {}

  /**
   * Reports the options that were not applied.
   *
   * @param request - the options.
   * @param existingConfigPath - the config, relative to the start directory.
   * @returns one `Init/OptionNotApplied` Warning naming them, or nothing when the config already has
   *   what they ask for.
   */
  report(request: IInitRequest, existingConfigPath: string): readonly IDiagnostic[] {
    const config = this.readConfig(
      toPosixPath(resolve(request.startDirectory, existingConfigPath)),
    );
    const options = this.listUnappliedOptions(request, config);
    if (options.length === 0) {
      return [];
    }
    const goVersionText = options.includes('--target go')
      ? ' A new Go SDK also needs its version chosen: `targets.go.options.enable_v2: true` writes version 2, the current one, and without it you get version 1. It cannot be changed later without breaking the code that uses the SDK.'
      : '';
    const collector = this.diagnosticsModule.createCollector();
    collector.add({
      code: 'Init/OptionNotApplied',
      severity: DiagnosticSeverity.warning,
      message: `${options.join(', ')} not applied: ${existingConfigPath} is already the config, and init never changes one.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Make the change in ${existingConfigPath} by hand. A new target also needs an \`output_path\` in \`.stainlex/workspace.json\`.${goVersionText}`,
    });
    return collector.list();
  }

  /** Each option whose value the config does not hold, as the user typed it. */
  private listUnappliedOptions(
    request: IInitRequest,
    config: IStainlessConfig | null,
  ): readonly string[] {
    const enabledTargets = Object.keys(config?.targets ?? {});
    const options = (request.targets ?? [])
      .filter((target) => !enabledTargets.includes(target))
      .map((target) => `--target ${target}`);
    if (request.org !== null && request.org !== config?.organization.name) {
      options.push(`--org ${request.org}`);
    }
    if (request.apiName !== null) {
      options.push(`--api ${request.apiName}`);
    }
    return options;
  }

  /** The config of a project already set up, or `null` when it does not load, which `lint` reports. */
  private readConfig(path: string): IStainlessConfig | null {
    const { configLoaderService, configValidationService } = this.configModule;
    const collector = this.diagnosticsModule.createCollector();
    try {
      return configValidationService.validate(configLoaderService.load(path, collector), collector);
    } catch (error) {
      if (error instanceof PipelineStoppedException) {
        return null;
      }
      throw error;
    }
  }
}
