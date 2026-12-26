import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The config file of a fixture directory read by explicit path: `stainlex.yml` for a fixture
 * stainlex authored, else the `stainless.yml` of a Stainless evidence fixture (M19 design §2.3).
 *
 * @param directory - the fixture's directory.
 * @returns the config file's path; `stainless.yml` when neither exists, so a missing fixture fails
 *   at the path the evidence names use.
 */
export function resolveFixtureConfigPath(directory: string): string {
  const stainlexConfigPath = join(directory, 'stainlex.yml');
  return existsSync(stainlexConfigPath) ? stainlexConfigPath : join(directory, 'stainless.yml');
}
