import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type IJsonObject, toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  apisDirectoryName,
  definitionDirectoryName,
  fernConfigFileName,
  fernDirectoryName,
  fernDocsFileName,
  fernExportCommand,
  generatorsFileName,
  generatorsKeysNoEquivalent,
  generatorsKeysNotImported,
  sdkConfigFileName,
  sdkConfigKeysNotImported,
} from '../constants/fern-project.constant.js';
import type { IFernFileLocation } from '../interfaces/i-fern-file-location.js';
import type { IFernProject } from '../interfaces/i-fern-project.js';
import type { IFernProjectReadParts } from '../interfaces/i-fern-project-read-parts.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import {
  reportMissingValue,
  reportMultipleApis,
  reportNoEquivalent,
  reportNotImportedAt,
  reportUnsupportedSourceFormat,
} from './import-finding.js';

const fernProjectSource =
  'Fern project structure (https://buildwithfern.com/learn/sdks/current/overview/project-structure, retrieved 2026-12-24)';

/**
 * Reads a Fern project's config files into an `IFernProject` and reports what it does not carry
 * (M19 task 1517, from-fern �1).
 *
 * @remarks
 * - `fern/apis/<name>/` holds one API each: several need `--api` (`Import/MultipleApis`); one is
 *   picked on its own. `sdk-config.yml` is read when present, else `generators.yml`.
 * - `fern.config.json`'s CLI pin, `docs.yml`, the keys no stainlex key holds, and a Fern Definition
 *   are findings, never keys (P1). The files are never changed.
 */
export class FernProjectReaderService {
  /**
   * @param parts - the file readers, the mapper and the YAML parser.
   */
  public constructor(private readonly parts: IFernProjectReadParts) {}

  /**
   * Reads the project.
   *
   * @param match - what `detect` found.
   * @param context - the user's choices; `apiName` picks one API.
   * @param collector - receives the findings.
   * @returns the project, or `null` (with the finding) when it cannot be read.
   */
  public read(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): IFernProject | null {
    const fernDirectory = join(match.rootDirectory, fernDirectoryName);
    const configJsonPath = join(fernDirectory, fernConfigFileName);
    const configJson = this.parts.fernConfigFileReaderService.readConfigJson(
      readFileSync(configJsonPath, 'utf8'),
    );
    const api = this.pickApi(match, context, toPosixPath(configJsonPath), collector);
    if (api === undefined) {
      return null;
    }
    const configDirectory =
      api === null ? fernDirectory : join(fernDirectory, apisDirectoryName, api);
    this.reportRootFiles(fernDirectory, toPosixPath(configJsonPath), configJson.version, collector);
    const parts = this.readConfigFile(configDirectory, collector);
    if (parts === null) {
      return null;
    }
    if (
      parts.project.specs.length === 0 &&
      existsSync(join(configDirectory, definitionDirectoryName))
    ) {
      reportUnsupportedSourceFormat(
        collector,
        {
          message: `The API is a Fern Definition (\`${definitionDirectoryName}/\`), not OpenAPI`,
          fix: `Run \`${fernExportCommand}\`, then re-run with \`--spec\`.`,
          reason: fernProjectSource,
        },
        { file: parts.file, line: null },
      );
    }
    return { ...parts.project, organization: configJson.organization };
  }

  /** The API to import: its name, `null` for a project with none, or `undefined` (with the finding) when `--api` is needed. */
  private pickApi(
    match: IImportSourceMatch,
    context: IImportContext,
    file: string,
    collector: DiagnosticCollector,
  ): string | null | undefined {
    const names = match.apiNames;
    const named = context.apiName;
    if (named !== null && !names.includes(named)) {
      reportMultipleApis(
        collector,
        {
          message: `The project has no API named \`${named}\` (it has ${names.length === 0 ? 'none' : names.join(', ')})`,
          fix: importStandardFixes.multipleApis,
          reason: fernProjectSource,
        },
        { file, line: null },
      );
      return undefined;
    }
    if (named === null && names.length > 1) {
      reportMultipleApis(
        collector,
        {
          message: `The project holds ${String(names.length)} APIs (${names.join(', ')})`,
          fix: importStandardFixes.multipleApis,
          reason: fernProjectSource,
        },
        { file, line: null },
      );
      return undefined;
    }
    return named ?? names[0] ?? null;
  }

  /** Notes the CLI version pin and `docs.yml`. */
  private reportRootFiles(
    fernDirectory: string,
    configJsonPath: string,
    version: string | null,
    collector: DiagnosticCollector,
  ): void {
    if (version !== null) {
      reportNotImportedAt(
        collector,
        {
          message: `The pinned Fern CLI version ${version} pins Fern, not stainlex; stainlex pins its own generator version in the workspace file`,
          fix: importStandardFixes.notImported,
          reason: fernProjectSource,
        },
        { file: configJsonPath, line: null },
      );
    }
    const docsPath = join(fernDirectory, fernDocsFileName);
    if (existsSync(docsPath)) {
      reportNotImportedAt(
        collector,
        {
          message:
            'docs.yml and the pages it lists are a Fern docs site, which belongs to the docs track (F45)',
          fix: importStandardFixes.notImported,
          reason: fernProjectSource,
        },
        { file: toPosixPath(docsPath), line: null },
      );
    }
  }

  /** The config file of a directory, mapped; `null` (with the finding) when the directory has none. */
  private readConfigFile(
    configDirectory: string,
    collector: DiagnosticCollector,
  ): { project: Omit<IFernProject, 'organization'>; file: string } | null {
    const sdkConfigPath = join(configDirectory, sdkConfigFileName);
    const generatorsPath = join(configDirectory, generatorsFileName);
    const isSdkConfig = existsSync(sdkConfigPath);
    const path = isSdkConfig ? sdkConfigPath : generatorsPath;
    const file = toPosixPath(path);
    if (!existsSync(path)) {
      reportMissingValue(
        collector,
        {
          message: `The directory has neither ${sdkConfigFileName} nor ${generatorsFileName}`,
          fix: `Add a ${generatorsFileName} naming the spec and the generators.`,
          reason: fernProjectSource,
        },
        { file: toPosixPath(configDirectory), line: null },
      );
      return null;
    }
    const location: IFernFileLocation = { directory: toPosixPath(configDirectory), file };
    const parsed = this.parts.yamlSourceService.parse(
      file,
      new TextEncoder().encode(readFileSync(path, 'utf8')),
    );
    const reader = this.parts.fernConfigFileReaderService;
    const mapper = this.parts.fernProjectMapperService;
    const mapped = isSdkConfig
      ? mapper.mapSdkConfigFile(reader.readSdkConfigFile(parsed), location, collector)
      : mapper.mapGeneratorsFile(reader.readGeneratorsFile(parsed), location, collector);
    this.reportUnreadKeys(reader.rootOf(parsed), isSdkConfig, file, collector);
    return {
      file,
      project: { configDirectory: location.directory, configFile: file, ...mapped },
    };
  }

  /** Reports the top-level keys of the config file that no stainlex key holds. */
  private reportUnreadKeys(
    root: IJsonObject,
    isSdkConfig: boolean,
    file: string,
    collector: DiagnosticCollector,
  ): void {
    const present = (key: string): boolean => Object.hasOwn(root, key);
    const notImported = isSdkConfig ? sdkConfigKeysNotImported : generatorsKeysNotImported;
    for (const [key, why] of notImported.filter(([key]) => present(key))) {
      reportNotImportedAt(
        collector,
        {
          message: `\`${key}\` is not imported: ${why}`,
          fix: importStandardFixes.notImported,
          reason: fernProjectSource,
        },
        { file, line: null },
      );
    }
    for (const [key, why] of (isSdkConfig ? [] : generatorsKeysNoEquivalent).filter(([key]) =>
      present(key),
    )) {
      reportNoEquivalent(
        collector,
        {
          message: `\`${key}\`: ${why}`,
          fix: importStandardFixes.noEquivalent,
          reason: fernProjectSource,
        },
        { file, line: null },
      );
    }
  }
}
