import type { ToolchainKind } from '@stainlex/writer-kit';

/** How a docs site is installed and built, with the package manager its user chose (M20 task 1553). */
export interface IDocsPackageManager {
  /** Its name, which is also its command: `npm`, `pnpm` or `yarn`. */
  readonly name: string;
  /** Its program. */
  readonly toolchain: ToolchainKind;
  /** The arguments that install the site. */
  readonly installArgs: readonly string[];
  /** Whether that install keeps to a lockfile, and fails when the lockfile does not match. */
  readonly isLockfileFrozen: boolean;
  /** The absolute path of the folder with that lockfile: the site, or the root of the workspace it is in. */
  readonly installRoot: string;
}
