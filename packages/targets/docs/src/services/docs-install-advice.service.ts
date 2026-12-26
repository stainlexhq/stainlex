import { dirname, join } from 'node:path';

import type { IProjectCheckContext } from '@stainlex/writer-kit';

import { pnpmWorkspaceFile } from '../constants/docs-lockfile.constant.js';

/** What Yarn 2 and later write in the root of a project instead of `node_modules/`, unless told otherwise. */
const plugAndPlayFile = '.pnp.cjs';

/**
 * Explains why the packages of a docs site can be missing although an install ran (M20 tasks 1553 and 1555).
 */
export class DocsInstallAdviceService {
  /**
   * Looks for a reason in the site and in the folders above it.
   *
   * @param context - the site's absolute path and its files.
   * @returns what to do before the next install; an empty text when Astro is installed, or when nothing explains
   *   that it is not.
   */
  async explainMissingAstro(
    context: Pick<IProjectCheckContext, 'projectPath' | 'fileSystem'>,
  ): Promise<string> {
    if ((await this.findUpwards(context, join('node_modules', 'astro', 'package.json'))) !== null) {
      return '';
    }
    const workspaceFile = await this.findUpwards(context, pnpmWorkspaceFile);
    if (workspaceFile !== null) {
      return `If the site's folder is not in the \`packages\` of ${workspaceFile}, add it there first: pnpm installs nothing for it until then.`;
    }
    const plugAndPlay = await this.findUpwards(context, plugAndPlayFile);
    return plugAndPlay === null
      ? ''
      : `Yarn installed no node_modules/, which the site needs: set \`nodeLinker: node-modules\` in ${join(dirname(plugAndPlay), '.yarnrc.yml')} first.`;
  }

  /** Finds a file in the site or in the nearest folder above it. */
  private async findUpwards(
    { projectPath, fileSystem }: Pick<IProjectCheckContext, 'projectPath' | 'fileSystem'>,
    path: string,
  ): Promise<string | null> {
    for (let folder = projectPath; ; folder = dirname(folder)) {
      if (await fileSystem.exists(join(folder, path))) {
        return join(folder, path);
      }
      if (folder === dirname(folder)) {
        return null;
      }
    }
  }
}
