import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { pythonBaselineCheckCommands, resolveToolInvocation } from '@stainlex/surface';
import { denoCacheLayout, denoPins } from '@stainlex/monitor';
import { ToolchainKind } from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  externalToolchains,
  toolchainModulesVariable,
} from '../constants/external-toolchains.constant.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import { EnvService } from './env.service.js';
import { ToolchainService } from './toolchain.service.js';

const suffix = process.platform === 'win32' ? '.exe' : '';
const pathKinds = [
  ToolchainKind.python,
  ToolchainKind.uv,
  ToolchainKind.go,
  ToolchainKind.deno,
] as const;
const externalKinds = [...pathKinds, ToolchainKind.pyright] as const;
/** Writes an executable file and returns its path. */
function writeExecutable(directory: string, name: string): string {
  const path = join(directory, `${name}${suffix}`);
  writeFileSync(path, '#!/bin/sh\n');
  chmodSync(path, 0o755);
  return path;
}

describe('ToolchainService', () => {
  let binDirectory = '';
  // A checkout that holds no seeded Deno, so a machine that has seeded one never changes a result.
  const toolchainService = new ToolchainService(
    new EnvService(),
    join(tmpdir(), 'stainlex-no-seed'),
  );

  beforeEach(() => {
    binDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-'));
    for (const toolchain of Object.values(externalToolchains)) {
      vi.stubEnv(toolchain.environmentVariable, '');
    }
    vi.stubEnv('PATH', binDirectory);
    vi.stubEnv('Path', binDirectory);
    vi.stubEnv('STAINLEX_CACHE_DIR', join(binDirectory, 'no-setup-cache'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(binDirectory, { recursive: true, force: true });
  });

  it('resolves nodePackage to the running Node without touching PATH', () => {
    vi.stubEnv('PATH', '');
    vi.stubEnv('Path', '');

    expect(toolchainService.resolve(ToolchainKind.nodePackage)).toBe(process.execPath);
  });

  it('names the node_modules directory STAINLEX_TOOLCHAIN_NODE_MODULES names, absolute, and null when unset (M6 task 596)', () => {
    vi.stubEnv(toolchainModulesVariable, '');
    expect(toolchainService.resolveModulesDirectory()).toBeNull();

    vi.stubEnv(toolchainModulesVariable, join(binDirectory, 'node_modules'));
    expect(toolchainService.resolveModulesDirectory()).toBe(join(binDirectory, 'node_modules'));
  });

  it.each(pathKinds)('resolves %s to its first match on PATH', (kind) => {
    const expected = writeExecutable(binDirectory, kind === ToolchainKind.python ? 'python' : kind);

    expect(toolchainService.resolve(kind)).toBe(expected);
  });

  it.runIf(process.platform === 'win32').each([
    ['npm', '%dp0%\\node_modules\\pnpm\\bin\\pnpm.mjs', '"%dp0%\\node.exe"'],
    ['Corepack', '%~dp0\\node_modules\\corepack\\dist\\pnpm.js', '"%~dp0\\node.exe"'],
  ])(
    'resolves pnpm to the script of the command file %s installs on Windows, never to the file (M20 task 1553)',
    (_installer, reference, node) => {
      const script = join(binDirectory, ...reference.split('\\').slice(1));
      mkdirSync(dirname(script), { recursive: true });
      writeFileSync(script, 'run();\n');
      writeFileSync(
        join(binDirectory, 'pnpm.cmd'),
        `@ECHO off\r\nIF EXIST ${node} (\r\n  ${node}  "${reference}" %*\r\n)\r\n`,
      );

      expect(toolchainService.resolve(ToolchainKind.pnpm)).toBe(script);
      expect(() => toolchainService.resolve(ToolchainKind.yarn)).toThrow(
        ToolchainNotFoundException,
      );
    },
  );

  it('never resolves pyright from PATH (M18 task 1357)', () => {
    writeExecutable(binDirectory, 'pyright');

    expect(() => toolchainService.resolve(ToolchainKind.pyright)).toThrow(
      ToolchainNotFoundException,
    );
  });

  it('the environment variable wins over PATH', () => {
    writeExecutable(binDirectory, 'uv');
    const overrideDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-override-'));
    try {
      const override = writeExecutable(overrideDirectory, 'custom-uv');
      vi.stubEnv('STAINLEX_TOOLCHAIN_UV', override);

      expect(toolchainService.resolve(ToolchainKind.uv)).toBe(override);
    } finally {
      rmSync(overrideDirectory, { recursive: true, force: true });
    }
  });

  it.each(externalKinds)(
    'a missing %s is a Toolchain/NotFound exception with an install hint, never ENOENT',
    (kind) => {
      const resolveMissing = (): string => toolchainService.resolve(kind);

      expect(resolveMissing).toThrow(ToolchainNotFoundException);
      expect(resolveMissing).toThrow(externalToolchains[kind].environmentVariable);
      expect(resolveMissing).toThrow(externalToolchains[kind].installHint);
      expect(resolveMissing).not.toThrow('ENOENT');
    },
  );

  it('names pyright, its variable and where to get it when it is missing (M5 task 427)', () => {
    expect(() => toolchainService.resolve(ToolchainKind.pyright)).toThrow(
      'pyright was not found. Set STAINLEX_TOOLCHAIN_PYRIGHT to its executable. Install it from npm (the `pyright` package) and set STAINLEX_TOOLCHAIN_PYRIGHT to its `index.js`, which runs on Node.',
    );
  });

  it('raises the toolchain error, not a spawn, for the Python baseline check when pyright is not seeded', () => {
    expect(() =>
      pythonBaselineCheckCommands.map((command) =>
        resolveToolInvocation(toolchainService, command),
      ),
    ).toThrow(ToolchainNotFoundException);
  });

  it('resolves pyright to the Node script the variable names, as the npm package installs it', () => {
    const entry = join(binDirectory, 'index.js');
    writeFileSync(entry, '#!/usr/bin/env node\n');
    chmodSync(entry, 0o755);
    vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', entry);

    expect(toolchainService.resolve(ToolchainKind.pyright)).toBe(entry);
  });

  it('a set variable that names nothing is reported even when PATH has the tool', () => {
    writeExecutable(binDirectory, 'go');
    vi.stubEnv('STAINLEX_TOOLCHAIN_GO', join(binDirectory, 'no-such-go'));

    expect(() => toolchainService.resolve(ToolchainKind.go)).toThrow(ToolchainNotFoundException);
  });

  it('resolves deno from STAINLEX_TOOLCHAIN_DENO before PATH', () => {
    writeExecutable(binDirectory, 'deno');
    const overrideDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-deno-'));
    try {
      const override = writeExecutable(overrideDirectory, 'custom-deno');
      vi.stubEnv('STAINLEX_TOOLCHAIN_DENO', override);

      expect(toolchainService.resolve(ToolchainKind.deno)).toBe(override);
    } finally {
      rmSync(overrideDirectory, { recursive: true, force: true });
    }
  });

  it('finds the seeded Deno with no PATH entry', () => {
    const repositoryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-seed-'));
    try {
      const seedDirectory = join(repositoryDirectory, denoCacheLayout.seedDirectory);
      mkdirSync(seedDirectory, { recursive: true });
      const seededDeno = writeExecutable(seedDirectory, denoCacheLayout.executableName);

      const seededToolchain = new ToolchainService(new EnvService(), repositoryDirectory);

      expect(seededToolchain.resolve(ToolchainKind.deno)).toBe(seededDeno);
    } finally {
      rmSync(repositoryDirectory, { recursive: true, force: true });
    }
  });

  it('names the seed command when Deno is missing', () => {
    expect(() => toolchainService.resolve(ToolchainKind.deno)).toThrow('pnpm seed:deno');
    expect(() => toolchainService.resolve(ToolchainKind.deno)).toThrow('https://deno.com');
    expect(() => toolchainService.resolve(ToolchainKind.deno)).toThrow('stainlex monitor setup');
  });

  it('resolves deno from the setup cache before PATH', () => {
    writeExecutable(binDirectory, 'deno');
    const cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-cache-'));
    try {
      const hostDirectory = join(
        cacheDirectory,
        denoCacheLayout.toolDirectory,
        denoPins.version,
        `${process.platform}-${process.arch}`,
      );
      mkdirSync(hostDirectory, { recursive: true });
      const setupDeno = writeExecutable(hostDirectory, denoCacheLayout.executableName);
      vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);

      expect(toolchainService.resolve(ToolchainKind.deno)).toBe(setupDeno);
    } finally {
      rmSync(cacheDirectory, { recursive: true, force: true });
    }
  });

  it('resolves deno from STAINLEX_TOOLCHAIN_DENO before the setup cache', () => {
    const cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-cache-'));
    try {
      const hostDirectory = join(
        cacheDirectory,
        denoCacheLayout.toolDirectory,
        denoPins.version,
        `${process.platform}-${process.arch}`,
      );
      mkdirSync(hostDirectory, { recursive: true });
      writeExecutable(hostDirectory, denoCacheLayout.executableName);
      const override = writeExecutable(binDirectory, 'custom-deno');
      vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
      vi.stubEnv('STAINLEX_TOOLCHAIN_DENO', override);

      expect(toolchainService.resolve(ToolchainKind.deno)).toBe(override);
    } finally {
      rmSync(cacheDirectory, { recursive: true, force: true });
    }
  });

  it('bundles the Lambda layer with the Deno setup fetched for linux-x64', () => {
    const cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-toolchain-cache-'));
    try {
      const hostDirectory = join(
        cacheDirectory,
        denoCacheLayout.toolDirectory,
        denoPins.version,
        `${process.platform}-${process.arch}`,
      );
      mkdirSync(hostDirectory, { recursive: true });
      writeExecutable(hostDirectory, denoCacheLayout.executableName);
      vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
      const layerToolchain = toolchainService.createLambdaLayerToolchain();

      expect(layerToolchain.resolve(ToolchainKind.deno)).toBe(
        join(
          cacheDirectory,
          denoCacheLayout.toolDirectory,
          denoPins.version,
          'linux-x64',
          denoCacheLayout.executableName,
        ),
      );
      expect(layerToolchain.resolve(ToolchainKind.nodePackage)).toBe(process.execPath);
    } finally {
      rmSync(cacheDirectory, { recursive: true, force: true });
    }
  });

  it('takes the Lambda layer Deno from STAINLEX_TOOLCHAIN_DENO when it is set', () => {
    const override = writeExecutable(binDirectory, 'custom-deno');
    vi.stubEnv('STAINLEX_TOOLCHAIN_DENO', override);

    expect(toolchainService.createLambdaLayerToolchain().resolve(ToolchainKind.deno)).toBe(
      override,
    );
  });

  it('names stainlex monitor setup when Deno is missing', () => {
    expect(() => toolchainService.resolve(ToolchainKind.deno)).toThrow(
      /Deno was not found\. Set STAINLEX_TOOLCHAIN_DENO.*`stainlex monitor setup`/u,
    );
  });

  it('ignores a relative PATH entry', () => {
    vi.stubEnv('PATH', ['.', binDirectory].join(delimiter));
    vi.stubEnv('Path', ['.', binDirectory].join(delimiter));

    expect(() => toolchainService.resolve(ToolchainKind.go)).toThrow(ToolchainNotFoundException);
  });

  it('resolves npm to the CLI script of the Node distribution that runs stainlex, never a .cmd', () => {
    vi.stubEnv('PATH', '');
    vi.stubEnv('Path', '');

    const script = toolchainService.resolve(ToolchainKind.npm);

    expect(script.replaceAll('\\', '/')).toMatch(/\/node_modules\/npm\/bin\/npm-cli\.js$/);
  });

  it('STAINLEX_TOOLCHAIN_NPM names the npm script, and one that names nothing is Toolchain/NotFound', () => {
    const script = join(binDirectory, 'npm-cli.js');
    writeFileSync(script, '// npm\n');
    vi.stubEnv('STAINLEX_TOOLCHAIN_NPM', script);

    expect(toolchainService.resolve(ToolchainKind.npm)).toBe(script);

    vi.stubEnv('STAINLEX_TOOLCHAIN_NPM', join(binDirectory, 'no-such-npm-cli.js'));

    expect(() => toolchainService.resolve(ToolchainKind.npm)).toThrow(
      externalToolchains.npm.environmentVariable,
    );
  });

  it('skips the System32 WSL launcher on PATH and finds the next bash, or reports none', () => {
    const systemDirectory = join(binDirectory, 'Windows', 'System32');
    mkdirSync(systemDirectory, { recursive: true });
    writeExecutable(systemDirectory, 'bash');
    const gitDirectory = join(binDirectory, 'Git', 'usr', 'bin');
    mkdirSync(gitDirectory, { recursive: true });
    const gitBash = writeExecutable(gitDirectory, 'bash');
    vi.stubEnv('PATH', [systemDirectory, gitDirectory].join(delimiter));
    vi.stubEnv('Path', [systemDirectory, gitDirectory].join(delimiter));

    expect(toolchainService.resolve(ToolchainKind.bash)).toBe(gitBash);

    vi.stubEnv('PATH', systemDirectory);
    vi.stubEnv('Path', systemDirectory);
    const resolveMissing = (): string => toolchainService.resolve(ToolchainKind.bash);

    expect(resolveMissing).toThrow(ToolchainNotFoundException);
    expect(resolveMissing).toThrow(externalToolchains.bash.environmentVariable);
  });

  it("finds Git for Windows' bash beside the git on PATH when no other bash is there", () => {
    const systemDirectory = join(binDirectory, 'Windows', 'System32');
    mkdirSync(systemDirectory, { recursive: true });
    writeExecutable(systemDirectory, 'bash');
    const gitCommandDirectory = join(binDirectory, 'Git', 'cmd');
    mkdirSync(gitCommandDirectory, { recursive: true });
    writeExecutable(gitCommandDirectory, 'git');
    const gitBinDirectory = join(binDirectory, 'Git', 'bin');
    mkdirSync(gitBinDirectory, { recursive: true });
    const gitBash = writeExecutable(gitBinDirectory, 'bash');
    vi.stubEnv('PATH', [systemDirectory, gitCommandDirectory].join(delimiter));
    vi.stubEnv('Path', [systemDirectory, gitCommandDirectory].join(delimiter));

    expect(toolchainService.resolve(ToolchainKind.bash)).toBe(gitBash);
  });

  it('STAINLEX_TOOLCHAIN_BASH wins, even when it names the System32 launcher', () => {
    const systemDirectory = join(binDirectory, 'Windows', 'System32');
    mkdirSync(systemDirectory, { recursive: true });
    const launcher = writeExecutable(systemDirectory, 'bash');
    vi.stubEnv('STAINLEX_TOOLCHAIN_BASH', launcher);

    expect(toolchainService.resolve(ToolchainKind.bash)).toBe(launcher);
  });

  it('skips a Microsoft Store alias stub and finds the next real python', () => {
    const storeDirectory = join(binDirectory, 'Microsoft', 'WindowsApps');
    mkdirSync(storeDirectory, { recursive: true });
    writeExecutable(storeDirectory, 'python3');
    writeExecutable(storeDirectory, 'python');
    const emptyDirectory = join(binDirectory, 'empty');
    mkdirSync(emptyDirectory);
    writeFileSync(join(emptyDirectory, `python${suffix}`), '');
    chmodSync(join(emptyDirectory, `python${suffix}`), 0o755);
    const realDirectory = join(binDirectory, 'real');
    mkdirSync(realDirectory);
    const real = writeExecutable(realDirectory, 'python');
    const searched = [storeDirectory, emptyDirectory];
    vi.stubEnv('PATH', [...searched, realDirectory].join(delimiter));
    vi.stubEnv('Path', [...searched, realDirectory].join(delimiter));

    expect(toolchainService.resolve(ToolchainKind.python)).toBe(real);

    vi.stubEnv('PATH', searched.join(delimiter));
    vi.stubEnv('Path', searched.join(delimiter));

    expect(() => toolchainService.resolve(ToolchainKind.python)).toThrow(
      ToolchainNotFoundException,
    );
  });
});
