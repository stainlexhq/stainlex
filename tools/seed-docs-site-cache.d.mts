import type { IDocsSiteSeedPlan } from './interfaces/seed-plan.interface.ts';

/** The files CI hashes for the docs site seed's cache key. */
export const docsSiteSeedCacheKeyInputs: readonly string[];

/** Renders the seeded site's `package.json`: Astro and Starlight, exact. */
export function renderDocsSiteManifest(): string;

/** Renders the seeded site's `pnpm-workspace.yaml`: the repository's supply-chain settings and the overrides. */
export function renderDocsSiteWorkspace(repositoryRoot: string): string;

/** Plans the seed without running it. */
export function planDocsSiteSeed(repositoryRoot: string, sitePath: string): IDocsSiteSeedPlan;

/** Writes the plan's rendered files and the committed lockfile into the site directory. */
export function writeDocsSiteInstallFiles(plan: IDocsSiteSeedPlan): void;

/** Installs the docs site's dependencies online into pnpm's store and metadata cache. */
export function seedDocsSiteCache(repositoryRoot: string): void;
