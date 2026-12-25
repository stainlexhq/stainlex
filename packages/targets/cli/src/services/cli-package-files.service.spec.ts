import type { ISdkModel } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import { goTarget, type IDependencyRelease } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildCommandsModel } from '../../test/commands-cli.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliPackageFilesService } from './cli-package-files.service.js';

/** The Go SDK of the fixture. */
const sdkModulePath = 'example.invalid/acme-go';

describe('CliPackageFilesService (M10 task 810)', () => {
  let model: ISdkModel;

  /** One file's text. */
  const readFile = (
    path: string,
    releases: ReadonlyMap<string, IDependencyRelease> = new Map(),
  ): string => {
    const files = new CliPackageFilesService().listFiles(buildCliWriteContext(model), releases);
    const file = files.find((candidate) => candidate.path === path);
    if (file === undefined) {
      throw new Error(`${path} is not written`);
    }
    return file.content;
  };

  beforeAll(async () => {
    model = await buildCommandsModel(GoSurface.v2);
  });

  it('writes the module files and every script, each executable', () => {
    const files = new CliPackageFilesService().listFiles(buildCliWriteContext(model), new Map());

    expect(files.map(({ isExecutable, path }) => `${path}${isExecutable === true ? '*' : ''}`))
      .toMatchInlineSnapshot(`
      [
        ".gitignore",
        "go.mod",
        "go.sum",
        "scripts/bootstrap*",
        "scripts/build*",
        "scripts/format*",
        "scripts/link*",
        "scripts/lint*",
        "scripts/mock*",
        "scripts/run*",
        "scripts/test*",
        "scripts/unlink*",
      ]
    `);
  });

  it('writes the go.mod and the scripts of the fixture', () => {
    expect(readFile('go.mod')).toMatchSnapshot('go.mod');
    for (const script of [
      'bootstrap',
      'build',
      'format',
      'link',
      'lint',
      'run',
      'test',
      'unlink',
    ]) {
      expect(readFile(`scripts/${script}`)).toMatchSnapshot(script);
    }
  });

  it('writes no replace directive', () => {
    const goMod = readFile('go.mod');

    expect(goMod).toContain(`\t${sdkModulePath} v`);
    expect(goMod).not.toContain('replace');
  });

  it('ignores what its own scripts and commands leave in the repository', () => {
    expect(readFile('.gitignore')).toBe('/acme\n/acme.exe\n.stdy.log\n/man\n');
  });

  it('never lets Go drop a module it cannot load, and asks for no Homebrew', () => {
    for (const script of ['bootstrap', 'link', 'unlink']) {
      expect(readFile(`scripts/${script}`)).not.toMatch(/tidy -e|brew/iu);
    }
  });

  it('writes the lines of the Go SDK in go.sum once it is released, and none before', () => {
    expect(readFile('go.sum')).not.toContain(sdkModulePath);
    const goSumLines = [
      `${sdkModulePath} v1.2.3 h1:source=`,
      `${sdkModulePath} v1.2.3/go.mod h1:mod=`,
    ];
    const releases = new Map([[goTarget, { version: '1.2.3', goSumLines }]]);

    const lines = readFile('go.sum', releases).trimEnd().split('\n');
    // The fixture's SDK sorts before every other module.
    expect(lines.slice(0, 2)).toEqual(goSumLines);
    expect(lines).toContainEqual(
      expect.stringMatching(/^github\.com\/tidwall\/sjson v1\.2\.5 h1:/u),
    );
  });

  it('writes each module version once in go.sum, with no source of a version nothing builds', () => {
    const lines = readFile('go.sum').trimEnd().split('\n');

    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.filter((line) => line.includes('tidwall/match v1.1.1 '))).toEqual([]);
  });
});
