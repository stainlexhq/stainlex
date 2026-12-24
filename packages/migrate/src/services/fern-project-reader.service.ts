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
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';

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
      this.parts.importFindingService.unsupportedSourceFormat(
        this.at(
          parts.file,
          `The API is a Fern Definition (\`${definitionDirectoryName}/\`), not OpenAPI`,
          fernProjectSource,
          `Run \`${fernExportCommand}\`, then re-run with \`--spec\`.`,
        ),
        collector,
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
      this.parts.importFindingService.multipleApis(
        this.at(
          file,
          `The project has no API named \`${named}\` (it has ${names.length === 0 ? 'none' : names.join(', ')})`,
          fernProjectSource,
          null,
        ),
        collector,
      );
      return undefined;
    }
    if (named === null && names.length > 1) {
      this.parts.importFindingService.multipleApis(
        this.at(
          file,
          `The project holds ${String(names.length)} APIs (${names.join(', ')})`,
          fernProjectSource,
          null,
        ),
        collector,
      );
      return undefined;
    }
    return named ?? names[0] ?? null;
  }

  private reportRootFiles(
    fernDirectory: string,
    configJsonPath: string,
    version: string | null,
    collector: DiagnosticCollector,
  ): void {
    if (version !== null) {
      this.parts.importFindingService.notImported(
        this.at(
          configJsonPath,
          `The pinned Fern CLI version ${version} pins Fern, not stainlex; stainlex pins its own generator version in the workspace file`,
          fernProjectSource,
          null,
        ),
        collector,
      );
    }
    const docsPath = join(fernDirectory, fernDocsFileName);
    if (existsSync(docsPath)) {
      this.parts.importFindingService.notImported(
        this.at(
          toPosixPath(docsPath),
          'docs.yml and the pages it lists are a Fern docs site, which belongs to the docs track (F45)',
          fernProjectSource,
          null,
        ),
        collector,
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
      this.parts.importFindingService.missingValue(
        this.at(
          toPosixPath(configDirectory),
          `The directory has neither ${sdkConfigFileName} nor ${generatorsFileName}`,
          fernProjectSource,
          `Add a ${generatorsFileName} naming the spec and the generators.`,
        ),
        collector,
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

  private reportUnreadKeys(
    root: IJsonObject,
    isSdkConfig: boolean,
    file: string,
    collector: DiagnosticCollector,
  ): void {
    const present = (key: string): boolean => Object.hasOwn(root, key);
    const notImported = isSdkConfig ? sdkConfigKeysNotImported : generatorsKeysNotImported;
    for (const [key, why] of notImported.filter(([key]) => present(key))) {
      this.parts.importFindingService.notImported(
        this.at(file, `\`${key}\` is not imported: ${why}`, fernProjectSource, null),
        collector,
      );
    }
    for (const [key, why] of (isSdkConfig ? [] : generatorsKeysNoEquivalent).filter(([key]) =>
      present(key),
    )) {
      this.parts.importFindingService.noEquivalent(
        this.at(file, `\`${key}\`: ${why}`, fernProjectSource, null),
        collector,
      );
    }
  }

  private at(
    file: string,
    message: string,
    source: string,
    fix: string | null,
  ): IImportFindingRequest {
    return { message, file, line: null, specPointer: null, source, fix };
  }
}
