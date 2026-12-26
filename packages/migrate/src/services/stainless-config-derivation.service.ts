import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

import { type StainlessFileScanService, toPosixPath } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import type { IStainlessConfigMove } from '../interfaces/i-stainless-config-move.js';
import type { MigrationRewriteService } from './migration-rewrite.service.js';
import type { NewTargetSetupService } from './new-target-setup.service.js';

/** The byte-order mark a file saved on Windows may start with; kept in front of line 1. */
const byteOrderMark = '\uFEFF';

/** A line feed with no carriage return before it: an LF line ending. */
const lineFeedOnlyPattern = /(?:^|[^\r])\n/;

/**
 * Derives each Stainless config's stainlex name and text (M19 design appendix §5.2, C1, C2, C6).
 *
 * @remarks
 * - The copy is lossless: only line 1 (the modeline), the `targets.node` rename and the `skip: true` of
 *   a CLI that cannot be built (R92) change, and the file's line endings are kept. The same file always derives the same text (P3), which is what
 *   lets a half-finished import be recognised and finished (design §4.5).
 * - A config whose name is not a Stainless name (one a workspace pointer names, such as the 0.3.0
 *   `init`'s `stainlex.yml`) is the user's chosen name and is not moved or rewritten.
 */
export class StainlessConfigDerivationService {
  /**
   * @param migrationRewriteService - the node rename and the modeline rewrite.
   * @param stainlessFileScanService - which names are Stainless names, and what each becomes.
   * @param newTargetSetupService - skips a CLI that cannot be built (R92).
   */
  constructor(
    private readonly migrationRewriteService: MigrationRewriteService,
    private readonly stainlessFileScanService: StainlessFileScanService,
    private readonly newTargetSetupService: NewTargetSetupService,
  ) {}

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
    const stainlessNamed = configPaths.filter((path) =>
      this.stainlessFileScanService.isStainlessConfigName(path),
    );
    return stainlessNamed.map((sourcePath) => {
      const sourceText = readFileSync(sourcePath, 'utf8');
      const isOnlyInDirectory =
        stainlessNamed.filter((path) => dirname(path) === dirname(sourcePath)).length === 1;
      return {
        sourcePath,
        destinationPath: this.stainlessFileScanService.toStainlexConfigPath(
          sourcePath,
          isOnlyInDirectory,
        ),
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
   * Derives a config's stainlex text: the node rename, a CLI that cannot be built skipped, then the
   * modeline, with a leading byte-order mark and every line ending kept.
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
    const upgraded = this.newTargetSetupService.skipUnbuildableCli(renamed, collector);
    return `${byteOrderMarkPrefix}${this.migrationRewriteService.rewriteModeline(upgraded)}`;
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
