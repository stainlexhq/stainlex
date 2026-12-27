import { dirname, join, posix, relative, sep } from 'node:path';

import type { IProjectCheckContext } from '@stainlex/writer-kit';

import { lockfileOwners, pnpmWorkspaceFile } from '../constants/docs-lockfile.constant.js';
import type { IDocsInstallRoot } from '../interfaces/i-docs-install-root.js';
import type {
  IProjectManifest,
  IWorkspacePackages,
  WorkspaceGlobs,
} from '../interfaces/i-project-manifest.js';

/** What the search reads: the site's path and its files. */
type InstallRootContext = Pick<IProjectCheckContext, 'projectPath' | 'fileSystem'>;

/**
 * Finds the folder whose lockfile an install in a docs site keeps to (M20 task 1553). In a workspace that is not
 * the site: npm, pnpm and Yarn go up to the workspace's root and use, and change, the lockfile there.
 */
export class DocsInstallRootService {
  /**
   * Looks in the site, then in each folder above it.
   *
   * @param context - the site.
   * @returns the site when it has a lockfile; else the root of the nearest workspace it is in, with or without a
   *   lockfile; else the site.
   * @remarks
   * - A folder above counts only when its `workspaces` list the site, or when it has a `pnpm-workspace.yaml`. npm
   *   and Yarn install a site that is not listed on its own, so its lockfile is its own as well.
   * - pnpm installs the workspace in either case, so its `packages` are not read.
   */
  async find(context: InstallRootContext): Promise<IDocsInstallRoot> {
    const { projectPath } = context;
    const siteLockfileOwner = await this.findLockfileOwner(context, projectPath);
    const site = { path: projectPath, lockfileOwner: siteLockfileOwner, isPnpmWorkspace: false };
    if (siteLockfileOwner !== null) {
      return site;
    }
    for (let folder = dirname(projectPath); ; folder = dirname(folder)) {
      const isPnpmWorkspace = await context.fileSystem.exists(join(folder, pnpmWorkspaceFile));
      if (isPnpmWorkspace || (await this.isListedIn(context, folder))) {
        const lockfileOwner = await this.findLockfileOwner(context, folder);
        return { path: folder, lockfileOwner, isPnpmWorkspace };
      }
      if (folder === dirname(folder)) {
        return site;
      }
    }
  }

  /**
   * Reads a `package.json`.
   *
   * @param context - reads the files.
   * @param folder - the absolute path of its folder.
   * @returns the fields that say how it is installed; none when there is no such file or it is broken, which the
   *   package manager reports.
   */
  async readManifest(
    { fileSystem }: InstallRootContext,
    folder: string,
  ): Promise<IProjectManifest> {
    try {
      const text = await fileSystem.readFile(join(folder, 'package.json'));
      return (JSON.parse(text.replace(/^\uFEFF/, '')) as IProjectManifest | null) ?? {};
    } catch {
      return {};
    }
  }

  /** Names the package manager whose lockfile a folder has; `null` when it has none. */
  private async findLockfileOwner(
    { fileSystem }: InstallRootContext,
    folder: string,
  ): Promise<string | null> {
    for (const [lockfile, owner] of lockfileOwners) {
      if (await fileSystem.exists(join(folder, lockfile))) {
        return owner;
      }
    }
    return null;
  }

  /**
   * Tells whether a folder's `workspaces` list the site. The last glob that matches decides, as in npm. The case
   * is not compared, as Windows and macOS do not: taking a site for listed only ever refuses to change a lockfile.
   */
  private async isListedIn(context: InstallRootContext, folder: string): Promise<boolean> {
    const site = relative(folder, context.projectPath).split(sep).join('/').toLowerCase();
    const globs = this.listWorkspaceGlobs(await this.readManifest(context, folder));
    const decisive = globs.findLast((glob) =>
      posix.matchesGlob(site, glob.replace(/^!?(?:\.?\/+)*/, '').replace(/\/+$/, '')),
    );
    return decisive !== undefined && !decisive.startsWith('!');
  }

  /** Lists the globs of `workspaces`, in lower case, from its list or its object form. */
  private listWorkspaceGlobs({ workspaces }: IProjectManifest): readonly string[] {
    const listed: WorkspaceGlobs = Array.isArray(workspaces)
      ? (workspaces as WorkspaceGlobs)
      : ((workspaces as IWorkspacePackages | null | undefined)?.packages ?? []);
    return [listed]
      .flat()
      .filter((glob) => typeof glob === 'string')
      .map((glob) => glob.toLowerCase());
  }
}
