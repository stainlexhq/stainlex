import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadAcmeFixture } from '../../packages/artefacts/src/services/acme-fixture.spec-support.js';
import { EnvService, ToolchainService } from '../../packages/core/src/index.js';
import { GoRegistryPublisher } from '../../packages/release/src/index.js';
import { ToolchainKind } from '../../packages/writer-kit/src/index.js';

import { addGoModuleFromTag } from './go-proxy-from-tag.mts';
import { runGit, runTool } from './registry-tool-runner.mts';

/**
 * M6 task 581 (F39): Go publishes by tag alone. The publisher writes no file; a consumer module then
 * resolves the tagged SDK through a `file://` `GOPROXY` built from the tag by task 583's helper
 * (the Go modules reference allows a `file://` proxy: https://go.dev/ref/mod#goproxy-protocol).
 * It starts real processes, so it runs in the serial `unit-process` project.
 */

const modulePath = 'example.test/acme/acme-go';
const toolchain = new ToolchainService(new EnvService());
const { model: acmeModel } = await loadAcmeFixture();
let workRoot = '';

beforeAll(() => {
  workRoot = mkdtempSync(join(tmpdir(), 'stainlex-581-'));
});

afterAll(() => {
  rmSync(workRoot, { recursive: true, force: true });
});

describe('Go publishes by tag (F39, task 581)', () => {
  it('writes no publish file, and a consumer resolves the tagged SDK from a file:// GOPROXY', async () => {
    const publisher = new GoRegistryPublisher();
    const model = {
      ...acmeModel,
      targetPackages: [
        {
          target: 'go',
          packageName: 'acme',
          registries: [],
          directory: '.',
          releaseAssetPattern: null,
        },
      ],
    };
    expect(publisher.listFiles(model)).toEqual([]);
    expect(publisher.listDoctorChecks(model)).toEqual([]);

    const source = join(workRoot, 'sdk');
    mkdirSync(source);
    writeFileSync(join(source, 'go.mod'), `module ${modulePath}\n\ngo 1.21\n`);
    writeFileSync(
      join(source, 'acme.go'),
      'package acme\n\n// Name names the SDK.\nfunc Name() string { return "acme-go" }\n',
    );
    const identity = ['-c', 'user.name=test', '-c', 'user.email=a@b.test'];
    await runGit(source, [...identity, 'init', '-q', '-b', 'main']);
    await runGit(source, [...identity, 'add', '-A']);
    await runGit(source, [...identity, 'commit', '-q', '-m', 'feat: release']);
    await runGit(source, [...identity, 'tag', 'v1.0.0']);
    const proxyRoot = join(workRoot, 'goproxy');
    await addGoModuleFromTag(proxyRoot, { repositoryDirectory: source, modulePath, tag: 'v1.0.0' });
    expect(readFileSync(join(proxyRoot, ...modulePath.split('/'), '@v', 'list'), 'utf8')).toBe(
      'v1.0.0\n',
    );

    const consumer = join(workRoot, 'consumer');
    mkdirSync(consumer);
    writeFileSync(join(consumer, 'go.mod'), 'module example.test/consumer\n\ngo 1.21\n');
    writeFileSync(
      join(consumer, 'main.go'),
      `package main\n\nimport (\n\t"fmt"\n\n\t"${modulePath}"\n)\n\nfunc main() { fmt.Println(acme.Name()) }\n`,
    );
    const go = toolchain.resolve(ToolchainKind.go);
    const goEnvironment = {
      GOPROXY: pathToFileURL(proxyRoot).href,
      GOSUMDB: 'off',
      GONOSUMDB: '*',
      GOFLAGS: '-mod=mod -modcacherw',
      GOMODCACHE: join(workRoot, 'gomodcache'),
      GOTOOLCHAIN: 'local',
    };

    await runTool(go, ['get', `${modulePath}@v1.0.0`], {
      cwd: consumer,
      environment: goEnvironment,
    });
    const run = await runTool(go, ['run', '.'], { cwd: consumer, environment: goEnvironment });

    expect(run.stdout.trim()).toBe('acme-go');
  });
});
