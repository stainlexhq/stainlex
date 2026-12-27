import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../packages/core/src/index.js';
import { ToolchainKind } from '../../packages/writer-kit/src/index.js';

import { startFakeNpmRegistry } from './fake-npm-registry.mts';
import { startFakePypiIndex } from './fake-pypi-index.mts';
import { addGoModuleFromTag, startFakeGoProxy } from './go-proxy-from-tag.mts';
import type { IFakeRegistry } from './interfaces/i-registry-fakes.js';
import type { IToolchainPackageLock } from '../../apps/action/tools/toolchain-lockfile.mjs';
import { findNpmCli } from '../../tools/lib/npm-cli.mjs';
import { runGit, runTool } from './registry-tool-runner.mts';
import { buildStoredZip } from './stored-zip.mts';

/**
 * M6 task 583: each registry fake is driven by the real client it stands in for (npm, uv, pip, go),
 * and each refuses a second publish of one version. They start real processes and wait on a clock, so
 * this spec runs in the serial `unit-process` project (conventions §6).
 */

const toolchain = new ToolchainService(new EnvService());
const stopFns: Array<() => Promise<void>> = [];
let workRoot = '';

/**
 * Tracks a started fake for `afterAll`.
 *
 * @param fake - the started fake.
 * @returns the same fake.
 */
function track<TFake extends IFakeRegistry>(fake: TFake): TFake {
  stopFns.push(() => fake.stop());
  return fake;
}

beforeAll(() => {
  workRoot = mkdtempSync(join(tmpdir(), 'stainlex-583-'));
});

afterAll(async () => {
  await Promise.all(stopFns.map((stop) => stop()));
  rmSync(workRoot, { recursive: true, force: true });
});

describe('fake npm registry', () => {
  it('takes `npm publish`, serves `npm view`, and refuses a second publish of one version', async () => {
    const registry = track(await startFakeNpmRegistry());
    const project = join(workRoot, 'npm-project');
    mkdirSync(project);
    writeFileSync(join(project, 'package.json'), '{"name":"@acme/widget","version":"1.0.0"}');
    const userconfig = join(workRoot, 'npmrc');
    writeFileSync(userconfig, `//127.0.0.1:${new URL(registry.origin).port}/:_authToken=secret\n`);
    const npm = (...args: string[]): ReturnType<typeof runTool> =>
      runTool(
        process.execPath,
        [findNpmCli(), ...args, '--registry', registry.origin, '--userconfig', userconfig],
        { cwd: project, environment: { npm_config_cache: join(workRoot, 'npm-cache') } },
      );

    await npm('publish', '--access', 'public');
    await npm('dist-tag', 'add', '@acme/widget@1.0.0', 'next');
    const view = await npm('view', '@acme/widget', 'dist-tags', '--json');

    expect(JSON.parse(view.stdout)).toEqual({ latest: '1.0.0', next: '1.0.0' });
    expect(registry.requests.some((r) => r.method === 'PUT' && r.path === '/@acme%2fwidget')).toBe(
      true,
    );
    expect(registry.requests.every((r) => r.authorization !== null || r.method === 'GET')).toBe(
      true,
    );
    await expect(npm('publish', '--access', 'public')).rejects.toThrow(/403|previously published/);
    expect(Object.keys(registry.readPackument('@acme/widget')?.versions ?? {})).toEqual(['1.0.0']);
  });
});

describe('fake npm registry access levels', () => {
  it('refuses a new package with a scope that npm was not told to publish publicly', async () => {
    const registry = await startFakeNpmRegistry();
    const put = async (name: string, access: string | null): Promise<number> => {
      const body = { name, access, versions: { '1.0.0': { name, version: '1.0.0' } } };
      const address = `${registry.origin}/${encodeURIComponent(name)}`;
      return (await fetch(address, { method: 'PUT', body: JSON.stringify(body) })).status;
    };

    try {
      expect(await put('@acme/private', null)).toBe(402);
      expect(await put('@acme/open', 'public')).toBe(200);
      expect(await put('plain', null)).toBe(200);
      const readVisibility = async (name: string): Promise<unknown> =>
        (await fetch(`${registry.origin}/-/package/${encodeURIComponent(name)}/visibility`)).json();
      expect(await readVisibility('@acme/open')).toEqual({ public: true });
      registry.restrictPackage('@acme/open');
      expect(await readVisibility('@acme/open')).toEqual({ public: false });
      expect(registry.readPackument('@acme/private')).toBeUndefined();
    } finally {
      await registry.stop();
    }
  });
});

describe('fake npm registry shrinkwrap flag', () => {
  it('marks a published version `_hasShrinkwrap` only when its tarball holds npm-shrinkwrap.json', async () => {
    const registry = track(await startFakeNpmRegistry());
    const project = join(workRoot, 'npm-shrinkwrap-project');
    mkdirSync(project);
    const userconfig = join(workRoot, 'npmrc-shrinkwrap');
    writeFileSync(
      userconfig,
      `//127.0.0.1:${new URL(registry.origin).port}/:_authToken=secret
`,
    );
    const npm = (...args: string[]): ReturnType<typeof runTool> =>
      runTool(
        process.execPath,
        [findNpmCli(), ...args, '--registry', registry.origin, '--userconfig', userconfig],
        { cwd: project, environment: { npm_config_cache: join(workRoot, 'npm-cache-shrinkwrap') } },
      );

    writeFileSync(join(project, 'package.json'), '{"name":"@acme/locked","version":"1.0.0"}');
    await npm('publish', '--access', 'public');
    writeFileSync(join(project, 'package.json'), '{"name":"@acme/locked","version":"1.0.1"}');
    writeFileSync(
      join(project, 'npm-shrinkwrap.json'),
      '{"name":"@acme/locked","version":"1.0.1","lockfileVersion":3,"requires":true,"packages":{}}',
    );
    await npm('publish', '--access', 'public');

    const versions = registry.readPackument('@acme/locked')?.versions;
    expect(versions?.['1.0.0']?._hasShrinkwrap).toBe(false);
    expect(versions?.['1.0.1']?._hasShrinkwrap).toBe(true);
    const view = await npm('view', '@acme/locked@1.0.1', '_hasShrinkwrap');
    expect(view.stdout.trim()).toBe('true');
  });
});

describe('fake npm registry tarballs', () => {
  it('serves each published tarball at its dist.tarball, so npm installs the version from it', async () => {
    const registry = track(await startFakeNpmRegistry());
    const project = join(workRoot, 'npm-tarball-project');
    const consumer = join(workRoot, 'npm-tarball-consumer');
    mkdirSync(project);
    mkdirSync(consumer);
    const userconfig = join(workRoot, 'npmrc-tarball');
    writeFileSync(userconfig, `//127.0.0.1:${new URL(registry.origin).port}/:_authToken=secret\n`);
    // Each directory gets its own npm cache: `npm publish` caches the tarball it packs, so a shared cache
    // would install the version without ever asking the registry for it.
    const npm = (cwd: string, ...args: string[]): ReturnType<typeof runTool> =>
      runTool(
        process.execPath,
        [findNpmCli(), ...args, '--registry', registry.origin, '--userconfig', userconfig],
        { cwd, environment: { npm_config_cache: join(cwd, '.npm-cache') } },
      );
    writeFileSync(join(project, 'package.json'), '{"name":"@acme/served","version":"1.2.3"}');
    writeFileSync(join(project, 'index.js'), 'module.exports = 42;\n');
    writeFileSync(join(consumer, 'package.json'), '{"name":"consumer","version":"1.0.0"}');

    await npm(project, 'publish', '--access', 'public');
    await npm(consumer, 'install', '--no-audit', '--no-fund', '@acme/served@1.2.3');

    const dist = registry.readPackument('@acme/served')?.versions['1.2.3']?.dist;
    expect(dist?.tarball).toBe(`${registry.origin}/@acme/served/-/served-1.2.3.tgz`);
    const lock = JSON.parse(
      readFileSync(join(consumer, 'package-lock.json'), 'utf8'),
    ) as IToolchainPackageLock;
    expect(lock.packages['node_modules/@acme/served']?.integrity).toBe(dist?.integrity);
    expect(readFileSync(join(consumer, 'node_modules/@acme/served/index.js'), 'utf8')).toBe(
      'module.exports = 42;\n',
    );
    expect(
      registry.requests.filter(({ method, path }) => method === 'GET' && path.endsWith('.tgz')),
    ).toHaveLength(1);
    const missing = await fetch(`${registry.origin}/@acme/served/-/served-9.9.9.tgz`);
    expect(missing.status).toBe(404);
  });
});

describe('fake PyPI index', () => {
  it('takes `uv publish`, serves `pip download`, and refuses a second upload of one file', async () => {
    const index = track(await startFakePypiIndex());
    const wheelName = 'acme_widget-1.0.0-py3-none-any.whl';
    const wheel = join(workRoot, wheelName);
    writeFileSync(
      wheel,
      buildStoredZip({
        'acme_widget/__init__.py': '',
        'acme_widget-1.0.0.dist-info/METADATA':
          'Metadata-Version: 2.1\nName: acme-widget\nVersion: 1.0.0\n',
        'acme_widget-1.0.0.dist-info/WHEEL':
          'Wheel-Version: 1.0\nGenerator: test\nRoot-Is-Purelib: true\nTag: py3-none-any\n',
        'acme_widget-1.0.0.dist-info/RECORD': '',
      }),
    );
    const uv = toolchain.resolve(ToolchainKind.uv);
    const publish = (): ReturnType<typeof runTool> =>
      runTool(
        uv,
        [
          'publish',
          '--publish-url',
          index.publishUrl,
          '--username',
          '__token__',
          '--password',
          'secret',
          wheel,
        ],
        { cwd: workRoot, environment: { UV_NO_CONFIG: '1' } },
      );

    await publish();
    const downloads = join(workRoot, 'downloads');
    await runTool(
      toolchain.resolve(ToolchainKind.python),
      [
        '-m',
        'pip',
        'download',
        '--no-deps',
        '--index-url',
        index.indexUrl,
        '-d',
        downloads,
        'acme-widget==1.0.0',
      ],
      {
        cwd: workRoot,
        environment: { PIP_CONFIG_FILE: 'nul', PIP_DISABLE_PIP_VERSION_CHECK: '1' },
      },
    );

    expect(readdirSync(downloads)).toEqual([wheelName]);
    expect(index.files.map((file) => file.fileName)).toEqual([wheelName]);
    expect(
      index.requests.some((r) => r.method === 'GET' && r.path === '/simple/acme-widget/'),
    ).toBe(true);
    await expect(publish()).rejects.toThrow(/already exists|400/i);
    expect(index.files).toHaveLength(1);
  });
});

describe('fake Go proxy from a tag', () => {
  it('serves a tagged module to `go get` and records the files it fetched', async () => {
    const modulePath = 'example.test/acme/widget';
    const source = join(workRoot, 'go-source');
    mkdirSync(source);
    writeFileSync(join(source, 'go.mod'), `module ${modulePath}\n\ngo 1.21\n`);
    writeFileSync(
      join(source, 'widget.go'),
      'package widget\n\n// Label names a widget.\nfunc Label() string { return "widget" }\n',
    );
    const identity = ['-c', 'user.name=test', '-c', 'user.email=a@b.test'];
    const git = (...args: string[]): ReturnType<typeof runGit> =>
      runGit(source, [...identity, ...args]);
    await git('init', '-q', '-b', 'main');
    await git('add', '-A');
    await git('commit', '-q', '-m', 'init');
    await git('tag', 'v1.0.0');
    const proxyRoot = join(workRoot, 'goproxy');
    await addGoModuleFromTag(proxyRoot, { repositoryDirectory: source, modulePath, tag: 'v1.0.0' });
    const proxy = track(await startFakeGoProxy(proxyRoot));
    const consumer = join(workRoot, 'go-consumer');
    mkdirSync(consumer);
    writeFileSync(join(consumer, 'go.mod'), 'module example.test/consumer\n\ngo 1.21\n');
    writeFileSync(
      join(consumer, 'main.go'),
      `package main\n\nimport (\n\t"fmt"\n\n\t"${modulePath}"\n)\n\nfunc main() { fmt.Println(widget.Label()) }\n`,
    );
    const go = toolchain.resolve(ToolchainKind.go);
    const goEnvironment = {
      GOPROXY: proxy.proxyUrl,
      GOSUMDB: 'off',
      GOFLAGS: '-mod=mod -modcacherw',
      GOMODCACHE: join(workRoot, 'gomodcache'),
      GOTOOLCHAIN: 'local',
    };

    await runTool(go, ['get', `${modulePath}@v1.0.0`], {
      cwd: consumer,
      environment: goEnvironment,
    });
    const run = await runTool(go, ['run', '.'], { cwd: consumer, environment: goEnvironment });

    expect(run.stdout.trim()).toBe('widget');
    const fetched = proxy.requests.map((r) => r.path);
    expect(fetched).toContain(`/${modulePath}/@v/v1.0.0.zip`);
    expect(fetched).toContain(`/${modulePath}/@v/v1.0.0.info`);
  });
});
