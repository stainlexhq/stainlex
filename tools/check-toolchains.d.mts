import type { ToolchainKind } from '@stainlex/writer-kit';

import type {
  IResolvedToolchain,
  IToolchainProbes,
} from './interfaces/toolchain-check.interface.ts';

/** The catalogue code every missing toolchain is reported under. */
export const toolchainNotFoundCode: string;

/** The pinned Go as a version number, such as `1.27.3`. */
export const pinnedGoVersion: string;

/** Words a `go` that is not the pinned version as a `Toolchain/NotFound` line. */
export function describeWrongGo(version: string, localVersion: string): string;

/** The probes of this machine: core's `ToolchainService`, uv, `go env` and the seeded module cache. */
export function createMachineProbes(checkoutDirectory?: string): IToolchainProbes;

/** Words a missing pinned version as a `Toolchain/NotFound` line. */
export function describeMissingVersion(tool: string, installHint: string): string;

/** Words a missing Python version, whose install hint is uv's. */
export function describeMissingPython(version: string): string;

/** Resolves one toolchain, turning its `ToolchainNotFoundException` into the line that reports it. */
export function resolveToolchain(probes: IToolchainProbes, kind: ToolchainKind): IResolvedToolchain;

/** Lists what the machine lacks that `pnpm check` does not yet need (Deno): advisory, never a failure. */
export function findAdvisoryToolchains(probes: IToolchainProbes): string[];

/** Lists what `pnpm check` needs and this machine lacks, one `Toolchain/NotFound` line each. */
export function findMissingToolchains(probes: IToolchainProbes): string[];
