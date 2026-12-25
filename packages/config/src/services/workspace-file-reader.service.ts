import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import type { DiagnosticCollector, IConfigLocation } from '@stainlex/diagnostics';
import {
  type IParsedYaml,
  type YamlSourceService,
  YamlSyntaxException,
} from '@stainlex/source-positions';
import type { Ajv, ErrorObject, ValidateFunction } from 'ajv';

import { schemaErrorMessages } from '../constants/schema-error-messages.constant.js';
import {
  stainlessDirectoryName,
  stainlessWorkspaceFileName,
  stainlexDirectoryName,
  stainlexWorkspaceFileName,
  workspaceFileNames,
} from '../constants/workspace-file-names.constant.js';
import type { IFoundWorkspaceFile } from '../interfaces/i-found-workspace-file.js';
import type { ILoadedWorkspaceFile } from '../interfaces/i-loaded-workspace-file.js';
import type { IWorkspaceFile } from '../interfaces/i-workspace-file.js';
import { workspaceFileSchema } from '../schemas/workspace-file.schema.js';
import { toPosixPath } from '../constants/posix-path.constant.js';
import type { ConfigDiagnosticService } from './config-diagnostic.service.js';
import type { KeyPathService } from './key-path.service.js';

/** The `(line L column C)` the JSON parser appends to a syntax error's message. */
const jsonErrorPosition = /\(line (\d+) column (\d+)\)/;

/** A directory holding this marks a repository root, which upward discovery never leaves (Review Focus 5). */
const repositoryMarker = '.git';

/**
 * Finds the workspace file, reads it, checks its shape and reports what it holds that stainlex
 * treats specially.
 *
 * @remarks
 * A file that cannot be read, parsed or shaped is a `UserGeneratedFatalError` at the offending
 * node, and the run stops (R13). The file is read as strict JSON, because the YAML parser that
 * gives key positions also accepts what JSON forbids. Every path in a finding is relative to the
 * project root, which is the file's directory, or its parent for `.stainlex/` and `.stainless/`.
 */
export class WorkspaceFileReaderService {
  private readonly validateWorkspaceFile: ValidateFunction<IWorkspaceFile>;

  /**
   * @param yamlSourceService - parses the workspace file (JSON is YAML), BOM and all.
   * @param ajv - the shared Ajv instance.
   * @param configDiagnosticService - records the findings.
   * @param keyPathService - writes the key path of a located key.
   */
  constructor(
    private readonly yamlSourceService: YamlSourceService,
    ajv: Ajv,
    private readonly configDiagnosticService: ConfigDiagnosticService,
    private readonly keyPathService: KeyPathService,
  ) {
    this.validateWorkspaceFile = ajv.compile(workspaceFileSchema);
  }

  /**
   * Reads the nearest workspace file.
   *
   * @param startDirectory - an absolute directory; the search walks up from here and stops after the
   *   first directory holding `.git`, so a parent project's workspace is never picked up.
   * @param collector - the run's collector.
   * @param isHistoricalRevision - whether the tree is a past revision, which may hold only the
   *   Stainless workspace file names (M19 design §2.2).
   * @returns the file's keys, or a result of `null`s when there is no workspace file.
   * @throws PipelineStoppedException carrying `UserGeneratedFatalError` when the file cannot be
   *   read, is not well-formed YAML or JSON, or has the wrong shape.
   * @remarks
   * Only `.stainlex/workspace.json` is read. With a `.stainless/workspace.json` beside it,
   * `Config/WorkspaceFileShadowed` names both. A `.stainless/workspace.json` alone is never read,
   * so the search passes it and goes on up.
   */
  read(
    startDirectory: string,
    collector: DiagnosticCollector,
    isHistoricalRevision = false,
  ): ILoadedWorkspaceFile {
    const found = this.find(startDirectory, isHistoricalRevision);
    if (found === null) {
      return {
        path: null,
        rootDirectory: null,
        file: null,
        generatorVersion: null,
        generatorVersionLocation: null,
      };
    }
    const root = this.resolveProjectRoot(found.path);
    const shownPath = toPosixPath(relative(root, found.path));
    if (found.shadowedPath !== null) {
      this.configDiagnosticService.reportWorkspaceFileShadowed(
        collector,
        shownPath,
        toPosixPath(relative(root, found.shadowedPath)),
      );
    }
    const parsed = this.parse(
      shownPath,
      this.readBytes(found.path, shownPath, collector),
      collector,
    );
    const file = this.validate(parsed, shownPath, collector);
    const generatorVersion = this.reportSpecialKeys(file, parsed, shownPath, collector);
    return {
      path: toPosixPath(found.path),
      rootDirectory: toPosixPath(root),
      file,
      generatorVersion,
      generatorVersionLocation:
        generatorVersion === null ? null : this.locateKey(parsed, shownPath, 'generator_version'),
    };
  }

  /**
   * The directories the search for a workspace file looks in, nearest first: the start directory
   * and each parent, up to and including the first that holds `.git` or is a filesystem root.
   *
   * @param startDirectory - an absolute directory.
   * @returns the directories, as operating-system paths.
   */
  listSearchedDirectories(startDirectory: string): string[] {
    const directories = [startDirectory];
    let directory = startDirectory;
    let parent = dirname(directory);
    while (!existsSync(join(directory, repositoryMarker)) && parent !== directory) {
      directories.push(parent);
      directory = parent;
      parent = dirname(directory);
    }
    return directories;
  }

  /**
   * The nearest workspace file: `.stainlex/workspace.json`, and for a past revision the Stainless
   * names too, in the documented precedence. In a working tree a `.stainless/workspace.json` is
   * never read (M19 design §2.2): beside the stainlex file it is reported as shadowed, and alone it
   * is the scan's `Migration/NotMigrated`.
   */
  private find(startDirectory: string, isHistoricalRevision: boolean): IFoundWorkspaceFile | null {
    const names = isHistoricalRevision ? workspaceFileNames : [stainlexWorkspaceFileName];
    for (const directory of this.listSearchedDirectories(startDirectory)) {
      const [winner] = names
        .map((name) => join(directory, name))
        .filter((candidate) => existsSync(candidate));
      if (winner !== undefined) {
        const shadowedPath = join(directory, stainlessWorkspaceFileName);
        const isShadowing =
          winner === join(directory, stainlexWorkspaceFileName) && existsSync(shadowedPath);
        return { path: winner, shadowedPath: isShadowing ? shadowedPath : null };
      }
    }
    return null;
  }

  /** `.stainlex/` and `.stainless/` describe their parent directory; the legacy file, its own. */
  private resolveProjectRoot(workspaceFilePath: string): string {
    const workspaceDirectory = dirname(workspaceFilePath);
    return [stainlexDirectoryName, stainlessDirectoryName].includes(basename(workspaceDirectory))
      ? dirname(workspaceDirectory)
      : workspaceDirectory;
  }

  /**
   * Reads the file's bytes, turning a file-system refusal (a directory, no permission) into a
   * fatal finding, because the path is the user's input.
   */
  private readBytes(osPath: string, path: string, collector: DiagnosticCollector): Uint8Array {
    try {
      return readFileSync(osPath);
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error)) {
        throw error;
      }
      return this.configDiagnosticService.raiseFatal(
        collector,
        null,
        `The workspace file ${path} cannot be read (${String(error.code)}).`,
      );
    }
  }

  /**
   * Parses the file as strict JSON first, because the YAML parser that gives key positions also
   * accepts what JSON forbids (a trailing comma, a comment) and Stainless would refuse the file.
   */
  private parse(path: string, rawBytes: Uint8Array, collector: DiagnosticCollector): IParsedYaml {
    this.assertStrictJson(path, new TextDecoder().decode(rawBytes), collector);
    try {
      return this.yamlSourceService.parse(path, rawBytes);
    } catch (error) {
      if (error instanceof YamlSyntaxException) {
        return this.configDiagnosticService.raiseFatal(
          collector,
          { ...error.position, keyPath: '' },
          `The workspace file is not well-formed YAML or JSON: ${error.reason}.`,
        );
      }
      throw error;
    }
  }

  /**
   * @throws PipelineStoppedException carrying `UserGeneratedFatalError` when the text is not strict
   *   JSON, at the line and column the JSON parser names, or at the start of the file when it names
   *   none (V8 gives a position for some errors, a trailing comma among them, and a snippet for
   *   the rest).
   */
  private assertStrictJson(path: string, text: string, collector: DiagnosticCollector): void {
    try {
      JSON.parse(text);
    } catch (error) {
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
      const [, line = '1', column = '1'] = jsonErrorPosition.exec(error.message) ?? [];
      this.configDiagnosticService.raiseFatal(
        collector,
        { file: path, line: Number(line), column: Number(column), keyPath: '' },
        `The workspace file is not well-formed JSON: ${error.message}.`,
      );
    }
  }

  /**
   * Checks the parsed data against the schema. A violation stops the run, located at the first
   * violating node and describing every violation.
   */
  private validate(
    parsed: IParsedYaml,
    path: string,
    collector: DiagnosticCollector,
  ): IWorkspaceFile {
    const { data } = parsed;
    if (this.validateWorkspaceFile(data)) {
      return data;
    }
    const errors = this.validateWorkspaceFile.errors ?? [];
    const [firstError] = errors;
    const reasons = errors.map((error) => this.describe(error)).join('; ');
    return this.configDiagnosticService.raiseFatal(
      collector,
      firstError === undefined ? null : this.locate(parsed, path, firstError),
      `The workspace file is not valid: ${reasons === '' ? 'unknown shape' : reasons}.`,
    );
  }

  private describe(error: ErrorObject): string {
    return `${error.instancePath === '' ? '/' : error.instancePath} ${schemaErrorMessages[error.keyword] ?? error.message ?? 'is not valid'}`;
  }

  /** The node a schema violation is about, or `null` when the document has no such node. */
  private locate(parsed: IParsedYaml, path: string, error: ErrorObject): IConfigLocation | null {
    const segments = error.instancePath
      .split('/')
      .slice(1)
      .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
    const position = parsed.positionOf(segments);
    return position === null
      ? null
      : {
          file: path,
          line: position.line,
          column: position.column,
          keyPath: this.keyPathService.format(
            segments.map((segment) => this.keyPathService.toToken(segment, false)),
          ),
        };
  }

  /**
   * Reports `project` and a misplaced `generator_version`.
   *
   * @returns the `generator_version` when the file is the one that may hold it, otherwise `null`.
   */
  private reportSpecialKeys(
    file: IWorkspaceFile,
    parsed: IParsedYaml,
    path: string,
    collector: DiagnosticCollector,
  ): string | null {
    if (file.project !== undefined) {
      this.configDiagnosticService.reportHostedServiceKey(
        collector,
        this.locateKey(parsed, path, 'project'),
      );
    }
    if (file.generator_version === undefined) {
      return null;
    }
    if (path === toPosixPath(stainlexWorkspaceFileName)) {
      return file.generator_version;
    }
    this.configDiagnosticService.reportMisplacedGeneratorVersion(
      collector,
      this.locateKey(parsed, path, 'generator_version'),
    );
    return null;
  }

  /** A top-level key that validation proved is present, so its position is known. */
  private locateKey(parsed: IParsedYaml, path: string, key: string): IConfigLocation {
    const position = parsed.positionOf([key]);
    return { file: path, line: position?.line ?? 1, column: position?.column ?? 1, keyPath: key };
  }
}
