#!/usr/bin/env node
// The toolchain step of `pnpm check` (D103 item 10): fails, before any test runs, unless uv, Python and
// Go are on this machine, naming each missing one with `Toolchain/NotFound` and its install hint.
//
// The unit suite already needs Go (go vet, gofmt, the Go surface reader) and the end-to-end suite runs the
// Python and Go walking skeletons, so a missing toolchain would otherwise surface minutes later as a
// spawn error deep in a spec. The executables are resolved by `@stainlex/core`'s `ToolchainService`, the
// same lookup the check and conformance runners use (its variable, then `PATH`, never a Store alias
// stub), so this step and the product cannot disagree. uv is then asked, offline, for the seeded
// interpreter the skeleton runs on (`PYTHON_VERSION`, in `.cache/uv-python`), and the `go` found must
// be the pinned Go (`goGoldenToolchainVersion`, 1.27.3, D103 item 10). Nothing is installed or downloaded.
//
// It imports `@stainlex/core`'s build, so it runs after `pnpm build`.
//
// Usage: node tools/check-toolchains.mjs      (or `pnpm check:toolchains`)

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EnvService, ToolchainNotFoundException, ToolchainService } from '@stainlex/core';
import { goGoldenToolchainVersion } from '@stainlex/surface';
import { ToolchainKind } from '@stainlex/writer-kit';

import { describeGoPlatform, planGoSeed } from './seed-go-modules.mjs';
import {
  PYTHON_VERSION,
  resolvePythonEnvironment,
  seedCommand as pythonSeedCommand,
} from './seed-python-wheelhouse.mjs';

/** The catalogue code every missing toolchain is reported under (F4, owner F20). */
export const toolchainNotFoundCode = 'Toolchain/NotFound';

/** The pinned Go as a version number (`1.27.3`), the form a `Toolchain/NotFound` line names. */
export const pinnedGoVersion = goGoldenToolchainVersion.replace(/^go/u, '');

/**
 * The name of the Go toolchain module's zip for this machine, as Go's module proxy files it
 * (`v0.0.1-go<version>.<GOOS>-<GOARCH>.zip`).
 */
const goToolchainPlatform = describeGoPlatform();

/** The toolchains `pnpm check` needs, in the order a miss is reported. */
const requiredToolchains = [ToolchainKind.uv, ToolchainKind.python, ToolchainKind.go];

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * The probes of this machine: core's `ToolchainService`, uv, `go env` and the seeded module cache.
 *
 * @param {string} [checkoutDirectory] - the stainlex checkout, where `pnpm seed:deno` puts its Deno.
 * @returns {import('./interfaces/toolchain-check.interface.ts').IToolchainProbes} the real probes.
 */
export function createMachineProbes(checkoutDirectory = repositoryRoot) {
  const toolchain = new ToolchainService(new EnvService(), checkoutDirectory);
  return {
    resolve: (kind) => toolchain.resolve(kind),
    findPython: (uvExecutable, version) => {
      const found = spawnSync(
        uvExecutable,
        ['python', 'find', '--offline', '--no-python-downloads', version],
        {
          encoding: 'utf8',
          windowsHide: true,
          env: { ...process.env, ...resolvePythonEnvironment(repositoryRoot) },
        },
      );
      return found.status === 0 ? found.stdout.trim() : null;
    },
    readGoVersion: (goExecutable) =>
      spawnSync(goExecutable, ['env', 'GOVERSION'], {
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, GOTOOLCHAIN: 'local' },
      }).stdout.trim(),
    hasSeededGoToolchain: (version) => {
      const { moduleCacheDirectory } = planGoSeed(repositoryRoot);
      return existsSync(
        join(
          moduleCacheDirectory,
          'cache/download/golang.org/toolchain/@v',
          `v0.0.1-go${version}.${goToolchainPlatform}.zip`,
        ),
      );
    },
  };
}

/**
 * Words a missing pinned version as a `Toolchain/NotFound` line.
 *
 * @param {string} tool - the program and its version, such as `Python 3.9`.
 * @param {string} installHint - what the user can do, worded for the message.
 * @returns {string} the line.
 */
export function describeMissingVersion(tool, installHint) {
  return `${toolchainNotFoundCode}: ${tool} was not found. ${installHint}`;
}

/**
 * Words a missing Python version, whose install hint is the seed that installs it repo-local.
 *
 * @param {string} version - the Python version, such as `3.9`.
 * @returns {string} the `Toolchain/NotFound` line.
 */
export function describeMissingPython(version) {
  return describeMissingVersion(
    `Python ${version}`,
    `Run \`${pythonSeedCommand}\` once, online, to install it.`,
  );
}

/**
 * Resolves one toolchain, turning its `ToolchainNotFoundException` into the line that reports it.
 *
 * @param {import('./interfaces/toolchain-check.interface.ts').IToolchainProbes} probes - the machine.
 * @param {ToolchainKind} kind - the toolchain.
 * @returns {import('./interfaces/toolchain-check.interface.ts').IResolvedToolchain} the executable, or the
 *   `Toolchain/NotFound` line when it is missing. Any other failure is a fault and is thrown.
 */
export function resolveToolchain(probes, kind) {
  try {
    return { executable: probes.resolve(kind), problem: null };
  } catch (error) {
    if (error instanceof ToolchainNotFoundException) {
      return { executable: null, problem: `${error.diagnosticCode}: ${error.message}` };
    }
    throw error;
  }
}

/**
 * Words a `go` that is not the pinned version.
 *
 * @param {string} version - the Go version wanted, such as `1.27.3`.
 * @param {string} localVersion - what the `go` on `PATH` reports, such as `go1.26.0`.
 * @returns {string} the `Toolchain/NotFound` line.
 */
export function describeWrongGo(version, localVersion) {
  return describeMissingVersion(
    `Go ${version}`,
    `The go found is ${localVersion}. Install Go ${version} from https://go.dev/dl and put it on PATH, or set STAINLEX_TOOLCHAIN_GO to it.`,
  );
}

/**
 * Lists what this machine lacks that `pnpm check` does not yet need: Deno, advisory until the script sandbox
 * (task 957) needs it, so `pnpm check` stays green where Deno is absent.
 *
 * @param {import('./interfaces/toolchain-check.interface.ts').IToolchainProbes} probes - the machine.
 * @returns {string[]} the `Toolchain/NotFound` line when Deno is missing; empty when it is found.
 */
export function findAdvisoryToolchains(probes) {
  const { problem } = resolveToolchain(probes, ToolchainKind.deno);
  return problem === null ? [] : [problem];
}

/**
 * Lists what `pnpm check` needs and this machine lacks.
 *
 * @param {import('./interfaces/toolchain-check.interface.ts').IToolchainProbes} probes - the machine.
 * @returns {string[]} one `Toolchain/NotFound` line per missing toolchain, in the order of
 *   `requiredToolchains`, then the skeleton's Python version when uv cannot find it, then a `go`
 *   that is not the pinned version; empty when nothing is missing.
 */
export function findMissingToolchains(probes) {
  const resolved = requiredToolchains.map((kind) => resolveToolchain(probes, kind));
  const problems = resolved.flatMap(({ problem }) => (problem === null ? [] : [problem]));
  const [uv, , go] = resolved;
  if (uv.executable !== null && probes.findPython(uv.executable, PYTHON_VERSION) === null) {
    problems.push(describeMissingPython(PYTHON_VERSION));
  }
  const goVersion = go.executable === null ? null : probes.readGoVersion(go.executable);
  if (goVersion !== null && goVersion !== goGoldenToolchainVersion) {
    problems.push(describeWrongGo(pinnedGoVersion, goVersion));
  }
  return problems;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = findMissingToolchains(createMachineProbes());
  for (const problem of problems) {
    console.error(problem);
  }
  for (const advisory of findAdvisoryToolchains(createMachineProbes())) {
    console.warn(`warning (advisory, not a failure): ${advisory}`);
  }
  if (problems.length > 0) {
    process.exitCode = 1;
  } else {
    console.log(`uv, Python ${PYTHON_VERSION} and Go ${pinnedGoVersion} are installed.`);
  }
}
