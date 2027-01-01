import { isJsonObject, isJsonValue } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import { type YamlSourceService, YamlSyntaxException } from '@stainlex/source-positions';

import {
  blockEndMarker,
  blockStartPattern,
  inlineMarkerPattern,
  projectTablePattern,
  tomlVersionLinePattern,
  versionPattern,
  versionScope,
} from '../constants/release-files.constant.js';
import { ReleaseFileInvalidException } from '../exceptions/release-file-invalid.exception.js';
import type { IMarkedLinesRewrite } from '../interfaces/i-marked-lines-rewrite.js';
import type {
  IJsonExtraFile,
  ITomlExtraFile,
  ReleaseExtraFile,
} from '../interfaces/i-release-extra-file.js';
import type { ReleaseJsonService } from './release-json.service.js';

/**
 * Rewrites the version in a file listed under the config's `extra-files`, in the two forms observed
 * (release workflow observed, §2), the way release-please's updaters do (ON-43).
 *
 * @remarks
 * Pinned at `ea20bc26`; citations are `src/<file>:<line>@ea20bc26`.
 * - **A path (every observed SDK).** release-please sends it to `Generic`
 *   (`strategies/base.ts:514-520`), for a `.yml` path after `GenericYaml` (`:486-494`,
 *   `updaters/composite.ts:36-41`). `Generic` splits the content on `\r?\n` and joins it with `\n`
 *   (`updaters/generic.ts:155`, `:192`), so a CRLF file comes out LF (P3 as well). A line with an
 *   inline `x-release-please-version` marker, or any line from `x-release-please-start-version`
 *   through `x-release-please-end` (the end line included), has its first version number replaced
 *   (`:155-190`). The marker scopes `major`, `minor`, `patch`, `date` and `version-date` are not
 *   observed and are left unchanged. A file with no `version` marker is returned unchanged with no
 *   error (`:99-193`); stainlex does the same and raises `Release/ExtraFileNotUpdated` (Warning).
 *   `GenericYaml` is not implemented: on a `.yml` file with no root `version` string it changes
 *   nothing (`updaters/generic-yaml.ts:63-79`), which is `anthropic-sdk-go`'s workflow; a `.yml` file
 *   with a root `version` key would be reformatted by it, so that one is refused.
 * - **`{type: json, path, jsonpath: $.version}` (`isaacus-typescript`).** `GenericJson`
 *   (`strategies/base.ts:434-439`) parses the file, replaces the first version number inside the root
 *   `version` string, and writes it back with the text before the first `{` and after the last `}`
 *   kept and the body re-indented by `JSON.stringify` (`updaters/generic-json.ts:37-58`,
 *   `util/json-stringify.ts:17-26`): so an inline array is expanded and the key order is kept. A
 *   value that is not a string with a version number is skipped with a log line
 *   (`generic-json.ts:44-51`); stainlex raises `Release/ExtraFileNotUpdated` (Warning) and still
 *   writes the file as release-please does. The indent comes from `detect-indent`, whose source is
 *   not pinned (UNCONFIRMED for a file that is not uniformly indented).
 *
 * - **`{type: toml, path, jsonpath: $.project.version}` (task 597-P, a Python SDK's `pyproject.toml`).**
 *   release-please accepts the `toml` type (`strategies/base.ts:448-454@ea20bc26`) but its TOML updater is
 *   not pinned, so this is stainlex's own, UNCONFIRMED against it, and minimal: the first version number
 *   in the first `version = "..."` line of the `[project]` table is replaced, and every other byte,
 *   line ends included, is kept. A file with no such line (no table, no key, a `dynamic` version, a
 *   value with no version number) is returned unchanged with `Release/ExtraFileNotUpdated` (Warning).
 *
 * Any other form is refused when the config is read (`ReleaseConfigService`), so none reaches here.
 */
export class ExtraFilesUpdaterService {
  /**
   * @param json - reads and writes the JSON layout.
   * @param sources - parses a `.yml` file, to see whether it has a root `version` string.
   */
  constructor(
    private readonly json: ReleaseJsonService,
    private readonly sources: YamlSourceService,
  ) {}

  /**
   * Rewrites the version in one extra file.
   *
   * @param extraFile - the config's entry for the file.
   * @param content - the file's current content.
   * @param version - the new version, without a `v`.
   * @param collector - receives `Release/ExtraFileNotUpdated` (Warning) when the file has nothing
   *   to update.
   * @returns the file's new content.
   * @throws ReleaseFileInvalidException when a JSON entry is not a JSON object, or a `.yml` path has
   *   a root `version` key.
   */
  update(
    extraFile: ReleaseExtraFile,
    content: string,
    version: string,
    collector: DiagnosticCollector,
  ): string {
    if (typeof extraFile === 'string') {
      return this.updateMarkedLines(extraFile, content, version, collector);
    }
    if (extraFile.type === 'toml') {
      return this.updateTomlVersion(extraFile, content, version, collector);
    }
    return this.updateJsonVersion(extraFile, content, version, collector);
  }

  private updateTomlVersion(
    extraFile: ITomlExtraFile,
    content: string,
    version: string,
    collector: DiagnosticCollector,
  ): string {
    const updated = this.replaceTomlTableVersion(content, projectTablePattern, version);
    if (updated === null) {
      this.warnNotUpdated(
        collector,
        extraFile.path,
        `has no version number at '${extraFile.jsonpath}'`,
      );
      return content;
    }
    return updated;
  }

  /**
   * Replaces the version number in the first `version = "..."` line of a TOML table, keeping every
   * other byte, line ends included.
   *
   * @param content - the TOML file's content.
   * @param tablePattern - matches the line that opens the table.
   * @param version - the new version, without a `v`.
   * @returns the new content; `null` when the table, its `version` line or a version number in it
   *   is missing (a `dynamic` version has no such line).
   */
  replaceTomlTableVersion(content: string, tablePattern: RegExp, version: string): string | null {
    const lines = content.split('\n');
    const tableStart = lines.findIndex((line) => tablePattern.test(line));
    const tableEnd = lines.findIndex(
      (line, index) => index > tableStart && line.trimStart().startsWith('['),
    );
    const versionLine = lines.findIndex(
      (line, index) =>
        tableStart !== -1 &&
        index > tableStart &&
        (tableEnd === -1 || index < tableEnd) &&
        tomlVersionLinePattern.test(line),
    );
    const value = tomlVersionLinePattern.exec(lines[versionLine] ?? '')?.groups?.value ?? '';
    if (versionLine === -1 || !versionPattern.test(value)) {
      return null;
    }
    lines[versionLine] = (lines[versionLine] ?? '').replace(
      tomlVersionLinePattern,
      (_match, before: string, current: string) =>
        `${before}${current.replace(versionPattern, version)}"`,
    );
    return lines.join('\n');
  }

  /**
   * Replaces the version on the lines release-please's `version` marker names, as for a path entry.
   *
   * @param content - the file's content.
   * @param version - the new version, without a `v`.
   * @returns the new content; `content` itself, line ends included, when it has no such marker.
   */
  replaceMarkedVersion(content: string, version: string): string {
    const { text, isRewritten } = this.rewriteMarkedLines(content, version);
    return isRewritten ? text : content;
  }

  private updateMarkedLines(
    file: string,
    content: string,
    version: string,
    collector: DiagnosticCollector,
  ): string {
    this.refuseYamlRootVersion(file, content);
    const { text, isRewritten } = this.rewriteMarkedLines(content, version);
    if (!isRewritten) {
      this.warnNotUpdated(
        collector,
        file,
        `has no '${versionScope}' marker line or '${versionScope}' block`,
      );
    }
    return text;
  }

  /**
   * Refuses a `.yml` file whose root mapping has a string `version`: `GenericYaml` would rewrite it
   * and reformat the file (`updaters/generic-yaml.ts:57-88@ea20bc26`), which stainlex does not
   * implement. A file that does not parse as one YAML document is left to `Generic`, as upstream
   * does (`generic-yaml.ts:48-53`); a numeric or absent `version` is skipped upstream too (`:63-66`).
   */
  private refuseYamlRootVersion(file: string, content: string): void {
    if (!file.endsWith('.yml')) {
      return;
    }
    let data: unknown;
    try {
      data = this.sources.parse(file, new TextEncoder().encode(content)).data;
    } catch (error) {
      if (error instanceof YamlSyntaxException) {
        return;
      }
      throw error;
    }
    if (isJsonValue(data) && isJsonObject(data) && typeof data.version === 'string') {
      throw new ReleaseFileInvalidException(
        file,
        "its root 'version' key would be rewritten, and the file reformatted, by release-please's YAML updater, which stainlex does not implement",
      );
    }
  }

  private rewriteMarkedLines(content: string, version: string): IMarkedLinesRewrite {
    let blockScope: string | undefined;
    let isRewritten = false;
    const lines: string[] = [];
    for (const line of content.split(/\r?\n/)) {
      const inlineScope = inlineMarkerPattern.exec(line)?.groups?.scope;
      const isVersionLine = (inlineScope ?? blockScope) === versionScope;
      isRewritten ||= isVersionLine;
      lines.push(isVersionLine ? line.replace(versionPattern, version) : line);
      if (inlineScope === undefined) {
        blockScope = this.nextBlockScope(line, blockScope);
      }
    }
    return { text: lines.join('\n'), isRewritten };
  }

  /** The block scope after `line`: the open block's, unless this line ends it or opens one. */
  private nextBlockScope(line: string, blockScope: string | undefined): string | undefined {
    if (blockScope !== undefined) {
      return line.includes(blockEndMarker) ? undefined : blockScope;
    }
    return blockStartPattern.exec(line)?.groups?.scope;
  }

  private updateJsonVersion(
    extraFile: IJsonExtraFile,
    content: string,
    version: string,
    collector: DiagnosticCollector,
  ): string {
    const root = this.json.parseObject(content, extraFile.path);
    const current = root.version;
    let next = root;
    if (typeof current === 'string' && versionPattern.test(current)) {
      next = { ...root, version: current.replace(versionPattern, version) };
    } else {
      this.warnNotUpdated(
        collector,
        extraFile.path,
        `has no version number at '${extraFile.jsonpath}'`,
      );
    }
    return this.json.rewriteBody(content, next);
  }

  private warnNotUpdated(collector: DiagnosticCollector, file: string, why: string): void {
    collector.add({
      code: 'Release/ExtraFileNotUpdated',
      severity: DiagnosticSeverity.warning,
      message: `'${file}' is listed in extra-files but ${why}, so its version is left unchanged, as release-please does.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Make '${file}' carry the version release-please looks for, or remove it from extra-files.`,
    });
  }
}
