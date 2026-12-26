import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createReleaseModeParts } from '../action.module.js';
import { ReleaseModeRefusedException } from '../exceptions/release-mode-refused.exception.js';
import { ActionInputService } from './action-input.service.js';
import { git } from './sync-mode.spec-support.js';

const service = createReleaseModeParts(new ActionInputService(), tmpdir()).releaseTargetService;

describe('ReleaseTargetService', () => {
  let root = '';
  let collector: DiagnosticCollector;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-release-target-'));
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function writeConfig(targets: string, codeflow = ''): string {
    const path = join(root, 'stainless.yml');
    writeFileSync(path, `organization:\n  name: acme\n${codeflow}targets:\n${targets}`);
    return path;
  }

  it('resolves the target whose production_repo names the repository, with every release key', () => {
    const path = writeConfig(
      [
        '  python:',
        '    production_repo: acme/acme-python',
        '  typescript:',
        '    package_name: acme',
        '    production_repo: Acme/Acme-Node#stable',
        '    publish:',
        '      release:',
        '        prerelease: true',
        '      github:',
        '        release_assets:',
        '          - dist/cli.tar.gz',
        '          - name: notes.txt',
        '            path: docs/NOTES.md',
        '',
      ].join('\n'),
      'codeflow:\n  reviewers: [alice, bob]\n',
    );

    expect(service.resolveTarget(path, 'acme/acme-node', collector)).toEqual({
      name: 'typescript',
      releaseBranch: 'stable',
      prerelease: true,
      assets: [
        { name: 'cli.tar.gz', path: 'dist/cli.tar.gz' },
        { name: 'notes.txt', path: 'docs/NOTES.md' },
      ],
      reviewers: ['alice', 'bob'],
      cliModulePath: null,
      dependentCli: null,
      suppressionRules: [],
    });
  });

  it("attaches the MCP server's release assets to the SDK's release, each name once (F31, D198)", () => {
    const path = writeConfig(
      [
        '  typescript:',
        '    package_name: acme',
        '    production_repo: acme/acme-node',
        '    publish: { github: { release_assets: [dist/cli.tar.gz] } }',
        '    options:',
        '      mcp_server:',
        '        publish: { github: { release_assets: [out/cli.tar.gz, out/server.tgz] } }',
        '',
      ].join('\n'),
    );

    expect(service.resolveTarget(path, 'acme/acme-node', collector).assets).toEqual([
      { name: 'cli.tar.gz', path: 'dist/cli.tar.gz' },
      { name: 'server.tgz', path: 'out/server.tgz' },
    ]);
  });

  it('resolves a bare production_repo under organization.github_org, as the SDK model files it (F37, ruling R36)', () => {
    const path = join(root, 'stainless.yml');
    writeFileSync(
      path,
      'organization:\n  name: acme\n  github_org: acme\ntargets:\n  go:\n    production_repo: acme-go\n',
    );

    expect(service.resolveTarget(path, 'acme/acme-go', collector).name).toBe('go');
  });

  it('takes the release branch of a bare production_repo#branch from organization.github_org (F38, F37)', () => {
    const path = join(root, 'stainless.yml');
    writeFileSync(
      path,
      'organization:\n  name: acme\n  github_org: acme\ntargets:\n  go:\n    production_repo: acme-go#dev\n',
    );

    expect(service.resolveTarget(path, 'acme/acme-go', collector).releaseBranch).toBe('dev');
  });

  it("carries the config's diagnostics.ignored rules, which acknowledge a detected break", () => {
    const path = writeConfig(
      '  go:\n    production_repo: acme/acme-go\n',
      [
        'diagnostics:',
        '  ignored:',
        '    Breaking/SurfaceChanged:',
        '      - location: "go:Client.Old"',
        '        reason: renamed',
        '',
      ].join('\n'),
    );

    const [rule] = service.resolveTarget(path, 'acme/acme-go', collector).suppressionRules;

    expect(rule).toMatchObject({ code: 'Breaking/SurfaceChanged', reason: 'renamed' });
  });

  it('prefers publish.release.branch, and falls back to main with no prerelease, assets or reviewers', () => {
    const named = writeConfig(
      '  go:\n    production_repo: acme/acme-go#dev\n    publish:\n      release:\n        branch: release\n',
    );
    expect(service.resolveTarget(named, 'acme/acme-go', collector).releaseBranch).toBe('release');

    const bare = writeConfig('  go:\n    production_repo: acme/acme-go\n');
    expect(service.resolveTarget(bare, 'acme/acme-go', collector)).toMatchObject({
      releaseBranch: 'main',
      prerelease: false,
      assets: [],
      reviewers: [],
    });
  });

  it.each([
    ['no target names the repository', '  go:\n    production_repo: acme/other\n'],
    [
      'two targets name the repository',
      '  go:\n    production_repo: acme/sdk\n  python:\n    production_repo: acme/sdk\n',
    ],
  ])('refuses when %s', (_case, targets) => {
    const path = writeConfig(targets);

    expect(() => service.resolveTarget(path, 'acme/sdk', collector)).toThrow(
      ReleaseModeRefusedException,
    );
  });

  it('reports the located Fatal of a malformed config in the run collector', () => {
    const path = join(root, 'stainless.yml');
    writeFileSync(path, 'organization:\n  name: [acme\n');

    expect(() => service.resolveTarget(path, 'acme/sdk', collector)).toThrow();
    const [fatal] = collector.list();
    expect(collector.list()).toHaveLength(1);
    expect(fatal).toMatchObject({ severity: 'fatal', code: 'UserGeneratedFatalError' });
    expect(fatal?.location.config).toMatchObject({
      file: path,
      line: expect.any(Number) as number,
    });
  });

  it("reads each asset from the release commit's tree, and refuses a path outside the repository or a missing file", async () => {
    git(root, ['init', '--quiet', '--initial-branch=main']);
    mkdirSync(join(root, 'dist'));
    writeFileSync(join(root, 'dist', 'cli.tar.gz'), Buffer.from([0x1f, 0x8b, 0xff, 0x00]));
    git(root, ['add', '--all']);
    git(root, ['commit', '--quiet', '-m', 'release']);
    const commit = git(root, ['rev-parse', 'HEAD']);
    writeFileSync(join(root, 'dist', 'cli.tar.gz'), 'rebuilt in the checkout');
    writeFileSync(join(root, 'dist', 'local.txt'), 'never committed');

    const [asset] = await service.readAssets(root, commit, [
      { name: 'cli', path: 'dist/cli.tar.gz' },
    ]);
    expect(asset?.name).toBe('cli');
    expect(Buffer.from(asset?.bytes ?? [])).toEqual(Buffer.from([0x1f, 0x8b, 0xff, 0x00]));

    const refused = [
      '../x',
      '/etc/hostname',
      'C:/x',
      'dist/missing',
      'dist/local.txt',
      'dist',
      'dist/',
    ];
    for (const path of refused) {
      await expect(service.readAssets(root, commit, [{ name: 'x', path }])).rejects.toBeInstanceOf(
        ReleaseModeRefusedException,
      );
    }
  });

  it('refuses an asset committed as a symlink, whether it points outside the checkout or inside it', async () => {
    git(root, ['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(root, 'secret-target'), '../../../home/runner/.credentials');
    writeFileSync(join(root, 'inside-target'), 'stainless.yml');
    const outside = git(root, ['hash-object', '-w', 'secret-target']);
    const inside = git(root, ['hash-object', '-w', 'inside-target']);
    git(root, ['update-index', '--add', '--cacheinfo', `120000,${outside},dist/escape`]);
    git(root, ['update-index', '--add', '--cacheinfo', `120000,${inside},dist/alias`]);
    git(root, ['commit', '--quiet', '-m', 'links']);
    const commit = git(root, ['rev-parse', 'HEAD']);

    for (const path of ['dist/escape', 'dist/alias']) {
      await expect(service.readAssets(root, commit, [{ name: 'x', path }])).rejects.toBeInstanceOf(
        ReleaseModeRefusedException,
      );
    }
  });
});
