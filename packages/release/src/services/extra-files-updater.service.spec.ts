import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { YamlSourceService } from '@stainlex/source-positions';
import { beforeEach, describe, expect, it } from 'vitest';

import { ReleaseFileInvalidException } from '../exceptions/release-file-invalid.exception.js';
import type { IJsonExtraFile, ITomlExtraFile } from '../interfaces/i-release-extra-file.js';
import { ExtraFilesUpdaterService } from './extra-files-updater.service.js';
import { ReleaseJsonService } from './release-json.service.js';

const cached = (path: string): string =>
  fileURLToPath(new URL(`../../../../test/reference/.cache/${path}`, import.meta.url));
const knockGoVersion = cached('knock-go-1.5.0-source/internal/version.go');
const knockGoReadme = cached('knock-go-1.5.0-source/README.md');
const hasKnockGo = existsSync(knockGoVersion) && existsSync(knockGoReadme);

const packageEntry: IJsonExtraFile = {
  type: 'json',
  path: 'packages/mcp-server/package.json',
  jsonpath: '$.version',
};

const pyprojectEntry: ITomlExtraFile = {
  type: 'toml',
  path: 'pyproject.toml',
  jsonpath: '$.project.version',
};

describe('ExtraFilesUpdaterService', () => {
  const service = new ExtraFilesUpdaterService(new ReleaseJsonService(), new YamlSourceService());
  let collector: DiagnosticCollector;

  beforeEach(() => {
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  it('rewrites the first version on the line marked x-release-please-version only', () => {
    const content =
      'a = 1\n__version__ = "0.90.0"  # x-release-please-version 0.1.0\nb = "0.90.0"\n';

    expect(service.update('src/_version.py', content, '0.91.0', collector)).toBe(
      'a = 1\n__version__ = "0.91.0"  # x-release-please-version 0.1.0\nb = "0.90.0"\n',
    );
    expect(collector.list()).toEqual([]);
  });

  it('rewrites a block from its start to its end line inclusive, keeping the v', () => {
    const lines = (inside: string, end: string): string =>
      [
        'v1.5.0 outside',
        '<!-- x-release-please-start-version -->',
        inside,
        end,
        'v1.5.0 outside again',
        '',
      ].join('\n');

    expect(
      service.update(
        'README.md',
        lines("go get -u 'x@v1.5.0'", '1.5.0 <!-- x-release-please-end -->'),
        '1.6.0-alpha.2',
        collector,
      ),
    ).toBe(lines("go get -u 'x@v1.6.0-alpha.2'", '1.6.0-alpha.2 <!-- x-release-please-end -->'));
  });

  it('writes LF where the file had CRLF, as release-please does', () => {
    expect(
      service.update(
        'v.go',
        'v = "1.0.0" // x-release-please-version\r\nmore\r\n',
        '1.0.0',
        collector,
      ),
    ).toBe('v = "1.0.0" // x-release-please-version\nmore\n');
  });

  it('leaves a file with no version marker unchanged and warns, naming it', () => {
    const content = 'version 1.0.0\nx = 1 # x-release-please-major\n';

    expect(service.update('README.md', content, '1.1.0', collector)).toBe(content);
    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Release/ExtraFileNotUpdated',
      severity: DiagnosticSeverity.warning,
    });
    expect(collector.list()[0]?.message).toBe(
      "'README.md' is listed in extra-files but has no 'version' marker line or 'version' block, so its version is left unchanged, as release-please does.",
    );
  });

  it.each([
    ['a plain key', 'version: 1.0.0\n'],
    ['a quoted key', '"version": "1.0.0"\n'],
    ['a flow-style root', '{version: 1.0.0, a: 1}\n'],
  ])('refuses a .yml file with a root version string: %s', (_name, content) => {
    expect(() => service.update('w.yml', content, '1.1.0', collector)).toThrow(
      ReleaseFileInvalidException,
    );
  });

  it('leaves a .yml file whose root version is not a string to the marker rewrite', () => {
    const content = (version: string): string =>
      `version: 1.0\nv: ${version} # x-release-please-version\n`;

    expect(service.update('w.yml', content('1.0.0'), '1.1.0', collector)).toBe(content('1.1.0'));
  });

  it('accepts a .yml file with a marked block, as anthropic-sdk-go has', () => {
    const content = 'a: 1\n# x-release-please-start-version\nv: 1.0.0\n# x-release-please-end\n';

    expect(service.update('w.yml', content, '1.1.0', collector)).toBe(
      'a: 1\n# x-release-please-start-version\nv: 1.1.0\n# x-release-please-end\n',
    );
  });

  it('replaces the version number inside the root version string of a json entry', () => {
    const content = '{\n    "name": "x",\n    "version": "^0.17.0",\n    "files": ["a"]\n}\n';

    expect(service.update(packageEntry, content, '0.18.0', collector)).toBe(
      '{\n    "name": "x",\n    "version": "^0.18.0",\n    "files": [\n        "a"\n    ]\n}\n',
    );
  });

  it('bumps the MCP package version with the SDK', () => {
    const manifestEntry: IJsonExtraFile = {
      type: 'json',
      path: 'packages/mcp-server/manifest.json',
      jsonpath: '$.version',
    };
    const manifest = '{\n  "name": "acme-mcp",\n  "version": "0.1.0"\n}\n';

    expect(
      JSON.parse(service.update(packageEntry, '{"version": "0.1.0"}\n', '0.2.0', collector)),
    ).toEqual({ version: '0.2.0' });
    expect(JSON.parse(service.update(manifestEntry, manifest, '0.2.0', collector))).toEqual({
      name: 'acme-mcp',
      version: '0.2.0',
    });
    expect(collector.list()).toEqual([]);
  });

  it('keeps the text around the root object and its key order', () => {
    const content = '\n{"b": 1, "version": "1.0.0", "a": {"version": "9.9.9"}}\n';

    expect(service.update(packageEntry, content, '2.0.0', collector)).toBe(
      '\n{"b":1,"version":"2.0.0","a":{"version":"9.9.9"}}\n',
    );
  });

  it('warns and rewrites the layout when a json entry has no version number', () => {
    const next = service.update(packageEntry, '{\n  "name": "x"\n}\n', '1.0.0', collector);

    expect(next).toBe('{\n  "name": "x"\n}\n');
    expect(collector.list()[0]).toMatchObject({ code: 'Release/ExtraFileNotUpdated' });
  });

  it('throws for a json entry that is not an object', () => {
    expect(() => service.update(packageEntry, '[1]', '1.0.0', collector)).toThrow(
      ReleaseFileInvalidException,
    );
  });

  it("rewrites only the project table's version in a toml entry, leaving every other byte", () => {
    const content =
      '[build-system]\nversion = "9.9.9"\n\n[project]\r\nname = "x"\r\nversion = "0.4.0" # keep\r\n\n[tool.x]\nversion = "9.9.9"\n';

    expect(service.update(pyprojectEntry, content, '0.5.0', collector)).toBe(
      content.replace('version = "0.4.0"', 'version = "0.5.0"'),
    );
    expect(collector.list()).toEqual([]);
  });

  it.each([
    ['no [project] table', '[tool.x]\nversion = "1.0.0"\n'],
    ['no version key in [project]', '[project]\nname = "x"\n[tool.x]\nversion = "1.0.0"\n'],
    ['a dynamic version', '[project]\ndynamic = ["version"]\n'],
    ['a version with no number', '[project]\nversion = "dev"\n'],
  ])('leaves a toml entry unchanged and warns for %s', (_name, content) => {
    expect(service.update(pyprojectEntry, content, '1.1.0', collector)).toBe(content);
    expect(collector.list()[0]).toMatchObject({
      code: 'Release/ExtraFileNotUpdated',
      severity: DiagnosticSeverity.warning,
    });
    expect(collector.list()[0]?.message).toContain("'pyproject.toml'");
  });

  it.skipIf(!hasKnockGo)('bumps the real knock-go version.go and README.md', () => {
    const goFile = readFileSync(knockGoVersion, 'utf8');
    const readme = readFileSync(knockGoReadme, 'utf8');

    expect(service.update('internal/version.go', goFile, '1.6.0', collector)).toBe(
      goFile.replace('"1.5.0"', '"1.6.0"'),
    );
    expect(service.update('README.md', readme, '1.6.0', collector)).toBe(
      readme.replace('knock-go@v1.5.0', 'knock-go@v1.6.0'),
    );
    expect(collector.list()).toEqual([]);
  });
});
