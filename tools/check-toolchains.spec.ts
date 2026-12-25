import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { EnvService, ToolchainService } from '@stainlex/core';
import { ToolchainKind } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createMachineProbes,
  describeMissingPython,
  describeWrongGo,
  findAdvisoryToolchains,
  findMissingToolchains,
  pinnedGoVersion,
} from './check-toolchains.mjs';
import { goColdBuildTimeoutMs } from '../test/support/go-build-limit.mjs';
import type { IToolchainProbes } from './interfaces/toolchain-check.interface.ts';
import { PYTHON_VERSION } from './seed-python-wheelhouse.mjs';

/**
 * Probes of a machine with every toolchain and Python installed, which a case then takes from.
 *
 * @param overrides - the probes the case changes.
 * @returns the probes.
 */
function installedProbes(overrides: Partial<IToolchainProbes> = {}): IToolchainProbes {
  return {
    resolve: (kind) => `/bin/${kind}`,
    findPython: (_uv, version) => `/python/${version}`,
    readGoVersion: () => 'go1.27.3',
    hasSeededGoToolchain: () => false,
    ...overrides,
  };
}

/**
 * Builds a stand-in `go` that answers `go env GOVERSION` with a chosen version and does nothing else.
 *
 * @param directory - where it is built.
 * @param version - what it reports, such as `go1.26.0`.
 * @returns its executable.
 */
function buildStubGo(directory: string, version: string): string {
  writeFileSync(
    join(directory, 'main.go'),
    `package main\n\nimport "os"\n\nfunc main() { _, _ = os.Stdout.WriteString("${version}\\n") }\n`,
  );
  const executable = join(directory, process.platform === 'win32' ? 'go.exe' : 'go');
  execFileSync(
    new ToolchainService(new EnvService()).resolve(ToolchainKind.go),
    ['build', '-o', executable, 'main.go'],
    {
      cwd: directory,
      env: new EnvService().resolveChildEnvironment({
        GOTOOLCHAIN: 'local',
        GOPROXY: 'off',
        GOFLAGS: '',
      }),
      stdio: 'pipe',
    },
  );
  return executable;
}

describe('the toolchain step of pnpm check (D103 item 10)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('with an empty PATH and no override, names each of uv, Python and Go with Toolchain/NotFound and its install hint', () => {
    const emptyDirectory = mkdtempSync(join(tmpdir(), 'stainlex-empty-path-'));
    try {
      vi.stubEnv('PATH', emptyDirectory);
      for (const variable of [
        'STAINLEX_TOOLCHAIN_UV',
        'STAINLEX_TOOLCHAIN_PYTHON',
        'STAINLEX_TOOLCHAIN_GO',
      ]) {
        vi.stubEnv(variable, '');
      }

      const problems = findMissingToolchains(createMachineProbes());

      expect(problems).toEqual([
        'Toolchain/NotFound: uv was not found. Set STAINLEX_TOOLCHAIN_UV to its executable or put it on PATH. Install uv from https://astral.sh/uv.',
        'Toolchain/NotFound: Python was not found. Set STAINLEX_TOOLCHAIN_PYTHON to its executable or put it on PATH. Install it with `uv python install`.',
        'Toolchain/NotFound: Go was not found. Set STAINLEX_TOOLCHAIN_GO to its executable or put it on PATH. Install Go from https://go.dev/dl.',
      ]);
    } finally {
      rmSync(emptyDirectory, { recursive: true, force: true });
    }
  });

  it("names the skeleton's Python version, with uv's install hint, when uv cannot find it", () => {
    const problems = findMissingToolchains(installedProbes({ findPython: () => null }));

    expect(problems).toEqual([
      `Toolchain/NotFound: Python ${PYTHON_VERSION} was not found. Run \`pnpm seed:python\` once, online, to install it.`,
    ]);
    expect(describeMissingPython('3.9')).toBe(
      'Toolchain/NotFound: Python 3.9 was not found. Run `pnpm seed:python` once, online, to install it.',
    );
  });

  it(
    'names a go that is not the pinned Go, reading its version from a stub go',
    () => {
      const stubDirectory = mkdtempSync(join(tmpdir(), 'stainlex-stub-go-'));
      try {
        const stubGo = buildStubGo(stubDirectory, 'go1.26.0');
        vi.stubEnv('STAINLEX_TOOLCHAIN_GO', stubGo);

        const problems = findMissingToolchains(createMachineProbes());

        expect(problems).toContain(
          'Toolchain/NotFound: Go 1.27.3 was not found. The go found is go1.26.0. Install Go 1.27.3 from https://go.dev/dl and put it on PATH, or set STAINLEX_TOOLCHAIN_GO to it.',
        );
      } finally {
        rmSync(stubDirectory, { recursive: true, force: true });
      }
    },
    goColdBuildTimeoutMs,
  );

  it('names the pinned Go when the go on PATH reports another version', () => {
    expect(findMissingToolchains(installedProbes({ readGoVersion: () => 'go1.22.12' }))).toEqual([
      describeWrongGo(pinnedGoVersion, 'go1.22.12'),
    ]);
    expect(pinnedGoVersion).toBe('1.27.3');
  });

  it('reports a missing Deno as an advisory line, never among the missing toolchains', () => {
    const emptyDirectory = mkdtempSync(join(tmpdir(), 'stainlex-empty-path-'));
    try {
      vi.stubEnv('PATH', emptyDirectory);
      vi.stubEnv('STAINLEX_TOOLCHAIN_DENO', '');
      vi.stubEnv('STAINLEX_CACHE_DIR', emptyDirectory);

      const advisories = findAdvisoryToolchains(createMachineProbes(emptyDirectory));

      expect(advisories).toHaveLength(1);
      expect(advisories[0]).toMatch(
        /^Toolchain\/NotFound: Deno was not found\..*`stainlex monitor setup`/u,
      );
      expect(findMissingToolchains(installedProbes())).toEqual([]);
      expect(findAdvisoryToolchains(installedProbes())).toEqual([]);
    } finally {
      rmSync(emptyDirectory, { recursive: true, force: true });
    }
  });

  it('reports nothing when every toolchain is there', () => {
    expect(findMissingToolchains(installedProbes())).toEqual([]);
  });

  it('throws a resolution failure that is not a missing toolchain, rather than reporting it as one', () => {
    const fault = new TypeError('wiring fault');

    expect(() =>
      findMissingToolchains(
        installedProbes({
          resolve: (kind) => {
            if (kind === ToolchainKind.go) {
              throw fault;
            }
            return `/bin/${kind}`;
          },
        }),
      ),
    ).toThrow(fault);
  });
});
