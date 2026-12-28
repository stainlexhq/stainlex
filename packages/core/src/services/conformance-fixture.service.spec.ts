import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IConformanceDriver } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConformancePackageLinkBlockedException } from '../exceptions/conformance-package-link-blocked.exception.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import { ConformanceFixtureService } from './conformance-fixture.service.js';
import {
  fakeDriver,
  nodeToolchain,
  passingChildOutcome,
  passingOutcome,
} from './conformance-runner.spec-support.js';

// Release 0.1, task 1104: fixtures built under the cache directory have no `node_modules` above them,
// so the driver's installed packages are linked into each fixture root.
describe('ConformanceFixtureService.linkInstalledPackages', () => {
  let temporaryRoot: string;
  let installed: string;
  let service: ConformanceFixtureService;
  let fixtureCount = 0;

  /** A driver naming a CommonJS package and its type package, both in the stand-in installation. */
  const driver: IConformanceDriver = {
    ...fakeDriver,
    installedPackageNames: ['fake-dependency', '@types/fake-dependency'],
  };

  /** A fresh fixture root, as the runner names one under the built fixtures directory. */
  function createFixtureRoot(): string {
    fixtureCount += 1;
    return join(temporaryRoot, 'cache', '.fixtures', 'fake-default', `fixture-${fixtureCount}`);
  }

  beforeAll(() => {
    temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-installed-packages-'));
    installed = join(temporaryRoot, 'installation', 'node_modules');
    mkdirSync(join(installed, 'fake-dependency'), { recursive: true });
    mkdirSync(join(installed, '@types', 'fake-dependency'), { recursive: true });
    writeFileSync(
      join(installed, 'fake-dependency', 'index.js'),
      "module.exports = 'installed';\n",
    );
    writeFileSync(join(installed, '@types', 'fake-dependency', 'index.d.ts'), 'export {};\n');
    const parts: IConformanceRunnerParts = {
      buildWithModel: () => Promise.resolve({ outcome: passingOutcome, model: null }),
      loadScenarios: () => Promise.resolve([]),
      runScenario: () => Promise.reject(new Error('no scenario runs here')),
      runChildProcess: () => Promise.resolve(passingChildOutcome),
      resolveInstalledPath: (_target, specifier) => join(installed, specifier),
      toolchain: nodeToolchain,
      drivers: [driver],
      fixturesDirectory: join(temporaryRoot, 'fixtures'),
      builtFixturesDirectory: join(temporaryRoot, 'cache', '.fixtures'),
      cpuCount: 1,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
    };
    service = new ConformanceFixtureService(parts);
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('links each package so a child with no NODE_PATH resolves it from the fixture', async () => {
    const fixtureRoot = createFixtureRoot();
    const sdkDirectory = join(fixtureRoot, 'build', 'sdk');
    mkdirSync(sdkDirectory, { recursive: true });

    await service.linkInstalledPackages(driver, fixtureRoot);

    // An empty environment: no NODE_PATH, and no `node_modules` above the temporary directory.
    const resolved = spawnSync(
      process.execPath,
      ['--eval', "process.stdout.write(require('fake-dependency'))"],
      { cwd: sdkDirectory, env: {}, encoding: 'utf8' },
    );
    expect(resolved.stderr).toBe('');
    expect(resolved.stdout).toBe('installed');
    expect(
      realpathSync.native(join(fixtureRoot, 'node_modules', '@types', 'fake-dependency')),
    ).toBe(realpathSync.native(join(installed, '@types', 'fake-dependency')));
  });

  it('replaces a link to anything else without following it, and keeps a current one', async () => {
    const fixtureRoot = createFixtureRoot();
    const movedInstallation = join(temporaryRoot, 'moved', 'fake-dependency');
    mkdirSync(movedInstallation, { recursive: true });
    writeFileSync(join(movedInstallation, 'index.js'), "module.exports = 'moved';\n");
    mkdirSync(join(fixtureRoot, 'node_modules'), { recursive: true });
    symlinkSync(
      movedInstallation,
      join(fixtureRoot, 'node_modules', 'fake-dependency'),
      'junction',
    );

    const linkPath = join(fixtureRoot, 'node_modules', 'fake-dependency');

    await service.linkInstalledPackages(driver, fixtureRoot);
    const relinked = lstatSync(linkPath, { bigint: true }).ino;
    await service.linkInstalledPackages(driver, fixtureRoot);

    expect(realpathSync.native(linkPath)).toBe(
      realpathSync.native(join(installed, 'fake-dependency')),
    );
    expect(existsSync(join(movedInstallation, 'index.js'))).toBe(true);
    // The same link, not one deleted and made again.
    expect(lstatSync(linkPath, { bigint: true }).ino).toBe(relinked);
  });

  it('refuses a real directory where a link goes, and deletes nothing in it', async () => {
    const fixtureRoot = createFixtureRoot();
    const blockingDirectory = join(fixtureRoot, 'node_modules', 'fake-dependency');
    mkdirSync(blockingDirectory, { recursive: true });
    writeFileSync(join(blockingDirectory, 'kept.txt'), 'kept\n');

    const linking = service.linkInstalledPackages(driver, fixtureRoot);

    await expect(linking).rejects.toThrow(ConformancePackageLinkBlockedException);
    await expect(linking).rejects.toThrow(blockingDirectory);
    expect(existsSync(join(blockingDirectory, 'kept.txt'))).toBe(true);
  });

  it('links nothing for a driver that names no packages', async () => {
    const fixtureRoot = createFixtureRoot();

    await service.linkInstalledPackages(fakeDriver, fixtureRoot);

    expect(existsSync(join(fixtureRoot, 'node_modules'))).toBe(false);
  });
});
