import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { IToolEnvironmentVariable } from '@stainlex/writer-kit';

import { goEnvironmentFilePath } from '../constants/go-conformance-driver.constant.js';
import type { IGoEnvironmentFile } from '../interfaces/i-go-environment-file.js';

/**
 * Reads the offline Go build's variables from the file the Go seed reads too
 * (`tools/seeds/go-environment.json`), so the two cannot drift (moved out of `GoConformanceDriver`
 * so the CLI's driver builds on the same cache, M8 task 728).
 *
 * @param repositoryDirectory - the folder holding `tools/seeds/` and `.cache/`.
 * @returns `GOMODCACHE`, resolved against the repository root, `GOPROXY`, the `file://` URL of the
 *   proxy inside it (relative to `GOMODCACHE`), then the fixed values, in the file's order; `null`
 *   outside a source checkout, where the seed file or its `GOMODCACHE` is missing, as it is in the
 *   installed package.
 */
export function resolveGoSeedEnvironment(
  repositoryDirectory: string,
): IToolEnvironmentVariable[] | null {
  const environmentFile = join(repositoryDirectory, goEnvironmentFilePath);
  if (!existsSync(environmentFile)) {
    return null;
  }
  const { repositoryPaths, moduleCacheFileUrls, values } = JSON.parse(
    readFileSync(environmentFile, 'utf8'),
  ) as IGoEnvironmentFile;
  const moduleCache = join(repositoryDirectory, repositoryPaths.GOMODCACHE);
  if (!existsSync(moduleCache)) {
    return null;
  }
  return [
    ...Object.entries(repositoryPaths).map(([name, path]) => ({
      name,
      value: join(repositoryDirectory, path),
    })),
    ...Object.entries(moduleCacheFileUrls).map(([name, path]) => ({
      name,
      value: pathToFileURL(join(moduleCache, path)).href,
    })),
    ...Object.entries(values).map(([name, value]) => ({ name, value })),
  ];
}
