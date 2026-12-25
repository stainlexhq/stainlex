import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Turns a copy of the acme M0 fixture into the Stainless project a user starts from: `stainless.yml`
 * and `.stainless/workspace.json` naming it, for the specs of `init` and `migrate`, which import
 * that layout (M19 design §4).
 *
 * @param directory - the copy of `test/fixtures/acme/m0`.
 */
export function convertToStainlessLayout(directory: string): void {
  renameSync(join(directory, 'stainlex.yml'), join(directory, 'stainless.yml'));
  renameSync(join(directory, '.stainlex'), join(directory, '.stainless'));
  const workspacePath = join(directory, '.stainless', 'workspace.json');
  writeFileSync(
    workspacePath,
    readFileSync(workspacePath, 'utf8').replace('../stainlex.yml', '../stainless.yml'),
  );
}
