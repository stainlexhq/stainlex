import { join, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { IProjectCheckContext } from '@stainlex/writer-kit';

import type { INpmLockfile, INpmLockfilePackage } from '../interfaces/i-npm-lockfile.js';

/** The fields of a `package.json` that npm copies into the lockfile and `npm ci` compares. */
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;

/**
 * Tells whether npm's install of a site is still what its lockfile asks for (M20 task 1553).
 *
 * @remarks
 * `npm ci` always deletes `node_modules/` first. That breaks a dev server the user has running, on
 * Windows in the middle of the deletion, so it is run only when there is something to install. pnpm and
 * Yarn find that out themselves.
 */
export class NpmInstallStateService {
  /**
   * Compares the lockfile with the site's `package.json`, and with the record npm keeps of what it installed.
   *
   * @param context - the site.
   * @param installRoot - the folder with the lockfile: the site, or the root of its workspace.
   * @returns whether the lockfile has what `package.json` asks for, every package of it is installed in its
   *   version, and nothing else is; `false` when a file cannot be read. A package npm left out as optional, such
   *   as another platform's, does not count.
   */
  async isCurrent(
    context: Pick<IProjectCheckContext, 'projectPath' | 'fileSystem'>,
    installRoot: string,
  ): Promise<boolean> {
    const { projectPath, fileSystem } = context;
    const [manifest, lockfile, record] = await Promise.all([
      this.readJson<INpmLockfilePackage>(fileSystem, join(projectPath, 'package.json')),
      this.readJson<INpmLockfile>(fileSystem, join(installRoot, 'package-lock.json')),
      this.readJson<INpmLockfile>(fileSystem, join(installRoot, 'node_modules/.package-lock.json')),
    ]);
    const wanted = lockfile?.packages;
    const installed = record?.packages;
    const locked = wanted?.[relative(installRoot, projectPath).split(sep).join('/')];
    if (wanted === undefined || installed === undefined || !this.hasSameRanges(manifest, locked)) {
      return false;
    }
    const isEachInstalled = Object.entries(wanted)
      .filter(([path]) => path !== '')
      .every(([path, { version, optional, devOptional }]) => {
        const found = installed[path];
        return found === undefined
          ? optional === true || devOptional === true
          : found.version === version;
      });
    return isEachInstalled && Object.keys(installed).every((path) => path in wanted);
  }

  /** Tells whether the lockfile was written for these ranges. When it was not, `npm ci` says what differs. */
  private hasSameRanges(
    manifest: INpmLockfilePackage | null,
    locked: INpmLockfilePackage | undefined,
  ): boolean {
    return (
      manifest !== null &&
      locked !== undefined &&
      dependencyFields.every((field) =>
        isDeepStrictEqual(manifest[field] ?? {}, locked[field] ?? {}),
      )
    );
  }

  /** Reads a JSON file; `null` when there is none or it is broken. */
  private async readJson<Content>(
    fileSystem: IProjectCheckContext['fileSystem'],
    path: string,
  ): Promise<Content | null> {
    try {
      return JSON.parse(await fileSystem.readFile(path)) as Content | null;
    } catch {
      return null;
    }
  }
}
