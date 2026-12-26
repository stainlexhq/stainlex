import { posix } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IIgnoreFileRequest } from '../interfaces/i-ignore-file-request.js';

/** The characters that make an ignore-file line a glob rather than a path. */
const globCharacters = /[*?[]/;
/** The prefixes a line starts with when it is a comment, a negation, or an escaped first character. */
const commentPrefix = '#';
const negationPrefix = '!';
const escapePrefix = '\\';

/**
 * Carries a `.fernignore` or `.genignore` into `targets.<t>.keep_files` (M19 design §4.2), for the
 * Fern and Speakeasy importers.
 *
 * @remarks
 * - Each line is one path the generator must leave alone. Blank lines and `#` comments are skipped;
 *   a leading `\` escapes a first `#` or `!`; the leading `/` that anchors a line to the root and a
 *   trailing `/` are dropped, since a `keep_files` path is relative to the repository root (F37).
 * - `keep_files` takes paths, not globs, so a glob line is expanded against the files git tracks.
 *   It keeps the shortest matching path (a directory, when one matches) and is a Warning
 *   `Import/PartialMapping` either way: a file added later that matches is not kept, and a glob that
 *   matches nothing keeps nothing. A glob without `/` matches at any depth, as in gitignore.
 * - `keep_files` has no exclusion, so a `!` negation line is not carried: Warning
 *   `Import/PartialMapping` (P1), never a dead key.
 * - UNCONFIRMED: Fern's and Speakeasy's docs show root-relative path lines; whether a plain name with
 *   no `/` also matches at any depth, as gitignore reads it, is not shown, so it is kept as a root
 *   path.
 */
export class IgnoreFileService {
  /**
   * Reads the file into `keep_files` paths.
   *
   * @param request - the file's text, where it is, and the tracked files globs expand against.
   * @param collector - receives one `Import/PartialMapping` per glob or negation line.
   * @returns the paths, once each, in line order; a glob's paths in code-point order.
   */
  public toKeepFiles(
    request: IIgnoreFileRequest,
    collector: DiagnosticCollector,
  ): readonly string[] {
    const keepFiles = request.text.split(/\r\n|\r|\n/).flatMap((rawLine, index) => {
      const line = rawLine.trim();
      if (line === '' || line.startsWith(commentPrefix)) {
        return [];
      }
      if (line.startsWith(negationPrefix)) {
        this.report(
          request,
          index,
          `\`${line}\` re-includes files, and keep_files has no exclusion, so the line is not carried`,
          collector,
        );
        return [];
      }
      const path = this.toPath(line);
      return globCharacters.test(path) ? this.expand(path, request, index, collector) : [path];
    });
    return [...new Set(keepFiles)];
  }

  /** The line as a root-relative path: the escape, the anchoring `/` and a trailing `/` dropped. */
  private toPath(line: string): string {
    const unescaped = line.startsWith(escapePrefix) ? line.slice(escapePrefix.length) : line;
    return unescaped.replace(/^\/+/, '').replace(/\/+$/, '');
  }

  /** The shortest tracked path each file matches the glob through, and the one finding for it. */
  private expand(
    glob: string,
    request: IIgnoreFileRequest,
    index: number,
    collector: DiagnosticCollector,
  ): readonly string[] {
    const pattern = glob.includes('/') ? glob : `**/${glob}`;
    const matched = request.trackedFiles.flatMap((file) => {
      const path = this.findMatchingPath(file, pattern);
      return path === null ? [] : [path];
    });
    const keptPaths = [...new Set(matched)].sort((left, right) =>
      left < right ? -1 : Number(left > right),
    );
    const outcome =
      keptPaths.length === 0
        ? 'matches no tracked file, so nothing is kept for it'
        : `is kept as the ${String(keptPaths.length)} tracked paths it matches now (${keptPaths.join(', ')}); a file added later that matches is not kept`;
    this.report(request, index, `the glob \`${glob}\` ${outcome}`, collector);
    return keptPaths;
  }

  /** The file, or its shortest parent directory, when either matches; else `null`. */
  private findMatchingPath(file: string, pattern: string): string | null {
    const segments = file.split('/');
    for (let length = 1; length <= segments.length; length += 1) {
      const path = segments.slice(0, length).join('/');
      if (posix.matchesGlob(path, pattern)) {
        return path;
      }
    }
    return null;
  }

  /** Raises `Import/PartialMapping` at a line of the file. */
  private report(
    request: IIgnoreFileRequest,
    index: number,
    why: string,
    collector: DiagnosticCollector,
  ): void {
    const fileName = posix.basename(request.filePath);
    collector.add({
      code: importDiagnosticCodes.partialMapping,
      severity: DiagnosticSeverity.warning,
      message: `${fileName} line ${String(index + 1)}: ${why}.`,
      location: {
        spec: null,
        config: { file: request.filePath, line: index + 1, column: 1, keyPath: '' },
        surface: null,
      },
      target: null,
      fix: 'Check the keep_files list in stainlex.yml and add any path it should also keep.',
      detail: `Owner: F46. Reason: ${fileName} to targets.<target>.keep_files (F37).`,
    });
  }
}
