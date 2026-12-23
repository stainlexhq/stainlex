import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IParsedYaml } from '@stainlex/source-positions';

import type { ICheckUseFailure } from '../interfaces/i-check-use-failure.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import type { CheckFileSemanticService } from './check-file-semantic.service.js';
import type { LiteralSecretScannerService } from './literal-secret-scanner.service.js';

/** Runs every check on a schema-valid check file that the JSON schema cannot. */
export class CheckFileInspectorService {
  /**
   * @param checkFileSemanticService - cron and JSONPath.
   * @param literalSecretScannerService - literal secrets.
   * @param checkFileDiagnosticService - builds the duplicate-name diagnostic.
   */
  constructor(
    private readonly checkFileSemanticService: CheckFileSemanticService,
    private readonly literalSecretScannerService: LiteralSecretScannerService,
    private readonly checkFileDiagnosticService: CheckFileDiagnosticService,
  ) {}

  /**
   * Inspects one validated check file.
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param file - the validated document.
   * @param channelNames - the channels `monitors/config.yml` declares; empty without the file; `null` when the
   *   file has an Error, which skips the `alerts:` check.
   * @returns the Errors of cron, JSONPath and `alerts:` names, the literal-secret Warnings, and one
   *   `Monitor/CheckUnconverted` Note when the file has an `unconverted:` list (M17 design 2 §8.6).
   */
  inspect(
    path: string,
    positions: IParsedYaml,
    file: IMonitorCheckFile,
    channelNames: ReadonlySet<string> | null,
  ): IDiagnostic[] {
    return [
      ...this.checkFileSemanticService.inspect(path, positions, file, channelNames),
      ...this.literalSecretScannerService.scan(path, positions, file),
      ...this.describeUnconvertedSettings(path, positions, file),
    ];
  }

  /**
   * The one Note of a check whose `unconverted:` lists settings the importer could not convert (M17 design 2 §8.6).
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param file - the validated document.
   * @returns a `Monitor/CheckUnconverted` Note at `unconverted`, naming each entry's source pointer; empty without the
   *   list.
   */
  private describeUnconvertedSettings(
    path: string,
    positions: IParsedYaml,
    file: IMonitorCheckFile,
  ): IDiagnostic[] {
    const settings = file.unconverted ?? [];
    if (settings.length === 0) {
      return [];
    }
    const pointers = settings.map(({ sourcePath }) => sourcePath).join(', ');
    return [
      this.checkFileDiagnosticService.build(
        'Monitor/CheckUnconverted',
        DiagnosticSeverity.note,
        `The check "${file.name}" lists ${settings.length} imported setting(s) that did not convert (${pointers}). Apply each by hand, then delete its entry under unconverted.`,
        this.checkFileDiagnosticService.locate(path, positions, ['unconverted']),
      ),
    ];
  }

  /**
   * Inspects a validated `environments.yml`.
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param file - the validated document.
   * @returns the literal-secret Warnings.
   */
  inspectEnvironments(
    path: string,
    positions: IParsedYaml,
    file: IMonitorEnvironmentsFile,
  ): IDiagnostic[] {
    return this.literalSecretScannerService.scanEnvironments(path, positions, file);
  }

  /**
   * Inspects a validated `monitors/config.yml` (M17 appendix §B).
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param settings - the validated document.
   * @returns a `Monitor/LiteralSecret` Error for each secret-bearing value that is not exactly `{{env.NAME}}`.
   */
  inspectSettings(
    path: string,
    positions: IParsedYaml,
    settings: IMonitorSettingsFile,
  ): IDiagnostic[] {
    return this.checkFileSemanticService.inspectSettings(path, positions, settings);
  }

  /**
   * Builds the finding for a check whose name an earlier file already uses.
   *
   * @param check - the later check.
   * @param first - the earlier check that has the name.
   * @returns a `Monitor/CheckNameDuplicate` Error at the later file's `name`.
   */
  duplicateName(check: ILoadedCheck, first: ILoadedCheck): IDiagnostic {
    return this.checkFileDiagnosticService.build(
      'Monitor/CheckNameDuplicate',
      DiagnosticSeverity.error,
      `The check name "${check.file.name}" is already used by ${first.path}.`,
      this.checkFileDiagnosticService.locate(check.path, check.positions, ['name']),
    );
  }

  /**
   * Builds the finding for a check left out because a `use` step cannot be expanded (F48, 2026-12-12).
   *
   * @param failure - the check, the step and the chain of uses that failed.
   * @returns a `Monitor/CheckFileInvalid` Error at the step for a condition block that uses a check holding a block
   *   of its own (M17), else a `Monitor/UsedCheckCycle` Error for a cycle, else a `Monitor/UsedCheckUnknown` Error, at
   *   the step's `use`.
   */
  useFailure(failure: ICheckUseFailure): IDiagnostic {
    const { check, position, chain, isCycle } = failure;
    if (failure.isNestedCondition) {
      return this.checkFileDiagnosticService.build(
        'Monitor/CheckFileInvalid',
        DiagnosticSeverity.error,
        `Step ${position + 1} brings an if block inside another: "${chain.at(-1) ?? ''}" holds an if block and is used inside one (${chain.join(' -> ')}); an if cannot hold another if. Move the use out of the block, or remove the inner block.`,
        this.checkFileDiagnosticService.locate(check.path, check.positions, [
          'steps',
          String(position),
        ]),
      );
    }
    const step = `Step ${position + 1} uses the check "${chain[1] ?? ''}"`;
    const path = chain.join(' -> ');
    const message = isCycle
      ? `${step}, and the uses run in a cycle: ${path}. Remove one use from the cycle.`
      : `${step}, and "${chain.at(-1) ?? ''}" is not the name of a valid check file in this directory (${path}). Fix the name, or add the check.`;
    return this.checkFileDiagnosticService.build(
      isCycle ? 'Monitor/UsedCheckCycle' : 'Monitor/UsedCheckUnknown',
      DiagnosticSeverity.error,
      message,
      this.checkFileDiagnosticService.locate(check.path, check.positions, [
        'steps',
        String(position),
        'use',
      ]),
    );
  }
}
