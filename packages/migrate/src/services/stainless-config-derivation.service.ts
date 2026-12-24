import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import {
  stainlessConfigFileName,
  stainlessPerProjectConfigSuffix,
  stainlexConfigFileName,
  stainlexPerProjectConfigSuffix,
  toPosixPath,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IStainlessConfigMove } from '../interfaces/i-stainless-config-move.js';
import type { MigrationRewriteService } from './migration-rewrite.service.js';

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
        text: this.deriveText(toPosixPath(relative(startDirectory, sourcePath)), sourceText, collector),
      };
    });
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
   * Derives a config's stainlex text: the node rename, then the modeline, on LF text, with the
   * file's CRLF line endings put back.
   *
   * @param shownPath - the config as findings name it.
   * @param sourceText - its text.
   * @param collector - where an edition the rename drops is reported.
   * @returns the text.
   */
  private deriveText(
    shownPath: string,
    sourceText: string,
    collector: DiagnosticCollector,
  ): string {
    const isCrlf = sourceText.includes('\r\n');
    const rewrite = this.migrationRewriteService.rewrite(sourceText.replaceAll('\r\n', '\n'));
    if (rewrite.droppedEdition !== null) {
      collector.add({
        code: 'Import/NotImported',
        severity: DiagnosticSeverity.note,
        message: `targets.node.edition (${rewrite.droppedEdition}) in ${shownPath} is not imported: targets.node becomes targets.typescript, and a node edition is no typescript edition.`,
        location: { spec: null, config: null, surface: null },
        target: 'typescript',
        fix: 'Set targets.typescript.edition if the SDK needs one; stainlex reads the node edition the same way, dropping it at the rename.',
      });
    }
    const text = this.migrationRewriteService.rewriteModeline(rewrite.text);
    return isCrlf ? text.replaceAll('\n', '\r\n') : text;
  }
}
