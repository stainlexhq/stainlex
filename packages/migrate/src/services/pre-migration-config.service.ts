import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import type { GitRepositoryService } from '@stainlex/repo';

import type { IPreMigrationConfig } from '../interfaces/i-pre-migration-config.js';
import type { StainlessConfigDerivationService } from './stainless-config-derivation.service.js';

/**
 * Finds the Stainless config a migrated `stainlex.yml` was derived from, in git (M19 design §4.6),
 * so `adopt`'s rung 2 can still compare the bytes Stainless last built from.
 *
 * @remarks
 * - Before the migration is committed the bytes are at `HEAD` under the old name; after, at the
 *   parent of the commit that renamed the file.
 * - They are used only when the Stainless import derives the migrated file from them exactly, line
 *   endings aside, so a config edited after the migration never pins. Git may have checked the
 *   migrated file out with CRLF, while the bytes it holds have the endings that were committed.
 * - Read-only: it reads the working tree the config is in and git's object store, and writes nothing.
 */
export class PreMigrationConfigService {
  /**
   * @param gitRepositoryService - finds the rename and reads the old bytes.
   * @param stainlessConfigDerivationService - derives `stainlex.yml` from them.
   */
  constructor(
    private readonly gitRepositoryService: GitRepositoryService,
    private readonly stainlessConfigDerivationService: StainlessConfigDerivationService,
  ) {}

  /**
   * Finds the bytes.
   *
   * @param configPath - the migrated config, absolute.
   * @returns their MD5 and where they are, or `null` when the file is in no working tree, was never
   *   renamed, or is not what the import derives from them.
   * @throws GitCommandFailedException when git cannot read the renaming commit.
   */
  async find(configPath: string): Promise<IPreMigrationConfig | null> {
    if (!existsSync(configPath)) {
      return null;
    }
    const { workingTree, pathHistory } = this.gitRepositoryService;
    const root = await workingTree.findWorkTreeRoot(dirname(configPath));
    if (root === null) {
      return null;
    }
    // git names the root by its real path, so the config's directory is compared by its own.
    const realDirectory = realpathSync.native(dirname(configPath));
    const filePath = toPosixPath(relative(root, join(realDirectory, basename(configPath))));
    const source = await pathHistory.findRenameSource(root, filePath);
    if (source === null) {
      return null;
    }
    const bytes = await pathHistory.readFileBytesAt(root, source.revision, source.path);
    if (bytes === null || !this.isDerivedFrom(configPath, source.path, bytes)) {
      return null;
    }
    return {
      md5: createHash('md5').update(bytes).digest('hex'),
      source: `${source.path} at ${source.revision}`,
    };
  }

  /**
   * Whether the Stainless import turns the old bytes into the migrated file, line endings aside.
   *
   * @param configPath - the migrated config, absolute.
   * @param sourcePath - the old name, for the findings the derivation raises and this drops.
   * @param sourceBytes - the old bytes.
   * @returns whether the texts are equal.
   */
  private isDerivedFrom(configPath: string, sourcePath: string, sourceBytes: Buffer): boolean {
    const derived = this.stainlessConfigDerivationService.deriveText(
      sourcePath,
      sourceBytes.toString('utf8'),
      new DiagnosticCollector(diagnosticCatalogue),
    );
    const toLf = (text: string): string => text.replaceAll('\r\n', '\n');
    return toLf(derived) === toLf(readFileSync(configPath, 'utf8'));
  }
}
