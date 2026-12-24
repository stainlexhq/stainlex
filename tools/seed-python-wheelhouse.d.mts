import type {
  IPythonInterpreter,
  IPythonSeedPlan,
  ISeedHost,
} from './interfaces/seed-plan.interface.ts';

/** The pnpm script that seeds the wheelhouse. */
export const seedCommand: string;

/** The pin list, relative to the repository root. */
export const pinFile: string;

/** The uv-managed Pythons the seed installs and downloads wheels for, lowest first. */
export const PYTHON_INTERPRETERS: readonly IPythonInterpreter[];

/** The Python the skeleton's e2e and the process specs run on by default: the highest seeded. */
export const PYTHON_VERSION: string;

/** The uv the seed runs and the key describes: `STAINLEX_TOOLCHAIN_UV` when set, otherwise `uv`. */
export function resolveUvExecutable(): string;

/** Why the seeded interpreter of a version is a prerelease Pydantic v2 cannot run on, or `null`. */
export function describePrereleaseInterpreter(
  repositoryRoot: string,
  version: string,
): string | null;

export { resolvePythonEnvironment } from './lib/python-environment.mjs';

/** Names the seeded wheelhouse without asking uv anything. */
export function resolveWheelhouseDirectory(repositoryRoot: string): string;

/** Plans the seed without running it. */
export function planPythonSeed(
  repositoryRoot: string,
  scratchDirectory: string,
  host?: ISeedHost,
  uvVersion?: string,
): IPythonSeedPlan;

/** Computes the cache key: the pins plus platform, architecture, interpreters, their ABIs, pip and uv. */
export function computePythonCacheKey(
  repositoryRoot: string,
  host?: ISeedHost,
  uvVersion?: string,
): string;

/** Renders the hash-pinned requirements an offline install passes with `-r`. */
export function renderInstallRequirements(repositoryRoot: string, pydanticMajor: 1 | 2): string;

/** Fails, naming `pnpm seed:python`, unless the wheelhouse and interpreters were seeded for the pins. */
export function requirePythonWheelhouse(repositoryRoot: string): void;

/** Installs the interpreters and downloads every pinned wheel for each, online. */
export function seedPythonWheelhouse(repositoryRoot: string): void;
