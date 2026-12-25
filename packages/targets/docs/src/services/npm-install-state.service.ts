import { join } from 'node:path';

import type { IProjectCheckContext } from '@stainlex/writer-kit';

import type { INpmLockfile } from '../interfaces/i-npm-lockfile.js';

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
   * Compares the lockfile with the record npm keeps of what it installed.
   *
   * @param context - the site.
   * @returns whether every package of the lockfile is installed in its version, and nothing else is;
   *   `false` when either file cannot be read. A package npm left out as optional, such as another
   *   platform's, does not count.
   */
  async isCurrent(context: IProjectCheckContext): Promise<boolean> {
    const [wanted, installed] = await Promise.all([
      this.readPackages(context, 'package-lock.json'),
      this.readPackages(context, 'node_modules/.package-lock.json'),
    ]);
    if (wanted === null || installed === null) {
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

  private async readPackages(
    { projectPath, fileSystem }: IProjectCheckContext,
    path: string,
  ): Promise<Required<INpmLockfile>['packages'] | null> {
    try {
      const lockfile = JSON.parse(
        await fileSystem.readFile(join(projectPath, path)),
      ) as INpmLockfile;
      return lockfile.packages ?? null;
    } catch {
      return null;
    }
  }
}
