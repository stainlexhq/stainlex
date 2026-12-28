import { YamlSourceService } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { ExtraFilesUpdaterService } from './extra-files-updater.service.js';
import { ImplicitVersionFilesService } from './implicit-version-files.service.js';
import { ReleaseJsonService } from './release-json.service.js';

const json = new ReleaseJsonService();
const service = new ImplicitVersionFilesService(
  json,
  new ExtraFilesUpdaterService(json, new YamlSourceService()),
);

const file = (path: string, content: string): IOutputFile => ({ path, content });

const pyproject = (name: string): string =>
  `[build-system]\nrequires = ["hatchling"]\n\n[project]\nname = "${name}"\nversion = "1.2.3"\n\n[tool.other]\nversion = "9.9.9"\n`;

describe('ImplicitVersionFilesService, node (strategies/node.ts@ea20bc26)', () => {
  const packageJson = '{\n  "name": "@acme/sdk",\n  "version": "1.2.3",\n  "private": false\n}';

  it('bumps package.json and keeps its layout', () => {
    const [bumped] = service.update('node', [file('package.json', packageJson)], '1.3.0');
    expect(bumped).toEqual(file('package.json', packageJson.replace('1.2.3', '1.3.0')));
  });

  it('bumps both lock files, and packages[""] for lockfile version 3 only', () => {
    const lock = (lockfileVersion: number): string =>
      JSON.stringify(
        { name: 'x', version: '1.2.3', lockfileVersion, packages: { '': { version: '1.2.3' } } },
        null,
        2,
      );
    const bumped = service.update(
      'node',
      [file('package-lock.json', lock(3)), file('npm-shrinkwrap.json', lock(1))],
      '1.3.0',
    );
    expect(bumped).toEqual([
      file('package-lock.json', lock(3).replaceAll('1.2.3', '1.3.0')),
      file('npm-shrinkwrap.json', lock(1).replace('"version": "1.2.3",', '"version": "1.3.0",')),
    ]);
  });

  it('points samples/package.json at the package only when it depends on it', () => {
    const samples = (dependencies: Record<string, string>): IOutputFile =>
      file('samples/package.json', JSON.stringify({ dependencies }, null, 2));
    const bumped = service.update(
      'node',
      [file('package.json', packageJson), samples({ '@acme/sdk': '^1.2.3' })],
      '1.3.0',
    );
    expect(bumped).toEqual([
      file('samples/package.json', samples({ '@acme/sdk': '^1.3.0' }).content),
      file('package.json', packageJson.replace('1.2.3', '1.3.0')),
    ]);
    expect(
      service
        .update('node', [file('package.json', packageJson), samples({ other: '^1.0.0' })], '1.3.0')
        .map((f) => f.path),
    ).toEqual(['package.json']);
  });

  it("bumps both versions in the server's entry for the MCP Registry, when there is one", () => {
    const path = 'packages/mcp-server/server.json';
    const entry = (version: string): string =>
      `${JSON.stringify({ name: 'io.github.acme/mcp', version, packages: [{ identifier: '@acme/mcp', version }] }, null, 2)}\n`;
    const [bumped] = service.update('node', [file(path, entry('1.2.3'))], '1.3.0');

    expect(service.listCandidatePaths('node', null, [])).toContain(path);
    expect(bumped).toEqual(file(path, entry('1.3.0')));
  });

  it('skips a file the repository lacks and one already at the version', () => {
    expect(service.update('node', [], '1.3.0')).toEqual([]);
    expect(service.update('node', [file('package.json', packageJson)], '1.2.3')).toEqual([]);
  });
});

describe('ImplicitVersionFilesService, python (strategies/python.ts@ea20bc26)', () => {
  it('bumps the [project] table version only', () => {
    const [bumped] = service.update('python', [file('pyproject.toml', pyproject('acme'))], '1.3.0');
    expect(bumped?.content).toBe(pyproject('acme').replace('"1.2.3"', '"1.3.0"'));
  });

  it('bumps [tool.poetry] when there is no [project] table', () => {
    const poetry = '[tool.poetry]\nname = "acme"\nversion = "1.2.3"\n';
    const [bumped] = service.update('python', [file('pyproject.toml', poetry)], '1.3.0');
    expect(bumped?.content).toBe(poetry.replace('1.2.3', '1.3.0'));
  });

  it('leaves a dynamic version alone', () => {
    const dynamic = '[project]\nname = "acme"\ndynamic = ["version"]\n';
    expect(service.update('python', [file('pyproject.toml', dynamic)], '1.3.0')).toEqual([]);
  });

  it('bumps setup.cfg, setup.py, the package __init__.py and any version.py', () => {
    const files = [
      file('setup.cfg', '[metadata]\nversion = 1.2.3\n'),
      file('setup.py', "setup(name='acme', version='1.2.3')\n"),
      file('pyproject.toml', pyproject('acme-sdk')),
      file('src/acme_sdk/__init__.py', '__version__ = "1.2.3"  # x\n'),
      file('acme_sdk/other.py', '__version__ = "1.2.3"\n'),
      file('lib/version.py', "__version__ = '1.2.3'\n"),
    ];
    const bumped = service.update('python', files, '1.3.0');
    expect(bumped).toEqual([
      file('setup.cfg', '[metadata]\nversion = 1.3.0\n'),
      file('setup.py', "setup(name='acme', version='1.3.0')\n"),
      file('pyproject.toml', pyproject('acme-sdk').replace('1.2.3', '1.3.0')),
      file('src/acme_sdk/__init__.py', '__version__ = "1.3.0"  # x\n'),
      file('lib/version.py', "__version__ = '1.3.0'\n"),
    ]);
  });

  it('reads a single-quoted project name from pyproject.toml', () => {
    const quoted = '[project]\nname = \'acme-sdk\'\nversion = "1.2.3"\n';
    expect(service.listCandidatePaths('python', quoted, [])).toContain('src/acme_sdk/__init__.py');
  });

  it('lists the candidate paths from the project name', () => {
    const repositoryFiles = [
      'README.md',
      'version.py',
      'src/acme/version.py',
      'src/acme/versions.py',
    ];
    expect(service.listCandidatePaths('python', pyproject('acme-sdk'), repositoryFiles)).toEqual([
      'setup.cfg',
      'setup.py',
      'pyproject.toml',
      'acme-sdk/__init__.py',
      'src/acme-sdk/__init__.py',
      'acme_sdk/__init__.py',
      'src/acme_sdk/__init__.py',
      'version.py',
      'src/acme/version.py',
    ]);
    expect(service.listCandidatePaths('node', null, [])).toContain('package.json');
    expect(service.listCandidatePaths('go', null, [])).toEqual([]);
  });
});
