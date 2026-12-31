import type * as nodeOs from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { denoPins } from '@stainlex/monitor';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EnvService } from './env.service.js';

/** The home directory `os.homedir()` answers in these specs, so a platform default is predictable. */
const fakeHomeDirectory = join('/home', 'acme');

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof nodeOs>()),
  homedir: (): string => fakeHomeDirectory,
}));

/** The real `process.platform`, restored after each spec that pretends to be another platform. */
const realPlatform = process.platform;

/**
 * Makes `process.platform` read as another platform until {@link restorePlatform}.
 *
 * @param platform - the platform to pretend to be.
 */
function stubPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

/** Puts the real `process.platform` back. */
function restorePlatform(): void {
  stubPlatform(realPlatform);
}

describe('EnvService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    restorePlatform();
  });

  it('resolves STAINLEX_CACHE_DIR before the platform default', () => {
    stubPlatform('linux');
    vi.stubEnv('XDG_CACHE_HOME', '/xdg');
    vi.stubEnv('STAINLEX_CACHE_DIR', '/custom/cache');
    expect(new EnvService().resolveCacheDirectory()).toBe(resolve('/custom/cache'));

    vi.stubEnv('STAINLEX_CACHE_DIR', '');
    expect(new EnvService().resolveCacheDirectory()).toBe(join('/xdg', 'stainlex'));
  });

  it('reads the key of an import from the variable of its own service', () => {
    vi.stubEnv('STATUSPAGE_API_KEY', 'keyOfStatuspage');
    vi.stubEnv('INSTATUS_API_KEY', '');
    expect(new EnvService().resolveImportKey('statuspage')).toBe('keyOfStatuspage');
    expect(new EnvService().resolveImportKey('instatus')).toBeNull();
  });

  it('resolves a relative STAINLEX_CACHE_DIR to an absolute path', () => {
    vi.stubEnv('STAINLEX_CACHE_DIR', join('relative', 'cache'));

    const cacheDirectory = new EnvService().resolveCacheDirectory();

    expect(cacheDirectory).toBe(join(process.cwd(), 'relative', 'cache'));
    expect(isAbsolute(cacheDirectory)).toBe(true);
  });

  it('uses LOCALAPPDATA on win32 and XDG_CACHE_HOME else ~/.cache on linux', () => {
    vi.stubEnv('STAINLEX_CACHE_DIR', '');
    vi.stubEnv('LOCALAPPDATA', 'C:/Users/acme/AppData/Local');
    vi.stubEnv('XDG_CACHE_HOME', '/xdg');

    stubPlatform('win32');
    expect(new EnvService().resolveCacheDirectory()).toBe(
      join('C:/Users/acme/AppData/Local', 'stainlex'),
    );
    stubPlatform('linux');
    expect(new EnvService().resolveCacheDirectory()).toBe(join('/xdg', 'stainlex'));

    vi.stubEnv('XDG_CACHE_HOME', '');
    expect(new EnvService().resolveCacheDirectory()).toBe(
      join(fakeHomeDirectory, '.cache', 'stainlex'),
    );
  });

  it('uses ~/Library/Caches on darwin', () => {
    vi.stubEnv('STAINLEX_CACHE_DIR', '');
    stubPlatform('darwin');

    expect(new EnvService().resolveCacheDirectory()).toBe(
      join(fakeHomeDirectory, 'Library', 'Caches', 'stainlex'),
    );
  });

  it('the isolated environment keeps PATH and SYSTEMROOT and drops HTTP_PROXY, HTTPS_PROXY, NO_PROXY and NODE_OPTIONS', () => {
    vi.stubEnv('PATH', '/usr/bin');
    vi.stubEnv('SYSTEMROOT', 'C:\\Windows');
    vi.stubEnv('HTTP_PROXY', 'http://proxy.invalid:8080');
    vi.stubEnv('HTTPS_PROXY', 'http://proxy.invalid:8443');
    vi.stubEnv('NO_PROXY', 'localhost');
    vi.stubEnv('NODE_OPTIONS', '--require ./hook.js');

    const environment = new EnvService().resolveIsolatedEnvironment({ ACME_API_KEY: 'k' });

    const upperCaseKeys = Object.keys(environment).map((key) => key.toUpperCase());
    expect(upperCaseKeys).toContain('PATH');
    expect(upperCaseKeys).toContain('SYSTEMROOT');
    expect(upperCaseKeys).not.toContain('HTTP_PROXY');
    expect(upperCaseKeys).not.toContain('HTTPS_PROXY');
    expect(upperCaseKeys).not.toContain('NO_PROXY');
    expect(upperCaseKeys).not.toContain('NODE_OPTIONS');
    expect(
      upperCaseKeys.filter((key) => !['PATH', 'SYSTEMROOT', 'TEMP', 'TMP'].includes(key)),
    ).toEqual(['ACME_API_KEY']);
    expect(environment.ACME_API_KEY).toBe('k');
  });

  it('the process environment is a copy, so a change to it never reaches the process', () => {
    vi.stubEnv('ACME_INPUT', 'value');

    const environment = new EnvService().resolveProcessEnvironment();
    environment.ACME_INPUT = 'changed';

    expect(new EnvService().resolveProcessEnvironment().ACME_INPUT).toBe('value');
  });

  it('a variable of the request wins over a kept one of the same name', () => {
    vi.stubEnv('TEMP', '/tmp/parent');

    const environment = new EnvService().resolveIsolatedEnvironment({ TEMP: '/tmp/child' });

    expect(environment.TEMP).toBe('/tmp/child');
  });

  it('a request variable replaces a kept one spelled in another case, so one spelling reaches the child', () => {
    vi.stubEnv('PATH', '/parent/bin');

    const environment = new EnvService().resolveIsolatedEnvironment({ Path: '/child/bin' });

    const pathEntries = Object.entries(environment).filter(([key]) => key.toUpperCase() === 'PATH');
    expect(pathEntries).toEqual([['Path', '/child/bin']]);
  });

  it('defaults the Deno directory to the cache', () => {
    vi.stubEnv('STAINLEX_DENO_DIR', '');
    vi.stubEnv('STAINLEX_CACHE_DIR', '/custom/cache');
    expect(new EnvService().resolveDenoDirectory()).toBe(
      join(resolve('/custom/cache'), 'deno-dir'),
    );

    vi.stubEnv('STAINLEX_DENO_DIR', '/custom/deno');
    expect(new EnvService().resolveDenoDirectory()).toBe('/custom/deno');
  });

  it('defaults the Postman converter directory to the cache (F49, task 1418)', () => {
    vi.stubEnv('STAINLEX_POSTMAN_CONVERTER_DIR', '');
    vi.stubEnv('STAINLEX_CACHE_DIR', '/custom/cache');
    expect(new EnvService().resolvePostmanConverterDirectory()).toBe(
      join(resolve('/custom/cache'), 'postman-converter', '6.4.6'),
    );

    vi.stubEnv('STAINLEX_POSTMAN_CONVERTER_DIR', '/custom/converter');
    expect(new EnvService().resolvePostmanConverterDirectory()).toBe('/custom/converter');
  });

  it('reads POSTMAN_COLLECTION_UID and the named API key variable, empty as unset (F49, task 1412)', () => {
    vi.stubEnv('POSTMAN_COLLECTION_UID', '');
    vi.stubEnv('ACME_POSTMAN_KEY', '');
    expect(new EnvService().resolvePostmanCollectionUid()).toBeNull();
    expect(new EnvService().resolvePostmanApiKey('ACME_POSTMAN_KEY')).toBeNull();

    vi.stubEnv('POSTMAN_COLLECTION_UID', '12-abc');
    vi.stubEnv('ACME_POSTMAN_KEY', 'PMAK-env-sentinel');
    expect(new EnvService().resolvePostmanCollectionUid()).toBe('12-abc');
    expect(new EnvService().resolvePostmanApiKey('ACME_POSTMAN_KEY')).toBe('PMAK-env-sentinel');
  });

  it('reads STAINLEX_DENO_RELEASE_URL before the pinned release URL (task 1114)', () => {
    vi.stubEnv('STAINLEX_DENO_RELEASE_URL', '');
    expect(new EnvService().resolveDenoReleaseUrl()).toBe(denoPins.releaseUrl);
    vi.stubEnv('STAINLEX_DENO_RELEASE_URL', 'http://127.0.0.1:9000/deno/');
    expect(new EnvService().resolveDenoReleaseUrl()).toBe('http://127.0.0.1:9000/deno');
  });

  it('reads NPM_CONFIG_REGISTRY, null when unset (task 1114)', () => {
    vi.stubEnv('NPM_CONFIG_REGISTRY', '');
    expect(new EnvService().resolveNpmRegistry()).toBeNull();
    vi.stubEnv('NPM_CONFIG_REGISTRY', 'https://mirror.example/npm/');
    expect(new EnvService().resolveNpmRegistry()).toBe('https://mirror.example/npm/');
  });

  it('defaults PORT to 8080 and reads a valid one', () => {
    vi.stubEnv('PORT', '');
    expect(new EnvService().resolvePort()).toBe(8080);
    vi.stubEnv('PORT', 'abc');
    expect(new EnvService().resolvePort()).toBe(8080);
    vi.stubEnv('PORT', '9090');
    expect(new EnvService().resolvePort()).toBe(9090);
  });

  it('reads STAINLEX_MONITOR_ENVIRONMENT, and null when it is unset or empty', () => {
    vi.stubEnv('STAINLEX_MONITOR_ENVIRONMENT', '');
    expect(new EnvService().resolveMonitorEnvironmentName()).toBeNull();
    vi.stubEnv('STAINLEX_MONITOR_ENVIRONMENT', 'production');
    expect(new EnvService().resolveMonitorEnvironmentName()).toBe('production');
  });

  it('resolves the S3 endpoint and key variables that are set, leaving out empty ones', () => {
    vi.stubEnv('STAINLEX_MONITOR_S3_ENDPOINT', 'https://store.example.test');
    vi.stubEnv('STAINLEX_MONITOR_S3_ACCESS_KEY_ID', '');
    vi.stubEnv('STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY', 'secret');
    vi.stubEnv('STAINLEX_MONITOR_S3_REGION', 'eu-west-1');

    expect(new EnvService().resolveMonitorS3Variables()).toEqual({
      STAINLEX_MONITOR_S3_ENDPOINT: 'https://store.example.test',
      STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'secret',
      STAINLEX_MONITOR_S3_REGION: 'eu-west-1',
    });

    vi.stubEnv('STAINLEX_MONITOR_S3_ENDPOINT', '');
    vi.stubEnv('STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY', '');
    vi.stubEnv('STAINLEX_MONITOR_S3_REGION', '');
    expect(new EnvService().resolveMonitorS3Variables()).toEqual({});
  });

  it('reads the variables of the status page stores that are set, and the region', () => {
    vi.stubEnv('AWS_REGION', 'eu-west-2');
    vi.stubEnv('STAINLEX_STATUS_S3_ENDPOINT', 'https://page.example.test');
    vi.stubEnv('STAINLEX_STATUS_BACKUP_S3_REGION', 'eu-west-1');
    vi.stubEnv('STAINLEX_STATUS_S3_ACCESS_KEY_ID', 'page-key');
    vi.stubEnv('STAINLEX_STATUS_S3_SECRET_ACCESS_KEY', '');
    vi.stubEnv('STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY', 'backup-secret');
    vi.stubEnv('STAINLEX_MONITOR_S3_ACCESS_KEY_ID', 'monitor-key');

    expect(new EnvService().resolveStatusStoreVariables()).toEqual({
      AWS_REGION: 'eu-west-2',
      STAINLEX_STATUS_S3_ENDPOINT: 'https://page.example.test',
      STAINLEX_STATUS_S3_ACCESS_KEY_ID: 'page-key',
      STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY: 'backup-secret',
      STAINLEX_STATUS_BACKUP_S3_REGION: 'eu-west-1',
      STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'monitor-key',
    });
  });
});
