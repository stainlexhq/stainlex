import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { CheckDirectoryMissingException } from '../exceptions/check-directory-missing.exception.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import { trimTrailingSeparators } from '../constants/path-separator.constant.js';
import type { CheckFileInspectorService } from './check-file-inspector.service.js';
import type { CheckFileReaderService } from './check-file-reader.service.js';
import type { CheckFileSchemaService } from './check-file-schema.service.js';
import type { LoadedCheckBuilderService } from './loaded-check-builder.service.js';

const checkFileSuffix = '.monitor.yml';
const environmentsFileName = 'environments.yml';

/** The file-system codes that mean the check directory is not there to list: missing, or a file. */
const absentDirectoryCodes: readonly string[] = ['ENOENT', 'ENOTDIR'];

/** The settings when `config.yml` is absent or has an Error: no channels, heartbeat, history or quorum. */
const absentSettings: Readonly<IMonitorSettingsFile> = Object.freeze({});

/**
 * Reads the monitors directory: every `*.monitor.yml`, `environments.yml` and the optional `config.yml` (design §5
 * step 1, M17 design §3.3).
 *
 * @remarks
 * One broken file never silences the rest: its diagnostics are reported and it is left out of `checks`, and
 * loading goes on.
 */
export class CheckFileLoaderService {
  /**
   * @param checkFileReaderService - reads and parses each file.
   * @param checkFileSchemaService - validates against the JSON schemas.
   * @param checkFileInspectorService - checks cron, JSONPath and secrets, and names.
   * @param loadedCheckBuilderService - builds the loaded form.
   */
  constructor(
    private readonly checkFileReaderService: CheckFileReaderService,
    private readonly checkFileSchemaService: CheckFileSchemaService,
    private readonly checkFileInspectorService: CheckFileInspectorService,
    private readonly loadedCheckBuilderService: LoadedCheckBuilderService,
  ) {}

  /**
   * Loads and validates every check file under a directory.
   *
   * @param directory - the monitors directory. A missing one, or a file, throws `CheckDirectoryMissingException`
   *   (exit `2`); a directory that cannot be read for another reason throws the file system's error.
   * @returns the valid checks sorted by path, the environments (or `null`), the settings (`{}` without a valid
   *   `config.yml`), and every diagnostic raised. A check whose `alerts:` names a channel the settings lack raises
   *   `Monitor/AlertChannelUnknown` and is left out; when `config.yml` is present but has an Error, that Error stands
   *   and `alerts:` names are not checked, so no check is left out for it (fail open, ruling R10). A file
   *   with an Error is left out of `checks`; a second file with a name already taken raises
   *   `Monitor/CheckNameDuplicate` and is left out. Each `use` step is replaced by the steps it names; a check whose
   *   `use` names no loaded check, or runs in a cycle, raises `Monitor/UsedCheckUnknown` or `Monitor/UsedCheckCycle`
   *   and is left out.
   */
  load(directory: string): ICheckFileLoad {
    const root = trimTrailingSeparators(directory);
    const diagnostics: IDiagnostic[] = [];
    const checks: ILoadedCheck[] = [];
    const loadedSettings = this.loadSettings(`${root}/${settingsFileName}`, diagnostics);
    const settings = loadedSettings ?? absentSettings;
    const channelNames =
      loadedSettings === null ? null : new Set(Object.keys(loadedSettings.channels ?? {}));
    for (const path of this.listCheckPaths(root)) {
      const check = this.loadCheck(path, channelNames, diagnostics);
      if (check !== null && !this.isNameTaken(check, checks, diagnostics)) {
        checks.push(check);
      }
    }
    const expansion = this.loadedCheckBuilderService.expandUses(checks);
    diagnostics.push(
      ...expansion.failures.map((failure) => this.checkFileInspectorService.useFailure(failure)),
    );
    const environments = this.loadEnvironments(`${root}/${environmentsFileName}`, diagnostics);
    return {
      checks: expansion.checks,
      environments,
      environmentNames: this.loadedCheckBuilderService.buildEnvironmentNames(
        environments,
        settings,
      ),
      settings,
      isSettingsInvalid: loadedSettings === null,
      diagnostics,
    };
  }

  /**
   * The `*.monitor.yml` files under the directory, as `<directory>/<relative path>` with `/`, in the source's sorted
   * order.
   *
   * @throws CheckDirectoryMissingException when the directory is missing or is a file.
   */
  private listCheckPaths(root: string): string[] {
    let paths: readonly string[];
    try {
      paths = this.checkFileReaderService.list(root);
    } catch (error) {
      const isAbsent =
        error instanceof Error &&
        'code' in error &&
        absentDirectoryCodes.includes(String(error.code));
      throw isAbsent ? new CheckDirectoryMissingException(root) : error;
    }
    return paths.filter((path) => path.endsWith(checkFileSuffix));
  }

  private isNameTaken(
    check: ILoadedCheck,
    loaded: readonly ILoadedCheck[],
    diagnostics: IDiagnostic[],
  ): boolean {
    const first = loaded.find((other) => other.file.name === check.file.name);
    if (first !== undefined) {
      diagnostics.push(this.checkFileInspectorService.duplicateName(check, first));
    }
    return first !== undefined;
  }

  private loadCheck(
    path: string,
    channelNames: ReadonlySet<string> | null,
    diagnostics: IDiagnostic[],
  ): ILoadedCheck | null {
    const positions = this.checkFileReaderService.read(path, diagnostics);
    if (positions === null) {
      return null;
    }
    const validated = this.checkFileSchemaService.validateCheck(path, positions);
    diagnostics.push(...validated.diagnostics);
    if (validated.document === null) {
      return null;
    }
    const findings = this.checkFileInspectorService.inspect(
      path,
      positions,
      validated.document,
      channelNames,
    );
    diagnostics.push(...findings);
    if (findings.some((finding) => finding.severity === DiagnosticSeverity.error)) {
      return null;
    }
    return this.loadedCheckBuilderService.build(path, positions, validated.document);
  }

  /**
   * Reads `config.yml` when present (M17 design §3.3).
   *
   * @param path - the file's path.
   * @param diagnostics - receives its `Monitor/CheckFileInvalid` and `Monitor/LiteralSecret` Errors.
   * @returns the settings; {@link absentSettings} when the file is absent; `null` when it is present but has an
   *   Error (not YAML, a schema fault or a literal secret).
   */
  private loadSettings(path: string, diagnostics: IDiagnostic[]): IMonitorSettingsFile | null {
    if (!this.checkFileReaderService.exists(path)) {
      return absentSettings;
    }
    const positions = this.checkFileReaderService.read(path, diagnostics);
    if (positions === null) {
      return null;
    }
    const validated = this.checkFileSchemaService.validateSettings(path, positions);
    diagnostics.push(...validated.diagnostics);
    if (validated.document === null) {
      return null;
    }
    const findings = this.checkFileInspectorService.inspectSettings(
      path,
      positions,
      validated.document,
    );
    diagnostics.push(...findings);
    const hasError = findings.some((finding) => finding.severity === DiagnosticSeverity.error);
    return hasError ? null : validated.document;
  }

  private loadEnvironments(
    path: string,
    diagnostics: IDiagnostic[],
  ): IMonitorEnvironmentsFile | null {
    if (!this.checkFileReaderService.exists(path)) {
      return null;
    }
    const positions = this.checkFileReaderService.read(path, diagnostics);
    if (positions === null) {
      return null;
    }
    const validated = this.checkFileSchemaService.validateEnvironments(path, positions);
    diagnostics.push(...validated.diagnostics);
    if (validated.document !== null) {
      diagnostics.push(
        ...this.checkFileInspectorService.inspectEnvironments(path, positions, validated.document),
      );
    }
    return validated.document;
  }
}
