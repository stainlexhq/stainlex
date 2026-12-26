import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { ToolchainKind } from '@stainlex/writer-kit';

import type { ICheckWorkspaceParts } from '../interfaces/i-check-workspace-parts.js';
import type { INpmInstallRequest } from '../interfaces/i-npm-install-request.js';
import { isInstallComplete, recordInstall } from './npm-install-state.function.js';
import { runInstallStep } from './run-install-step.function.js';

/**
 * Installs npm packages with stainlex's npm into a fresh sibling of their directory, then renames it into place, so a
 * failed install never leaves a half one there.
 *
 * @param parts - the process runner, the toolchain and the time limit.
 * @param request - the directory and the packages.
 * @throws ToolchainNotFoundException when npm is not found.
 * @throws CheckEnvironmentUnavailableException when npm fails.
 * @remarks
 * - A build that raced this one may have renamed its own install into place first: that one is kept, and this one's
 *   staging directory is deleted.
 * - An install that has lost files since (`isInstallComplete`) is replaced.
 */
export async function installNpmPackages(
  parts: Pick<ICheckWorkspaceParts, 'processRunner' | 'timeoutMs' | 'toolchainService'>,
  { directory, packages }: INpmInstallRequest,
): Promise<void> {
  const node = parts.toolchainService.resolve(ToolchainKind.nodePackage);
  const npm = parts.toolchainService.resolve(ToolchainKind.npm);
  await mkdir(dirname(directory), { recursive: true });
  const staging = await mkdtemp(join(dirname(directory), `${basename(directory)}-`));
  try {
    await runInstallStep(parts, {
      label: 'npm install',
      command: node,
      args: [
        npm,
        'install',
        '--prefix',
        staging,
        '--save-exact',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--update-notifier=false',
        ...packages,
      ],
      cwd: staging,
    });
    await recordInstall(staging);
    if (!(await isInstallComplete(directory))) {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
    await rename(staging, directory).catch(() => undefined);
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}
