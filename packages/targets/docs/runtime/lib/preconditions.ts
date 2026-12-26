import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The oldest Starlight the runtime is written against. It is the version the docs site pins
 * (`docsSiteDependencies.starlight`); a spec holds the two equal.
 */
export const minimumStarlightVersion = '0.43.3';

/** The extensions of a Starlight docs-collection entry. */
const guideExtensions = ['.md', '.mdx', '.mdoc'];

/**
 * Orders two `major.minor.patch` versions.
 *
 * @param left - the first version.
 * @param right - the second version.
 * @returns a negative number when `left` is older, zero when equal, a positive number when newer.
 */
function compareVersions(left: string, right: string): number {
  const leftParts = left.split('.').map(Number);
  const rightParts = right.split('.').map(Number);
  const firstDifference = [0, 1, 2]
    .map((index) => (leftParts[index] ?? 0) - (rightParts[index] ?? 0))
    .find((difference) => difference !== 0);
  return firstDifference ?? 0;
}

/**
 * Refuses a Starlight older than the runtime's minimum.
 *
 * @param installedVersion - the installed `@astrojs/starlight` version.
 * @throws {Error} `Docs/DependencyOutdated`, with the install command.
 */
export function assertStarlightVersion(installedVersion: string): void {
  if (compareVersions(installedVersion, minimumStarlightVersion) < 0) {
    throw new Error(
      `Docs/DependencyOutdated: @astrojs/starlight ${installedVersion} is older than ${minimumStarlightVersion}, ` +
        `which stainlexDocs() needs. Run: npm install @astrojs/starlight@${minimumStarlightVersion}`,
    );
  }
}

/**
 * Finds a guide in the docs collection that lies where the reference routes are injected: in the folder of the base
 * path, or beside it with the address of the reference's own overview, such as `api.md`.
 *
 * @param srcDir - the site's `src` directory.
 * @param basePath - where the reference lives, for example `/api`.
 * @returns the path of the first colliding guide, or `undefined` when there is none.
 */
export function findGuideCollision(srcDir: string, basePath: string): string | undefined {
  const guideRoot = join(srcDir, 'content/docs', basePath);
  const overviewGuide = guideExtensions
    .map((extension) => `${guideRoot}${extension}`)
    .find((path) => existsSync(path));
  if (overviewGuide !== undefined) {
    return overviewGuide;
  }
  let entries: string[];
  try {
    entries = readdirSync(guideRoot, { recursive: true, encoding: 'utf8' }).sort();
  } catch {
    return undefined;
  }
  const collision = entries.find((entry) =>
    guideExtensions.some((extension) => entry.endsWith(extension)),
  );
  return collision === undefined ? undefined : join(guideRoot, collision);
}
