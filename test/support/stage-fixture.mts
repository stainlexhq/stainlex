import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Copies a fixture to a scratch directory a stainlex command runs in, under the stainlex names.
 *
 * @param fixtureDirectory - the fixture; an evidence fixture has `stainless.yml` and
 *   `.stainless/workspace.json`, which discovery stops on, so the copy's are renamed.
 * @param directory - the scratch directory.
 * @remarks
 * The config's bytes are unchanged, so the output is what the Stainless names gave (M19 design §2.3).
 */
export function stageFixture(fixtureDirectory: string, directory: string): void {
  cpSync(fixtureDirectory, directory, { recursive: true });
  if (existsSync(join(directory, 'stainlex.yml'))) {
    return;
  }
  renameSync(join(directory, 'stainless.yml'), join(directory, 'stainlex.yml'));
  renameSync(join(directory, '.stainless'), join(directory, '.stainlex'));
  const workspacePath = join(directory, '.stainlex', 'workspace.json');
  writeFileSync(
    workspacePath,
    readFileSync(workspacePath, 'utf8').replace('../stainless.yml', '../stainlex.yml'),
  );
}
