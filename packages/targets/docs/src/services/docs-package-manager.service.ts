import { join } from 'node:path';

import { type IProjectCheckContext, ToolchainKind } from '@stainlex/writer-kit';

import type { IDocsInstallRoot } from '../interfaces/i-docs-install-root.js';
import type { IDocsPackageManager } from '../interfaces/i-docs-package-manager.js';
import type { DocsInstallRootService } from './docs-install-root.service.js';

/** npm asks for no audit and no funding text: neither says anything about the site. */
const quietNpmArgs: readonly string[] = ['--no-audit', '--no-fund'];

/** What the choice depends on. */
type PackageManagerContext = Pick<IProjectCheckContext, 'projectPath' | 'fileSystem' | 'isOffline'>;

/** What an install is told: whether it is offline, where its lockfile is and whether it keeps to it. */
type InstallOptions = Pick<IProjectCheckContext, 'isOffline'> &
  Pick<IDocsPackageManager, 'isLockfileFrozen' | 'installRoot'>;

/**
 * Finds the package manager a docs site is installed with, and the install that does not change its
 * lockfile (M20 task 1553).
 */
export class DocsPackageManagerService {
  /**
   * @param docsInstallRootService - finds the folder with the lockfile.
   */
  constructor(private readonly docsInstallRootService: DocsInstallRootService) {}

  /**
   * Reads the choice from the lockfile, the site's own or that of the workspace it is in, then from
   * `packageManager` in `package.json`, then from a pnpm workspace the site is in; npm when nothing says.
   *
   * @param context - the site and whether the run is offline.
   * @returns the package manager; `null` for one the check cannot run, which is Bun.
   */
  async resolve(context: PackageManagerContext): Promise<IDocsPackageManager | null> {
    const root = await this.docsInstallRootService.find(context);
    const options = {
      isOffline: context.isOffline,
      isLockfileFrozen: root.lockfileOwner !== null,
      installRoot: root.path,
    };
    switch (root.lockfileOwner ?? (await this.findChosenManager(context, root))) {
      case 'pnpm':
        return this.toPnpm(options);
      case 'yarn':
        return this.toYarn(context, options);
      case 'bun':
        return null;
      default:
        return this.toNpm(context, options);
    }
  }

  /** Names the package manager of a site with no lockfile. */
  private async findChosenManager(
    context: PackageManagerContext,
    { path, isPnpmWorkspace }: IDocsInstallRoot,
  ): Promise<string> {
    const named =
      (await this.readPackageManagerField(context, context.projectPath)) ??
      (await this.readPackageManagerField(context, path));
    return named ?? (isPnpmWorkspace ? 'pnpm' : 'npm');
  }

  /**
   * Installs with npm. `npm ci` deletes the workspace's `node_modules/` first, and in a member's folder it brings
   * back only what that member needs, so it is told to install the whole workspace.
   */
  private toNpm(
    { projectPath }: PackageManagerContext,
    { isOffline, ...options }: InstallOptions,
  ): IDocsPackageManager {
    const { isLockfileFrozen, installRoot } = options;
    const installArgs = [
      isLockfileFrozen ? 'ci' : 'install',
      ...quietNpmArgs,
      ...(isLockfileFrozen && installRoot !== projectPath ? [`--prefix=${installRoot}`] : []),
      ...this.listOfflineFlags(isOffline),
    ];
    return { name: 'npm', toolchain: ToolchainKind.npm, installArgs, ...options };
  }

  private toPnpm({ isOffline, ...options }: InstallOptions): IDocsPackageManager {
    const installArgs = [
      'install',
      ...(options.isLockfileFrozen ? ['--frozen-lockfile'] : []),
      ...this.listOfflineFlags(isOffline),
    ];
    return { name: 'pnpm', toolchain: ToolchainKind.pnpm, installArgs, ...options };
  }

  private async toYarn(
    context: PackageManagerContext,
    { isOffline, ...options }: InstallOptions,
  ): Promise<IDocsPackageManager> {
    const frozenFlags = options.isLockfileFrozen
      ? await this.listFrozenYarnFlags(context, options.installRoot, isOffline)
      : [];
    const installArgs = ['install', ...frozenFlags];
    return { name: 'yarn', toolchain: ToolchainKind.yarn, installArgs, ...options };
  }

  /** The flag of npm, pnpm and Yarn 1 that keeps an install to the package cache. */
  private listOfflineFlags(isOffline: boolean): readonly string[] {
    return isOffline ? ['--offline'] : [];
  }

  /** Reads the name in `packageManager`, such as `pnpm@11.20.0`; `null` when there is none. */
  private async readPackageManagerField(
    context: PackageManagerContext,
    folder: string,
  ): Promise<string | null> {
    const { packageManager } = await this.docsInstallRootService.readManifest(context, folder);
    return typeof packageManager === 'string' ? (packageManager.split('@')[0] ?? null) : null;
  }

  /**
   * Lists the flags of a Yarn install that keeps to the lockfile. Yarn 1 and later versions name them
   * differently, and only a later version's lockfile has `__metadata`. A later version has no offline
   * flag: its variable does that. With no lockfile the version is not known, so no flag is given.
   */
  private async listFrozenYarnFlags(
    { fileSystem }: PackageManagerContext,
    installRoot: string,
    isOffline: boolean,
  ): Promise<readonly string[]> {
    const lockfileText = await fileSystem
      .readFile(join(installRoot, 'yarn.lock'))
      .catch(() => null);
    return lockfileText?.includes('__metadata:') === true
      ? ['--immutable']
      : ['--frozen-lockfile', ...this.listOfflineFlags(isOffline)];
  }
}
