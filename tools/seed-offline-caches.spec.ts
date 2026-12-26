import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { EnvService } from '@stainlex/core';
import {
  denoPins as pins,
  denoRegistryRecordName,
  extractDenoExecutable,
  type IDenoPins,
} from '@stainlex/monitor';
import { computePinnedSetupKey } from '@stainlex/postman';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ISeedCommand } from './interfaces/seed-plan.interface.ts';
import type { IZipFixtureEntry, IZipFixturePatch } from './interfaces/zip-fixture.interface.ts';
import { computeCacheKey, markSeeded, parsePins, requireSeeded } from './lib/seed-cache.mjs';
import { resolveSeededCheckEnvironment } from './lib/seeded-check-environment.mjs';
import {
  computeGoToolchainCacheKey,
  describeGoPlatform,
  listToolchainModules,
  parseModuleGraph,
  planGoSeed,
  renderScratchGoMod,
  requireGoModuleCache,
  requireGoToolchainCache,
  seedCommand as goSeedCommand,
} from './seed-go-modules.mjs';
import {
  computeDenoCacheKey,
  planDenoSeed,
  requireDenoSeed,
  seedCommand as denoSeedCommand,
  seedDeno,
} from './seed-deno.mjs';
import { planPostmanSeed, seedPostman } from './seed-postman-converter.mjs';
import {
  computePythonCacheKey,
  describePrereleaseInterpreter,
  planPythonSeed,
  renderInstallRequirements,
  requirePythonWheelhouse,
  resolvePythonEnvironment,
  resolveUvExecutable,
  seedCommand as pythonSeedCommand,
} from './seed-python-wheelhouse.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

describe('parsePins and computeCacheKey', () => {
  it('skips comments and blank lines, and keeps file order', () => {
    expect(parsePins('# note\n\na==1\r\n  b==2  \n')).toEqual(['a==1', 'b==2']);
  });

  it('is a stable SHA-256 that ignores order and changes with any pin', () => {
    const key = computeCacheKey(['a==1', 'b==2']);
    expect(key).toMatch(/^[0-9a-f]{64}$/u);
    expect(computeCacheKey(['b==2', 'a==1'])).toBe(key);
    expect(computeCacheKey(['a==1', 'b==3'])).not.toBe(key);
  });
});

describe('planPythonSeed', () => {
  const scratch = join(repositoryRoot, '..', 'scratch-py');
  const plan = planPythonSeed(repositoryRoot, scratch, undefined, 'uv 0.10.2');

  it('pins pydantic v1 and v2 separately, downloading each pin on its own', () => {
    const pins = plan.requirementFiles.map((file) => file.content);
    expect(pins.some((pin) => pin.startsWith('pydantic==2.12.5 --hash=sha256:'))).toBe(true);
    expect(pins.some((pin) => pin.startsWith('pydantic==1.10.26 --hash=sha256:'))).toBe(true);
    expect(plan.downloadCommands).toHaveLength(plan.requirementFiles.length * 2);
    expect(plan.downloadCommands.every((step) => step.args.includes('--no-deps'))).toBe(true);
  });

  it('hash-checks every pin and pins pip itself exactly', () => {
    expect(
      plan.requirementFiles.every((file) => /--hash=sha256:[0-9a-f]{64}/u.test(file.content)),
    ).toBe(true);
    expect(plan.downloadCommands.every((step) => step.args.includes('--require-hashes'))).toBe(
      true,
    );
    expect(plan.downloadCommands[0]?.args).toContain('pip==24.3.1');
  });

  it('lists both ABIs and both interpreters, installs them repo-local and downloads on each', () => {
    expect(plan.interpreters).toEqual([
      { version: '3.9', abiTag: 'cp39' },
      { version: '3.14', abiTag: 'cp314' },
    ]);
    const environment = resolvePythonEnvironment(repositoryRoot);
    expect(environment).toEqual({
      UV_PYTHON_INSTALL_DIR: join(repositoryRoot, '.cache/uv-python'),
      UV_PYTHON_PREFERENCE: 'only-managed',
    });
    expect(plan.interpreterDirectory).toBe(environment.UV_PYTHON_INSTALL_DIR);
    expect(plan.interpreterInstallCommand.args).toEqual([
      'python',
      'install',
      '--no-bin',
      '--no-registry',
      '3.9',
      '3.14',
    ]);
    expect(plan.interpreterInstallCommand.env).toEqual(environment);
    for (const version of ['3.9', '3.14']) {
      const downloads = plan.downloadCommands.filter((step) => step.args[3] === version);
      expect(downloads).toHaveLength(plan.requirementFiles.length);
      expect(downloads.map((step) => step.env)).toEqual(downloads.map(() => environment));
    }
  });

  it('downloads into .cache/wheelhouse and installs offline, hash-checked, from it', () => {
    expect(plan.wheelhouseDirectory).toBe(join(repositoryRoot, '.cache/wheelhouse'));
    expect(plan.installFlags).toEqual([
      '--offline',
      '--no-index',
      '--require-hashes',
      '--find-links',
      plan.wheelhouseDirectory,
    ]);
    expect(plan.cacheKey).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('gives a different cache key per platform and per architecture', () => {
    const uvVersion = 'uv 0.10.2';
    const windows = computePythonCacheKey(
      repositoryRoot,
      { platform: 'win32', arch: 'x64' },
      uvVersion,
    );
    const linux = computePythonCacheKey(
      repositoryRoot,
      { platform: 'linux', arch: 'x64' },
      uvVersion,
    );
    const linuxArm = computePythonCacheKey(
      repositoryRoot,
      { platform: 'linux', arch: 'arm64' },
      uvVersion,
    );
    expect(new Set([windows, linux, linuxArm]).size).toBe(3);
    expect(
      computePythonCacheKey(repositoryRoot, { platform: 'linux', arch: 'x64' }, uvVersion),
    ).toBe(linux);
  });

  it('gives a different cache key per uv release, which decides the interpreter builds', () => {
    const host = { platform: 'linux', arch: 'x64' };
    expect(computePythonCacheKey(repositoryRoot, host, 'uv 0.8.3')).not.toBe(
      computePythonCacheKey(repositoryRoot, host, 'uv 0.10.2'),
    );
  });

  it('renders install requirements without the other Pydantic major', () => {
    const v2 = renderInstallRequirements(repositoryRoot, 2);
    const v1 = renderInstallRequirements(repositoryRoot, 1);
    expect(v2).toMatch(/^pydantic==2\.12\.5 /mu);
    expect(v2).not.toMatch(/^pydantic==1\./mu);
    expect(v1).toMatch(/^pydantic==1\.10\.26 /mu);
    expect(v1).not.toMatch(/^pydantic(-core)?==2\./mu);
  });
});

describe('planGoSeed', () => {
  const plan = planGoSeed(repositoryRoot);

  it('renders the pins as a scratch go.mod', () => {
    expect(renderScratchGoMod(['example.com/m@v1.2.3'])).toBe(
      'module stainlex.invalid/seed\n\ngo 1.24.0\n\nrequire (\n\texample.com/m v1.2.3\n)\n',
    );
    expect(plan.scratchGoMod).toContain('\tgithub.com/tidwall/gjson v1.18.0\n');
  });

  it('serves the offline build from a file URL proxy over the repo-local cache', () => {
    const { GOPROXY: proxy, ...rest } = plan.offlineEnv;
    expect(proxy).toMatch(/^file:\/\/\/.+\/\.cache\/gomod\/cache\/download$/u);
    expect(rest).toEqual({
      GOMODCACHE: join(repositoryRoot, '.cache/gomod'),
      GOSUMDB: 'off',
      GOFLAGS: '-mod=mod',
      GOWORK: 'off',
      GOTOOLCHAIN: 'local',
    });
    expect(plan.moduleCacheDirectory).toBe(join(repositoryRoot, '.cache/gomod'));
  });

  it('seeds the 1.22.12 and 1.24.0 toolchain modules of the platform, for the file proxy', () => {
    const platform = describeGoPlatform();
    expect(plan.toolchainModules).toEqual([
      `golang.org/toolchain@v0.0.1-go1.22.12.${platform}`,
      `golang.org/toolchain@v0.0.1-go1.24.0.${platform}`,
    ]);
    expect(listToolchainModules({ platform: 'win32', arch: 'x64' })).toEqual([
      'golang.org/toolchain@v0.0.1-go1.22.12.windows-amd64',
      'golang.org/toolchain@v0.0.1-go1.24.0.windows-amd64',
    ]);
    expect(listToolchainModules({ platform: 'linux', arch: 'arm64' })).toEqual([
      'golang.org/toolchain@v0.0.1-go1.22.12.linux-arm64',
      'golang.org/toolchain@v0.0.1-go1.24.0.linux-arm64',
    ]);
  });

  it('keys the module cache by the pins and the go.mod and go.sum pins of the baselines, on every platform', () => {
    const pins = parsePins(
      readFileSync(join(repositoryRoot, 'tools/seeds/go-modules.txt'), 'utf8'),
    );
    const modulePins = plan.baselines.flatMap((entry) => entry.modulePins);
    expect(plan.cacheKey).toBe(computeCacheKey([...pins, ...modulePins]));
    expect(planGoSeed(repositoryRoot, { platform: 'linux', arch: 'arm64' }).cacheKey).toBe(
      plan.cacheKey,
    );
  });

  it('gives the toolchain modules their own key, different per platform and per architecture', () => {
    const windows = computeGoToolchainCacheKey({ platform: 'win32', arch: 'x64' });
    const linux = computeGoToolchainCacheKey({ platform: 'linux', arch: 'x64' });
    const linuxArm = computeGoToolchainCacheKey({ platform: 'linux', arch: 'arm64' });
    expect(new Set([windows, linux, linuxArm]).size).toBe(3);
    expect(computeGoToolchainCacheKey({ platform: 'linux', arch: 'x64' })).toBe(linux);
    expect(plan.toolchainCacheKey).toBe(computeGoToolchainCacheKey());
    expect(plan.toolchainCacheKey).not.toBe(plan.cacheKey);
  });

  it('seeds the three Go parity baselines from their pinned go.mod and go.sum', () => {
    expect(plan.baselines.map((entry) => entry.baseline.fixture)).toEqual([
      'hypeman-go-0.21.0',
      'onebusaway-go-1.16.0',
      'anthropic-sdk-go-1.31.0',
    ]);
    for (const entry of plan.baselines) {
      expect(entry.modulePins.map((pin) => pin.split(':')[1])).toEqual(['go.mod', 'go.sum']);
    }
  });

  it('lists every module@version of the graph, and skips the main module and go', () => {
    const graph = ['main a@v1', 'a@v1 b@v1.2.0', 'a@v1 go@1.24.0', 'b@v1.2.0 c@v0.1.0'].join('\n');
    expect(parseModuleGraph(graph)).toEqual(['a@v1', 'b@v1.2.0', 'c@v0.1.0']);
  });
});

describe('the Go CLI module seed', () => {
  const cliModules = [
    'github.com/urfave/cli/v3@v3.6.2',
    'github.com/urfave/cli-docs/v3@v3.1.0',
    'github.com/charmbracelet/bubbletea@v1.3.10',
  ];

  it('pins the stainless-api-cli library set and leaves out its hand-only dependencies', () => {
    const pins = parsePins(
      readFileSync(join(repositoryRoot, 'tools/seeds/go-modules.txt'), 'utf8'),
    );
    expect(pins).toEqual(expect.arrayContaining(cliModules));
    expect(pins).toEqual(
      expect.arrayContaining([
        'github.com/charmbracelet/x/term@v0.2.2',
        'github.com/goccy/go-yaml@v1.19.2',
        'github.com/itchyny/json2yaml@v0.1.4',
        'github.com/muesli/reflow@v0.3.0',
      ]),
    );
    expect(pins.some((pin) => /glamour|charmbracelet\/huh|aurora|pkg\/browser/u.test(pin))).toBe(
      false,
    );
  });

  it('resolves urfave/cli/v3 from the seeded module cache with GOFLAGS=-mod=mod GOPROXY=off', async () => {
    requireGoModuleCache(repositoryRoot);
    const { offlineEnv } = planGoSeed(repositoryRoot);
    const scratch = mkdtempSync(join(tmpdir(), 'stainlex-go-cli-seed-'));
    try {
      const requirements = cliModules.map((pin) => `\t${pin.replace('@', ' ')}`).join('\n');
      writeFileSync(
        join(scratch, 'go.mod'),
        `module stainlex.invalid/clicheck\n\ngo 1.25\n\nrequire (\n${requirements}\n)\n`,
      );
      writeFileSync(
        join(scratch, 'main.go'),
        'package main\n\nimport (\n\t_ "github.com/charmbracelet/bubbletea"\n\t_ "github.com/urfave/cli-docs/v3"\n\t_ "github.com/urfave/cli/v3"\n)\n\nfunc main() {}\n',
      );
      const { stdout, stderr } = await promisify(execFile)('go', ['list', '-deps', './...'], {
        cwd: scratch,
        env: new EnvService().resolveChildEnvironment({ ...offlineEnv, GOPROXY: 'off' }),
      });
      expect(stderr).toBe('');
      expect(stdout).toContain('github.com/urfave/cli/v3');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 240_000);
});

describe('an offline miss', () => {
  let cacheDirectory: string;

  beforeEach(() => {
    cacheDirectory = mkdtempSync(join(tmpdir(), 'stainlex-seed-spec-'));
  });

  afterEach(() => {
    rmSync(cacheDirectory, { recursive: true, force: true });
  });

  it('names the seed command when the cache is empty or was seeded for another key', () => {
    expect(() => requireSeeded(cacheDirectory, 'key-a', 'pnpm seed:x')).toThrow(/`pnpm seed:x`/u);
    mkdirSync(cacheDirectory, { recursive: true });
    markSeeded(cacheDirectory, 'key-b');
    expect(() => requireSeeded(cacheDirectory, 'key-a', 'pnpm seed:x')).toThrow(/key-a/u);
  });

  it('passes once the cache holds the key', () => {
    writeFileSync(join(cacheDirectory, 'unrelated'), '');
    markSeeded(cacheDirectory, 'key-a');
    expect(() => requireSeeded(cacheDirectory, 'key-a', 'pnpm seed:x')).not.toThrow();
  });

  it('keeps the module cache valid when only its key is recorded, and names the seed for the toolchains', () => {
    const root = join(cacheDirectory, 'repo');
    mkdirSync(join(root, 'tools/seeds'), { recursive: true });
    writeFileSync(join(root, 'tools/seeds/go-modules.txt'), 'example.com/m@v1.0.0\n');
    const { moduleCacheDirectory, cacheKey, toolchainCacheKey } = planGoSeed(root);
    mkdirSync(moduleCacheDirectory, { recursive: true });
    markSeeded(moduleCacheDirectory, cacheKey);
    expect(() => requireGoModuleCache(root)).not.toThrow();
    expect(() => requireGoToolchainCache(root)).toThrow(goSeedCommand);
    markSeeded(moduleCacheDirectory, toolchainCacheKey, '.seed-key-toolchains');
    expect(() => requireGoToolchainCache(root)).not.toThrow();
  });

  it('is what the Python and Go requirers raise for an unseeded cache', () => {
    const emptyRoot = join(cacheDirectory, 'repo');
    mkdirSync(join(emptyRoot, 'tools/seeds'), { recursive: true });
    writeFileSync(join(emptyRoot, 'tools/seeds/python-wheels.txt'), 'httpx==0.28.1\n');
    writeFileSync(join(emptyRoot, 'tools/seeds/go-modules.txt'), 'example.com/m@v1.0.0\n');
    expect(() => requirePythonWheelhouse(emptyRoot)).toThrow(pythonSeedCommand);
    expect(() => requireGoModuleCache(emptyRoot)).toThrow(goSeedCommand);
  });

  it('names uv with Toolchain/NotFound, not a raw spawn failure, when the uv it resolves is missing', () => {
    vi.stubEnv('STAINLEX_TOOLCHAIN_UV', join(cacheDirectory, 'no-such-uv'));
    try {
      expect(resolveUvExecutable()).toBe(join(cacheDirectory, 'no-such-uv'));
      expect(() => requirePythonWheelhouse(repositoryRoot)).toThrow(
        'Toolchain/NotFound: uv was not found. Set STAINLEX_TOOLCHAIN_UV',
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('resolves the seeded check environment without uv, so an e2e suite loads on a job with no uv (task 1350)', () => {
    vi.stubEnv('STAINLEX_TOOLCHAIN_UV', join(cacheDirectory, 'no-such-uv'));
    try {
      expect(resolveSeededCheckEnvironment(repositoryRoot).UV_FIND_LINKS).toBe(
        join(repositoryRoot, '.cache/wheelhouse'),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('finds a prerelease seeded interpreter by its directory name, and names the fix', () => {
    const interpreterDirectory = join(cacheDirectory, '.cache/uv-python');
    mkdirSync(join(interpreterDirectory, 'cpython-3.9.23-windows-x86_64-none'), {
      recursive: true,
    });
    mkdirSync(join(interpreterDirectory, 'cpython-3.14.0rc1-windows-x86_64-none'));
    expect(describePrereleaseInterpreter(cacheDirectory, '3.9')).toBeNull();
    expect(describePrereleaseInterpreter(cacheDirectory, '3.14')).toBe(
      'the seeded cpython-3.14.0rc1-windows-x86_64-none is a prerelease that Pydantic v2 cannot run on: upgrade uv, then rerun `pnpm seed:python`',
    );
    rmSync(join(interpreterDirectory, 'cpython-3.14.0rc1-windows-x86_64-none'), {
      recursive: true,
    });
    mkdirSync(join(interpreterDirectory, 'cpython-3.14.3-windows-x86_64-none'));
    expect(describePrereleaseInterpreter(cacheDirectory, '3.14')).toBeNull();
  });

  it('names the Python seed while either the wheelhouse or the interpreters are unseeded', () => {
    const root = join(cacheDirectory, 'repo');
    mkdirSync(join(root, 'tools/seeds'), { recursive: true });
    writeFileSync(join(root, 'tools/seeds/python-wheels.txt'), 'httpx==0.28.1\n');
    const { wheelhouseDirectory, interpreterDirectory, cacheKey } = planPythonSeed(root, root);
    mkdirSync(wheelhouseDirectory, { recursive: true });
    markSeeded(wheelhouseDirectory, cacheKey);
    expect(() => requirePythonWheelhouse(root)).toThrow(
      `The offline cache ${interpreterDirectory} is not seeded`,
    );
    expect(() => requirePythonWheelhouse(root)).toThrow(pythonSeedCommand);
    mkdirSync(interpreterDirectory, { recursive: true });
    markSeeded(interpreterDirectory, cacheKey);
    expect(() => requirePythonWheelhouse(root)).not.toThrow();
  });
});

/**
 * Writes a crafted value into a central directory.
 *
 * @param directory - the central directory.
 * @param patch - the change; none leaves the directory as built.
 */
function applyPatch(directory: Buffer, patch?: IZipFixturePatch): void {
  if (patch?.bytes === 4) {
    directory.writeUInt32LE(patch.value, patch.offset);
  } else if (patch?.bytes === 2) {
    directory.writeUInt16LE(patch.value, patch.offset);
  }
}

describe('the Postman converter seed', () => {
  /** A pinned directory holding the two files, with the given lock. */
  function writePinned(lock: string): string {
    const pinned = mkdtempSync(join(tmpdir(), 'stainlex-seed-postman-pinned-'));
    writeFileSync(join(pinned, 'package.json'), '{"name":"converter"}');
    writeFileSync(join(pinned, 'package-lock.json'), lock);
    return pinned;
  }

  it('keys the cache by the lock', () => {
    const pinned = writePinned('{"lockfileVersion":3}');
    const relocked = writePinned('{"lockfileVersion":3,"packages":{}}');
    try {
      const key = computePinnedSetupKey(pinned);
      expect(key).toBe(createHash('sha256').update('{"lockfileVersion":3}').digest('hex'));
      expect(planPostmanSeed(repositoryRoot, pinned).cacheKey).toBe(key);
      expect(computePinnedSetupKey(relocked)).not.toBe(key);
    } finally {
      rmSync(pinned, { recursive: true, force: true });
      rmSync(relocked, { recursive: true, force: true });
    }
  });

  it('plans npm ci from the lock into .cache/postman-converter', () => {
    const plan = planPostmanSeed(repositoryRoot);
    expect(plan.converterDirectory).toBe(join(repositoryRoot, '.cache/postman-converter'));
    expect(plan.installCommand.args).toEqual([
      'ci',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--omit=dev',
      '--update-notifier=false',
    ]);
    expect(plan.installCommand.cwd).toBe(plan.converterDirectory);
  });

  it('copies the pinned files, installs, then writes the lock hash as the marker without a newline', () => {
    const root = mkdtempSync(join(tmpdir(), 'stainlex-seed-postman-spec-'));
    const pinned = writePinned('{"lockfileVersion":3}');
    try {
      const ran: ISeedCommand[] = [];
      const key = seedPostman(root, (step) => ran.push(step), pinned);
      const directory = join(root, '.cache/postman-converter');
      expect(ran).toHaveLength(1);
      expect(readFileSync(join(directory, 'package-lock.json'), 'utf8')).toBe(
        '{"lockfileVersion":3}',
      );
      expect(readFileSync(join(directory, '.seed-key'), 'utf8')).toBe(key);
      expect(key).toBe(computePinnedSetupKey(pinned));
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(pinned, { recursive: true, force: true });
    }
  });

  it('leaves no marker when the install fails', () => {
    const root = mkdtempSync(join(tmpdir(), 'stainlex-seed-postman-spec-'));
    const pinned = writePinned('{"lockfileVersion":3}');
    try {
      expect(() =>
        seedPostman(
          root,
          () => {
            throw new Error('npm ci failed');
          },
          pinned,
        ),
      ).toThrow('npm ci failed');
      expect(existsSync(join(root, '.cache/postman-converter/.seed-key'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(pinned, { recursive: true, force: true });
    }
  });
});

describe('the Deno seed', () => {
  const windows = { platform: 'win32', arch: 'x64' };

  it('keys the seed on the version, the zip hash, the libraries and the lock', () => {
    const key = computeDenoCacheKey(windows);
    expect(key).toMatch(/^[0-9a-f]{64}$/u);
    expect(planDenoSeed(repositoryRoot, windows).cacheKey).toBe(key);
    const [firstPackage] = Object.keys(pins.lock.npm);
    const relocked = {
      ...pins,
      lock: {
        ...pins.lock,
        npm: { ...pins.lock.npm, [firstPackage ?? '']: { integrity: 'sha512-other' } },
      },
    };
    expect(computeDenoCacheKey(windows, relocked)).not.toBe(key);
    expect(computeDenoCacheKey(windows, { ...pins, version: '2.9.9' })).not.toBe(key);
    expect(computeDenoCacheKey(windows, { ...pins, libraries: pins.libraries.slice(1) })).not.toBe(
      key,
    );
    expect(pins.version).toBe('2.9.8');
    expect(pins.libraries.map((library) => library.specifier)).toEqual([
      'npm:chai@4.3.8',
      'npm:moment@2.29.4',
      'npm:underscore@1.13.6',
      'npm:crypto-js@4.2.0',
    ]);
    expect(computeDenoCacheKey({ platform: 'linux', arch: 'x64' })).not.toBe(key);
    expect(() => computeDenoCacheKey({ platform: 'linux', arch: 'arm64' })).toThrow(
      /not pinned for linux-arm64/u,
    );
  });

  it('plans the pinned zip, the binary under .cache/deno and the DENO_DIR the variable names', () => {
    const plan = planDenoSeed(repositoryRoot, windows, '.cache/deno-dir');
    expect(plan.archiveUrl).toBe(
      'https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-pc-windows-msvc.zip',
    );
    expect(plan.archiveSha256).toBe(
      'cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf',
    );
    expect(plan.executablePath).toBe(join(repositoryRoot, '.cache/deno/deno.exe'));
    expect(plan.denoDirectory).toBe(join(repositoryRoot, '.cache/deno-dir'));
    expect(planDenoSeed(repositoryRoot, { platform: 'linux', arch: 'x64' }).executablePath).toBe(
      join(repositoryRoot, '.cache/deno/deno'),
    );
  });

  it('fails offline with the seed command named', () => {
    const root = mkdtempSync(join(tmpdir(), 'stainlex-seed-deno-spec-'));
    try {
      expect(() => requireDenoSeed(root, windows)).toThrow(denoSeedCommand);
      expect(denoSeedCommand).toBe('pnpm seed:deno');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a binary whose hash differs, installing nothing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'stainlex-seed-deno-spec-'));
    try {
      const tampered = Buffer.from('not the pinned zip');
      const actual = createHash('sha256').update(tampered).digest('hex');
      await expect(seedDeno(root, () => Promise.resolve(tampered), windows)).rejects.toThrow(
        `has SHA-256 ${actual}, not the pinned ${pins.platforms[0]?.sha256 ?? ''}`,
      );
      expect(() => readFileSync(join(root, '.cache/deno/deno.exe'))).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  describe('extractDenoExecutable', () => {
    const content = Buffer.from('the deno executable bytes '.repeat(40));

    /**
     * Builds a zip in memory: local headers, then a central directory, then the end record.
     *
     * @param entries - each entry's name, bytes and whether it is deflated.
     * @param patch - changes the first central entry's field at an offset to a value, as a crafted archive.
     * @returns the zip.
     */
    function buildZip(entries: IZipFixtureEntry[], patch?: IZipFixturePatch): Buffer {
      const locals: Buffer[] = [];
      const centrals: Buffer[] = [];
      let position = 0;
      for (const entry of entries) {
        const packed = entry.deflate ? deflateRawSync(entry.data) : entry.data;
        const name = Buffer.from(entry.name);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(entry.deflate ? 8 : 0, 8);
        local.writeUInt16LE(name.length, 26);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(entry.deflate ? 8 : 0, 10);
        central.writeUInt32LE(crc32(entry.data), 16);
        central.writeUInt32LE(packed.length, 20);
        central.writeUInt32LE(entry.data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(position, 42);
        locals.push(local, name, packed);
        centrals.push(central, name);
        position += 30 + name.length + packed.length;
      }
      const directory = Buffer.concat(centrals);
      applyPatch(directory, patch);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(entries.length, 8);
      end.writeUInt16LE(entries.length, 10);
      end.writeUInt32LE(directory.length, 12);
      end.writeUInt32LE(position, 16);
      return Buffer.concat([...locals, directory, end]);
    }

    it('extracts the single deno entry from a stored zip', () => {
      const zip = buildZip([{ name: 'deno.exe', data: content, deflate: false }]);
      expect(Buffer.from(extractDenoExecutable(zip)).equals(content)).toBe(true);
    });

    it('extracts a deflated entry and checks its CRC', () => {
      const zip = buildZip([{ name: 'deno', data: content, deflate: true }]);
      expect(Buffer.from(extractDenoExecutable(zip)).equals(content)).toBe(true);
      const wrongCrc = buildZip([{ name: 'deno', data: content, deflate: true }], {
        offset: 16,
        bytes: 4,
        value: 1,
      });
      expect(() => extractDenoExecutable(wrongCrc)).toThrow(/declared size and CRC-32/u);
    });

    it('refuses a zip with a second entry', () => {
      const zip = buildZip([
        { name: 'deno', data: content, deflate: false },
        { name: 'extra', data: content, deflate: false },
      ]);
      expect(() => extractDenoExecutable(zip)).toThrow(/exactly one entry/u);
    });

    it('refuses an entry not named deno', () => {
      const zip = buildZip([{ name: '../evil', data: content, deflate: false }]);
      expect(() => extractDenoExecutable(zip)).toThrow(/not deno or deno\.exe/u);
    });

    it('refuses a size that overruns the archive', () => {
      const zip = buildZip([{ name: 'deno', data: content, deflate: false }], {
        offset: 20,
        bytes: 4,
        value: 0x7fffffff,
      });
      expect(() => extractDenoExecutable(zip)).toThrow(/larger than the archive/u);
    });

    it('refuses a Zip64 entry', () => {
      const zip = buildZip([{ name: 'deno', data: content, deflate: false }], {
        offset: 24,
        bytes: 4,
        value: 0xffffffff,
      });
      expect(() => extractDenoExecutable(zip)).toThrow(/encrypted or Zip64/u);
    });

    it('refuses an encrypted entry and an unknown method', () => {
      const encrypted = buildZip([{ name: 'deno', data: content, deflate: false }], {
        offset: 8,
        bytes: 2,
        value: 1,
      });
      expect(() => extractDenoExecutable(encrypted)).toThrow(/encrypted or Zip64/u);
      const unknown = buildZip([{ name: 'deno', data: content, deflate: false }], {
        offset: 10,
        bytes: 2,
        value: 12,
      });
      expect(() => extractDenoExecutable(unknown)).toThrow(/zip method 12/u);
    });

    describe('seedDeno markers', () => {
      let root: string;
      let zip: Buffer;
      let crafted: IDenoPins;
      const noCache = (): void => undefined;

      beforeEach(() => {
        zip = buildZip([{ name: 'deno.exe', data: content, deflate: false }]);
        root = mkdtempSync(join(tmpdir(), 'stainlex-seed-deno-spec-'));
        vi.stubEnv('STAINLEX_DENO_DIR', '.cache/deno-dir');
        vi.stubEnv('NPM_CONFIG_REGISTRY', '');
        crafted = {
          ...pins,
          platforms: pins.platforms.map((entry) => ({
            ...entry,
            sha256: createHash('sha256').update(zip).digest('hex'),
          })),
        };
      });

      afterEach(() => {
        vi.unstubAllEnvs();
        rmSync(root, { recursive: true, force: true });
      });

      it('clears the DENO_DIR marker before re-seeding', async () => {
        const plan = planDenoSeed(root, windows, '.cache/deno-dir', crafted);
        mkdirSync(plan.denoDirectory, { recursive: true });
        markSeeded(plan.denoDirectory, plan.cacheKey);
        await expect(
          seedDeno(root, () => Promise.resolve(Buffer.from('tampered')), windows, noCache, crafted),
        ).rejects.toThrow(/not the pinned/u);
        expect(() => readFileSync(join(plan.denoDirectory, '.seed-key'))).toThrow();
      });

      it('caches frozen against the pinned lock with the update check off', async () => {
        const steps: ISeedCommand[] = [];
        const locks: string[] = [];
        await seedDeno(
          root,
          () => Promise.resolve(zip),
          windows,
          (step: ISeedCommand) => {
            steps.push(step);
            locks.push(readFileSync(join(step.cwd, 'deno.lock'), 'utf8'));
          },
          crafted,
        );
        expect(steps).toHaveLength(1);
        expect(steps[0]?.args).toContain('--frozen');
        expect(steps[0]?.env?.DENO_NO_UPDATE_CHECK).toBe('1');
        expect(JSON.parse(locks[0] ?? '')).toEqual(pins.lock);
        const plan = planDenoSeed(root, windows, '.cache/deno-dir', crafted);
        expect(readFileSync(join(plan.denoDirectory, '.seed-key'), 'utf8').trim()).toBe(
          plan.cacheKey,
        );
        expect(steps[0]?.env?.NPM_CONFIG_REGISTRY).toBe('https://registry.npmjs.org/');
        expect(readFileSync(join(plan.denoDirectory, denoRegistryRecordName), 'utf8')).toBe(
          'https://registry.npmjs.org/',
        );
      });

      it('caches against NPM_CONFIG_REGISTRY and records it in DENO_DIR, as setup does', async () => {
        vi.stubEnv('NPM_CONFIG_REGISTRY', 'http://127.0.0.1:4874/mirror');
        const steps: ISeedCommand[] = [];
        const record = (step: ISeedCommand): void => void steps.push(step);
        await seedDeno(root, () => Promise.resolve(zip), windows, record, crafted);
        const plan = planDenoSeed(root, windows, '.cache/deno-dir', crafted);
        expect(steps[0]?.env?.NPM_CONFIG_REGISTRY).toBe('http://127.0.0.1:4874/mirror/');
        expect(readFileSync(join(plan.denoDirectory, denoRegistryRecordName), 'utf8')).toBe(
          'http://127.0.0.1:4874/mirror/',
        );
      });

      it('refuses a registry that is not a URL before downloading', async () => {
        vi.stubEnv('NPM_CONFIG_REGISTRY', 'localhost:4873');
        const downloads: string[] = [];
        const download = (url: string): Promise<Buffer> => {
          downloads.push(url);
          return Promise.resolve(zip);
        };
        await expect(seedDeno(root, download, windows, noCache, crafted)).rejects.toThrow(
          'NPM_CONFIG_REGISTRY "localhost:4873" is not an http or https URL; nothing was fetched.',
        );
        expect(downloads).toEqual([]);
      });

      it('fetches with the credentials of the mirror but records it without them', async () => {
        vi.stubEnv('NPM_CONFIG_REGISTRY', 'http://user:secret@127.0.0.1:4874/mirror/');
        const steps: ISeedCommand[] = [];
        const record = (step: ISeedCommand): void => void steps.push(step);
        await seedDeno(root, () => Promise.resolve(zip), windows, record, crafted);
        const plan = planDenoSeed(root, windows, '.cache/deno-dir', crafted);
        expect(steps[0]?.env?.NPM_CONFIG_REGISTRY).toBe(
          'http://user:secret@127.0.0.1:4874/mirror/',
        );
        expect(readFileSync(join(plan.denoDirectory, denoRegistryRecordName), 'utf8')).toBe(
          'http://127.0.0.1:4874/mirror/',
        );
      });
    });
  });
});
