import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import {
  stainlessConfigFileName,
  stainlessPerProjectConfigSuffix,
  stainlexConfigFileName,
  stainlexPerProjectConfigSuffix,
  toPosixPath,
} from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import type { IStainlessConfigMove } from '../interfaces/i-stainless-config-move.js';
import type { MigrationRewriteService } from './migration-rewrite.service.js';

/** The byte-order mark a file saved on Windows may start with; kept in front of line 1. */
const byteOrderMark = '\uFEFF';

/** A line feed with no carriage return before it: an LF line ending. */
const lineFeedOnlyPattern = /(?:^|[^\r])\n/;

/**
 * Derives each Stainless config's stainlex name and text (M19 design appendix §5.2, C1, C2, C6).
 *
 * @remarks
 * - The copy is lossless: only line 1 (the modeline) and the `targets.node` rename change, and the
 *   file's line endings are kept. The same file always derives the same text (P3), which is what
 *   lets a half-finished import be recognised and finished (design §4.5).
 * - A config whose name is not a Stainless name (one a workspace pointer names, such as the 0.3.0
 *   `init`'s `stainlex.yml`) is the user's chosen name and is not moved or rewritten.
 */
export class StainlessConfigDerivationService {
  /**
   * @param migrationRewriteService - the node rename and the modeline rewrite.
   */
  constructor(private readonly migrationRewriteService: MigrationRewriteService) {}

  /**
   * Plans the rename and rewrite of every Stainless-named config among the paths.
   *
   * @param configPaths - the configs, absolute, in a stable order.
   * @param startDirectory - the directory the import runs in; findings name files from here.
   * @param collector - where an edition the rename drops is reported.
   * @returns one move per Stainless-named config, in the order given.
   * @remarks `stainless.yml` becomes `stainlex.yml` in its directory. A `<name>.stainless.yml`
   *   becomes `stainlex.yml` when it is the only Stainless-named config in its directory, and
   *   `<name>.stainlex.yml` otherwise.
   */
  planConfigMoves(
    configPaths: readonly string[],
    startDirectory: string,
    collector: DiagnosticCollector,
  ): IStainlessConfigMove[] {
    const stainlessNamed = configPaths.filter((path) => this.isStainlessNamed(path));
    return stainlessNamed.map((sourcePath) => {
      const sourceText = readFileSync(sourcePath, 'utf8');
      const isOnlyInDirectory =
        stainlessNamed.filter((path) => dirname(path) === dirname(sourcePath)).length === 1;
      return {
        sourcePath,
        destinationPath: this.toDestination(sourcePath, isOnlyInDirectory),
        sourceText,
        text: this.deriveText(
          toPosixPath(relative(startDirectory, sourcePath)),
          sourceText,
          collector,
        ),
      };
    });
  }

  /**
   * Finds the stainlex file an earlier, stopped import already moved a Stainless config to.
   *
   * @param sourcePath - the Stainless config, which is gone.
   * @returns its stainlex name in the same directory (`stainlex.yml`, or `<name>.stainlex.yml` for a
   *   per-project config) when that file exists; `null` otherwise, or for a name that is not a
   *   Stainless name.
   */
  findImportedConfig(sourcePath: string): string | null {
    if (!this.isStainlessNamed(sourcePath)) {
      return null;
    }
    const candidates = [
      this.toDestination(sourcePath, true),
      this.toDestination(sourcePath, false),
    ];
    return candidates.find((path) => existsSync(path)) ?? null;
  }

  /**
   * Tells whether a config has a Stainless name, which the import replaces.
   *
   * @param path - the config.
   * @returns whether it is `stainless.yml` or a `<name>.stainless.yml`.
   */
  private isStainlessNamed(path: string): boolean {
    const name = basename(path);
    return name === stainlessConfigFileName || name.endsWith(stainlessPerProjectConfigSuffix);
  }

  /**
   * Names a config's stainlex file.
   *
   * @param sourcePath - the Stainless config.
   * @param isOnlyInDirectory - whether no other Stainless-named config shares its directory.
   * @returns the destination, in the same directory.
   */
  private toDestination(sourcePath: string, isOnlyInDirectory: boolean): string {
    const name = basename(sourcePath);
    const isRenamedPerProject = name !== stainlessConfigFileName && !isOnlyInDirectory;
    const stainlexName = isRenamedPerProject
      ? `${name.slice(0, -stainlessPerProjectConfigSuffix.length)}${stainlexPerProjectConfigSuffix}`
      : stainlexConfigFileName;
    return join(dirname(sourcePath), stainlexName);
  }

  /**
   * Derives a config's stainlex text: the node rename, then the modeline, with a leading byte-order
   * mark and every line ending kept.
   *
   * @param shownPath - the config as findings name it.
   * @param sourceText - its text.
   * @param collector - where an edition the rename drops, or a rename left undone, is reported.
   * @returns the text.
   * @remarks Public for `adopt`'s rung 2 (M19 design §4.6), which derives the candidate again from
   *   the pre-migration bytes git holds.
   */
  deriveText(shownPath: string, sourceText: string, collector: DiagnosticCollector): string {
    const byteOrderMarkPrefix = sourceText.startsWith(byteOrderMark) ? byteOrderMark : '';
    const body = sourceText.slice(byteOrderMarkPrefix.length);
    const renamed = this.renameNodeTarget(shownPath, body, collector);
    return `${byteOrderMarkPrefix}${this.migrationRewriteService.rewriteModeline(renamed)}`;
  }

  /**
   * Applies the `targets.node` rename (C1) where it applies.
   *
   * @param shownPath - the config as findings name it.
   * @param body - its text, without a byte-order mark.
   * @param collector - where a dropped edition or an undone rename is reported.
   * @returns the text: unchanged when no rename applies; renamed on LF text with CRLF put back when
   *   every line ended in CRLF; unchanged, with `Import/PartialMapping`, when the endings are mixed,
   *   as the edit could not keep each line's own ending.
   */
  private renameNodeTarget(
    shownPath: string,
    body: string,
    collector: DiagnosticCollector,
  ): string {
    const hasCrlf = body.includes('\r\n');
    const rewrite = this.migrationRewriteService.rewrite(body.replaceAll('\r\n', '\n'));
    if (rewrite.applied.length === 0) {
      return body;
    }
    if (hasCrlf && lineFeedOnlyPattern.test(body)) {
      collector.add(toUndoneRenameFinding(shownPath));
      return body;
    }
    if (rewrite.droppedEdition !== null) {
      collector.add(toDroppedEditionFinding(shownPath, rewrite.droppedEdition));
    }
    return hasCrlf ? rewrite.text.replaceAll('\n', '\r\n') : rewrite.text;
  }
}

/**
 * The Note for the node edition the rename drops.
 *
 * @param shownPath - the config as findings name it.
 * @param droppedEdition - the edition.
 * @returns the finding.
 */
function toDroppedEditionFinding(shownPath: string, droppedEdition: string): IDiagnostic {
  return {
    code: 'Import/NotImported',
    severity: DiagnosticSeverity.note,
    message: `targets.node.edition (${droppedEdition}) in ${shownPath} is not imported: targets.node becomes targets.typescript, and a node edition is no typescript edition.`,
    location: { spec: null, config: null, surface: null },
    target: 'typescript',
    fix: 'Set targets.typescript.edition if the SDK needs one; stainlex reads the node edition the same way, dropping it at the rename.',
  };
}

/**
 * The Warning for a rename left undone because the file mixes line endings.
 *
 * @param shownPath - the config as findings name it.
 * @returns the finding.
 */
function toUndoneRenameFinding(shownPath: string): IDiagnostic {
  return {
    code: 'Import/PartialMapping',
    severity: DiagnosticSeverity.warning,
    message: `${shownPath} mixes LF and CRLF line endings, so targets.node is kept as written rather than renamed targets.typescript; stainlex still reads it, through the same rename.`,
    location: { spec: null, config: null, surface: null },
    target: 'typescript',
    fix: 'Give the file one kind of line ending and run the import again to rename targets.node, or rename it by hand.',
  };
}
