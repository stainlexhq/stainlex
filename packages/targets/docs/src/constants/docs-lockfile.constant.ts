/** The root file of a pnpm workspace. */
export const pnpmWorkspaceFile = 'pnpm-workspace.yaml';

/** Every lockfile and the package manager that writes it, in the order they are looked for. */
export const lockfileOwners: ReadonlyArray<readonly [string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
];
