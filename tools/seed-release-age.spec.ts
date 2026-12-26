import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EnvService } from '@stainlex/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { IFakeNpmVersion } from '../test/support/interfaces/i-registry-fakes.ts';
import {
  listUndatedMetadata,
  openSeed,
  readSeedCutoff,
  resolveFrozenCacheEnvironment,
  resolveReleaseAgeEnvironment,
} from './lib/seed-release-age.mjs';

/**
 * Real pnpm, a registry on this machine and packages that exist nowhere else (R86). Nothing here reaches npm.
 */

const checkScript = fileURLToPath(new URL('check-seeded-metadata.mjs', import.meta.url));

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

/** Today, and the day the cache was seeded: a week ago. */
const today = new Date();
const seedDay = new Date(today.getTime() - 7 * dayMs);

/** The invented package: a version from long before the seed, and one published an hour before it. */
const packageName = 'stainlex-spec-package';
const publishTimes: Readonly<Record<string, string>> = {
  '1.0.0': new Date(seedDay.getTime() - 60 * dayMs).toISOString(),
  '1.1.0': new Date(seedDay.getTime() - hourMs).toISOString(),
};

/** How long one test may take: several runs of pnpm, on a busy machine. */
const pnpmTimeoutMs = 240_000;

/** How a run of pnpm ended. */
interface IPnpmRun {
  readonly isPassed: boolean;
  readonly output: string;
}

describe('the release age of a seeded pnpm cache (R86)', () => {
  let packages: string;
  let root: string;
  let registry: Server;
  let origin: string;
  /** The environment as CI sets it: a store and a cache directory of the test's own. */
  let environment: Record<string, string | undefined>;
  let cacheDirectory: string;

  beforeAll(async () => {
    packages = mkdtempSync(join(tmpdir(), 'stainlex-release-age-registry-'));
    const tarballs = new Map(
      Object.keys(publishTimes).map((version) => [version, packTarball(version)]),
    );
    registry = createServer((request, response) => {
      const path = decodeURIComponent(request.url ?? '');
      const version = /-(\d+\.\d+\.\d+)\.tgz$/u.exec(path)?.[1];
      if (version !== undefined) {
        response.end(tarballs.get(version));
      } else if (path === `/${packageName}`) {
        // As npm does: the publish times only in the full form.
        const isShort = request.headers.accept?.includes('application/vnd.npm.install-v1') === true;
        const form = isShort ? 'application/vnd.npm.install-v1+json' : 'application/json';
        response.setHeader('content-type', form);
        response.end(JSON.stringify(buildMetadata(tarballs, isShort)));
      } else {
        response.statusCode = 404;
        response.end('{}');
      }
    });
    await new Promise<void>((resolve) => {
      registry.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${String((registry.address() as AddressInfo).port)}`;
  });

  afterAll(() => {
    registry.close();
    rmSync(packages, { recursive: true, force: true });
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-release-age-'));
    cacheDirectory = join(root, 'cache');
    const inherited = Object.entries(new EnvService().resolveProcessEnvironment()).filter(
      ([name]) => !/^(?:npm|pnpm)_config_/iu.test(name),
    );
    environment = {
      ...Object.fromEntries(inherited),
      pnpm_config_registry: `${origin}/`,
      pnpm_config_store_dir: join(root, 'store'),
      pnpm_config_cache_dir: cacheDirectory,
    };
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** Packs one version of the package. */
  function packTarball(version: string): Buffer {
    const directory = join(packages, version);
    mkdirSync(join(directory, 'package'), { recursive: true });
    writeFileSync(
      join(directory, 'package/package.json'),
      JSON.stringify({ name: packageName, version }),
    );
    const packed = spawnSync('tar', ['-czf', 'package.tgz', 'package'], { cwd: directory });
    expect(packed.status).toBe(0);
    return readFileSync(join(directory, 'package.tgz'));
  }

  /** Builds the registry's answer for the package, with its publish times only in the full form. */
  function buildMetadata(tarballs: ReadonlyMap<string, Buffer>, isShort: boolean): object {
    const versions = Object.fromEntries(
      [...tarballs].map(([version, tarball]) => [
        version,
        {
          name: packageName,
          version,
          dist: {
            tarball: `${origin}/${packageName}/-/${packageName}-${version}.tgz`,
            integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`,
          },
        },
      ]),
    );
    const modified = publishTimes['1.1.0'];
    return {
      name: packageName,
      'dist-tags': { latest: '1.1.0' },
      versions,
      ...(isShort ? { modified } : { time: { ...publishTimes, modified } }),
    };
  }

  /** Creates a project that depends on the package, by default on any 1.x. */
  function createProject(name: string, range = '^1.0.0'): string {
    const directory = join(root, name);
    mkdirSync(directory);
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({ name, private: true, dependencies: { [packageName]: range } }),
    );
    return directory;
  }

  /** Runs `pnpm install` in a project. */
  async function install(
    directory: string,
    variables: Readonly<Record<string, string>>,
    args: readonly string[] = [],
  ): Promise<IPnpmRun> {
    return new Promise((resolve) => {
      execFile(
        'pnpm',
        ['install', '--ignore-workspace', ...args],
        {
          cwd: directory,
          env: { ...environment, ...variables },
          shell: process.platform === 'win32',
        },
        (error, stdout, stderr) => {
          resolve({ isPassed: error === null, output: `${stdout}${stderr}` });
        },
      );
    });
  }

  /** Reads the version a project got. */
  function readInstalledVersion(directory: string): string | undefined {
    const manifestPath = join(directory, 'node_modules', packageName, 'package.json');
    return existsSync(manifestPath)
      ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as IFakeNpmVersion).version
      : undefined;
  }

  /** Runs the check that ends CI's seeding. */
  function checkSeed(): IPnpmRun {
    const run = spawnSync(process.execPath, [checkScript, cacheDirectory], { encoding: 'utf8' });
    return { isPassed: run.status === 0, output: `${run.stdout}${run.stderr}` };
  }

  /** Seeds the cache as it was a week ago, and gives the project it was seeded from. */
  async function seedLastWeek(): Promise<string> {
    openSeed(environment, seedDay);
    const directory = createProject('seed');
    // pnpm has the clock of today: the minutes since the cutoff put it back.
    const run = await install(directory, openSeed(environment, today));
    expect(run.isPassed, run.output).toBe(true);
    expect(readInstalledVersion(directory)).toBe('1.0.0');
    return directory;
  }

  it(
    'leaves a version too young for the seed unchosen a week later',
    async () => {
      const seeded = await seedLastWeek();
      // A second install in the same project checks the lockfile that the first one wrote.
      const again = await install(seeded, openSeed(environment, today));
      expect(again.isPassed, again.output).toBe(true);
      expect(checkSeed()).toEqual({ isPassed: true, output: '' });

      const later = createProject('later');
      const variables = resolveReleaseAgeEnvironment(environment, today);
      const run = await install(later, variables, ['--offline']);
      expect(run.isPassed, run.output).toBe(true);
      expect(readInstalledVersion(later)).toBe('1.0.0');

      // Control: with pnpm's own limit, a day before now, the younger version is old enough, and the store lacks it.
      const control = await install(createProject('control'), {}, ['--offline']);
      expect(control.isPassed).toBe(false);
      expect(control.output).toContain('ERR_PNPM_NO_OFFLINE_TARBALL');
    },
    pnpmTimeoutMs,
  );

  it(
    'fails the check for metadata without publish times, which a frozen install writes, and pnpm then refuses it',
    async () => {
      await seedLastWeek();
      // A committed lockfile, made elsewhere: one that the cache has seen would not be checked again.
      const committed = createProject('committed', '~1.0.0');
      const made = await install(committed, { pnpm_config_cache_dir: join(root, 'elsewhere') });
      expect(made.isPassed, made.output).toBe(true);
      const createFrozenProject = (name: string): string => {
        const directory = createProject(name, '~1.0.0');
        cpSync(join(committed, 'pnpm-lock.yaml'), join(directory, 'pnpm-lock.yaml'));
        return directory;
      };

      // In a cache of its own, as the seeds do it, it leaves the shared one alone.
      const apart = await install(
        createFrozenProject('apart'),
        resolveFrozenCacheEnvironment(environment),
        ['--frozen-lockfile'],
      );
      expect(apart.isPassed, apart.output).toBe(true);
      expect(checkSeed()).toEqual({ isPassed: true, output: '' });

      // In the shared one it replaces the metadata by the short form.
      const mixed = await install(createFrozenProject('shared'), {}, ['--frozen-lockfile']);
      expect(mixed.isPassed, mixed.output).toBe(true);
      const check = checkSeed();
      expect(check.isPassed).toBe(false);
      expect(check.output).toContain(`/${packageName}.jsonl has no publish times`);

      const variables = resolveReleaseAgeEnvironment(environment, today);
      const run = await install(createProject('later'), variables, ['--offline']);
      expect(run.isPassed).toBe(false);
      expect(run.output).toContain('ERR_PNPM_MISSING_TIME');
    },
    pnpmTimeoutMs,
  );

  it('passes metadata without publish times only when the package has not changed since the cutoff', () => {
    const cutoff = new Date('2026-12-01T00:00:00.000Z');
    const folder = join(cacheDirectory, 'v11/metadata/registry.npmjs.org');
    mkdirSync(folder, { recursive: true });
    const write = (name: string, metadata: object): void => {
      writeFileSync(join(folder, `${name}.jsonl`), `{"etag":"x"}\n${JSON.stringify(metadata)}`);
    };
    write('changed', { modified: '2026-12-02T00:00:00.000Z' });
    write('dated', { modified: '2026-12-02T00:00:00.000Z', time: {} });
    write('unchanged', { modified: '2026-11-30T00:00:00.000Z' });
    write('unknown', {});

    expect(listUndatedMetadata(cacheDirectory, cutoff)).toEqual([
      'v11/metadata/registry.npmjs.org/changed.jsonl',
      'v11/metadata/registry.npmjs.org/unknown.jsonl',
    ]);
  });

  it('keeps the cutoff of the first seed, and fails the check of a cache that has none', () => {
    mkdirSync(cacheDirectory);
    expect(checkSeed().output).toContain('has no record of when it was seeded');

    openSeed(environment, seedDay);
    openSeed(environment, today);

    expect(readSeedCutoff(cacheDirectory)?.getTime()).toBe(seedDay.getTime() - dayMs);
    expect(resolveReleaseAgeEnvironment(environment, today)).toEqual({
      pnpm_config_minimum_release_age: String(8 * 24 * 60),
      pnpm_config_minimum_release_age_ignore_missing_time: 'false',
    });
    expect(resolveReleaseAgeEnvironment({}, today)).toEqual({
      pnpm_config_minimum_release_age_ignore_missing_time: 'false',
    });
  });
});
