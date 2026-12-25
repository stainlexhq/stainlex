import { dirname, join } from 'node:path';

import { type IProjectCheckContext, ToolchainKind } from '@stainlex/writer-kit';

import type { IDocsPackageManager } from '../interfaces/i-docs-package-manager.js';
import type { IPackageManagerField } from '../interfaces/i-package-manager-field.js';

/** npm asks for no audit and no funding text: neither says anything about the site. */
const quietNpmArgs: readonly string[] = ['--no-audit', '--no-fund'];

/** Bun's lockfiles, text and binary. */
const bunLockfiles: readonly string[] = ['bun.lock', 'bun.lockb'];

/**
 * Finds the package manager a docs site is installed with, and the install that does not change its
 * lockfile (M20 task 1553).
 */
export class DocsPackageManagerService {
  /**
   * Reads the choice from the lockfile, then from `packageManager` in `package.json`, then from a pnpm
   * workspace the site is in; npm when nothing says.
   *
   * @param context - the site and whether the run is offline.
   * @returns the package manager; `null` for one the check cannot run, which is Bun.
   */
  async resolve(context: IProjectCheckContext): Promise<IDocsPackageManager | null> {
    const lockfileOwner = await this.findLockfileOwner(context);
    const isInPnpmWorkspace = await this.isInPnpmWorkspace(context);
    const name = lockfileOwner ?? (await this.findChosenManager(context, isInPnpmWorkspace));
    const isLockfileFrozen = lockfileOwner !== null || (isInPnpmWorkspace && name === 'pnpm');
    switch (name) {
      case 'pnpm':
        return this.toPnpm(context, isLockfileFrozen);
      case 'yarn':
        return this.toYarn(context, isLockfileFrozen);
      case 'bun':
        return null;
      default:
        return this.toNpm(context, isLockfileFrozen);
    }
  }

  /** Names the package manager of a site with no lockfile of its own. */
  private async findChosenManager(
    context: IProjectCheckContext,
    isInPnpmWorkspace: boolean,
  ): Promise<string> {
    const named = await this.readPackageManagerField(context);
    return named ?? (isInPnpmWorkspace ? 'pnpm' : 'npm');
  }

  private toNpm(context: IProjectCheckContext, isLockfileFrozen: boolean): IDocsPackageManager {
    const installArgs = [
      isLockfileFrozen ? 'ci' : 'install',
      ...quietNpmArgs,
      ...this.listOfflineFlags(context),
    ];
    return { name: 'npm', toolchain: ToolchainKind.npm, isLockfileFrozen, installArgs };
  }

  private toPnpm(context: IProjectCheckContext, isLockfileFrozen: boolean): IDocsPackageManager {
    const installArgs = [
      'install',
      ...(isLockfileFrozen ? ['--frozen-lockfile'] : []),
      ...this.listOfflineFlags(context),
    ];
    return { name: 'pnpm', toolchain: ToolchainKind.pnpm, isLockfileFrozen, installArgs };
  }

  private async toYarn(
    context: IProjectCheckContext,
    isLockfileFrozen: boolean,
  ): Promise<IDocsPackageManager> {
    const frozenFlags = isLockfileFrozen ? await this.listFrozenYarnFlags(context) : [];
    const installArgs = ['install', ...frozenFlags];
    return { name: 'yarn', toolchain: ToolchainKind.yarn, isLockfileFrozen, installArgs };
  }

  /** The flag of npm, pnpm and Yarn 1 that keeps an install to the package cache. */
  private listOfflineFlags({ isOffline }: IProjectCheckContext): readonly string[] {
    return isOffline ? ['--offline'] : [];
  }

  /** Names the package manager whose lockfile the site has; `null` when it has none. */
  private async findLockfileOwner(context: IProjectCheckContext): Promise<string | null> {
    const ownerByLockfile: ReadonlyArray<readonly [string, string]> = [
      ['pnpm-lock.yaml', 'pnpm'],
      ['package-lock.json', 'npm'],
      ['yarn.lock', 'yarn'],
      ...bunLockfiles.map((lockfile) => [lockfile, 'bun'] as const),
    ];
    for (const [lockfile, owner] of ownerByLockfile) {
      if (await this.exists(context, lockfile)) {
        return owner;
      }
    }
    return null;
  }

  /** Reads the name in `packageManager`, such as `pnpm@11.20.0`; `null` when there is none. */
  private async readPackageManagerField(context: IProjectCheckContext): Promise<string | null> {
    const text = await this.read(context, 'package.json');
    try {
      const manifest = JSON.parse(text ?? '{}') as IPackageManagerField | null;
      const field = manifest?.packageManager;
      return typeof field === 'string' ? (field.split('@')[0] ?? null) : null;
    } catch {
      // The package manager says what is wrong with the file.
      return null;
    }
  }

  /** Tells whether a folder above the site is the root of a pnpm workspace, which has the lockfile. */
  private async isInPnpmWorkspace({
    projectPath,
    fileSystem,
  }: IProjectCheckContext): Promise<boolean> {
    let folder = projectPath;
    while (folder !== dirname(folder)) {
      folder = dirname(folder);
      if (await fileSystem.exists(join(folder, 'pnpm-workspace.yaml'))) {
        return true;
      }
    }
    return false;
  }

  /**
   * Lists the flags of a Yarn install that keeps to the lockfile. Yarn 1 and later versions name them
   * differently, and only a later version's lockfile has `__metadata`. A later version has no offline
   * flag: its variable does that. With no lockfile the version is not known, so no flag is given.
   */
  private async listFrozenYarnFlags(context: IProjectCheckContext): Promise<readonly string[]> {
    const lockfileText = await this.read(context, 'yarn.lock');
    return lockfileText?.includes('__metadata:') === true
      ? ['--immutable']
      : ['--frozen-lockfile', ...this.listOfflineFlags(context)];
  }

  private exists(
    { projectPath, fileSystem }: IProjectCheckContext,
    path: string,
  ): Promise<boolean> {
    return fileSystem.exists(join(projectPath, path));
  }

  /** Reads a file of the site; `null` when it cannot be read. */
  private read(
    { projectPath, fileSystem }: IProjectCheckContext,
    path: string,
  ): Promise<string | null> {
    return fileSystem.readFile(join(projectPath, path)).catch(() => null);
  }
}
