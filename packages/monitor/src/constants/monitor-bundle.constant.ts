import { MonitorBundleTarget } from '../enums/monitor-bundle-target.enum.js';
import type { IBundleTargetLayout } from '../interfaces/i-bundle-target-layout.js';
import type { IElfHeaderRule } from '../interfaces/i-elf-header-rule.js';

/** One mebibyte, the unit both runners state their size limits in. */
const mebibyte = 1024 * 1024;

/**
 * The directory every bundled monitor file sits under (F48, M16 appendix §B.1): a runner passes it as the check
 * directory, whatever `--dir` the bundle was built from, so no path of the build machine reaches the bundle.
 */
export const bundledCheckDirectory = 'monitors';

/** The bundle's data module, beside the runtime (appendix §B.1); the runtimes import it and never bundle it. */
export const bundleDataModuleFileName = 'monitor-data.mjs';

/** The prebuilt runtime's file, in `@stainlex/monitor-runners`' `dist/runtime/<target>/` and in the bundle. */
export const bundleRuntimeFileName = 'index.mjs';

/** What the bundle holds, written at the output directory's root (design §6 step 7). */
export const bundleSummaryFileName = 'bundle-summary.json';

/**
 * The Warnings `monitor bundle` raises to Errors (M16 ruling 2026-12-12): a deploy artefact never carries a literal
 * secret. `monitor run` keeps them Warnings, and their catalogue severity is unchanged.
 */
export const bundleRefusedWarningCodes: readonly string[] = ['Monitor/LiteralSecret'];

/**
 * The start of a Linux x86-64 executable, which the Lambda layer's Deno must be (M16 rulings 2026-12-12): the ELF
 * magic, the 64-bit class, little-endian data, a System V or Linux ABI, an executable or shared object, and
 * `e_machine` `EM_X86_64`.
 */
export const linuxX64ElfHeader: IElfHeaderRule = {
  length: 20,
  identity: [0x7f, 0x45, 0x4c, 0x46, 2, 1],
  osAbiOffset: 7,
  osAbis: [0, 3],
  typeOffset: 16,
  types: [2, 3],
  machineOffset: 18,
  machine: 0x3e,
};

/** Where the Lambda layer's parts go, relative to the output directory (appendix §B.1). */
export const lambdaLayerPaths = {
  /** The seeded Deno, Linux x64 (`denoPins`). */
  denoBinary: 'layer/bin/deno',
  /** The seeded `DENO_DIR`, read-only on Lambda (spike 1001). */
  denoDirectory: 'layer/deno-dir',
  /** The Runscope shim Deno runs. */
  shim: 'layer/sandbox/runscope-shim.ts',
} as const;

/**
 * Each target's layout and limits (appendix §B.1; design §3 L-QUO and W-LIM): Lambda counts the function and its
 * layers unzipped against 250 MiB, Workers the uncompressed script against 64 MiB.
 */
export const bundleTargetLayouts: Readonly<Record<MonitorBundleTarget, IBundleTargetLayout>> = {
  [MonitorBundleTarget.awsLambda]: {
    functionDirectory: 'function',
    areScriptsSupported: true,
    isEmailSupported: true,
    sizeLimitBytes: 250 * mebibyte,
    sizeLimitText: '250 MiB unzipped for a function and its layers (AWS Lambda)',
  },
  [MonitorBundleTarget.cloudflareWorkers]: {
    functionDirectory: '',
    areScriptsSupported: false,
    isEmailSupported: false,
    sizeLimitBytes: 64 * mebibyte,
    sizeLimitText: '64 MiB for an uncompressed script (Cloudflare Workers)',
  },
};
