import type { ISdkModel } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import { goTarget, type IDependencyRelease } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { buildCommandsModel } from '../../test/commands-cli.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliPackageFilesService } from './cli-package-files.service.js';

/** The Go SDK of the fixture. */
const sdkModulePath = 'example.invalid/acme-go';

/** The parts of the CI workflow the specs read. */
interface ICiWorkflow {
  permissions: Record<string, string>;
  jobs: Record<string, { 'timeout-minutes': number; steps: ICiStep[] }>;
}

/** One step of its jobs. */
interface ICiStep {
  run?: string;
  uses?: string;
}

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
        ".github/workflows/ci.yml",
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

  it("checks what a release builds: the CI's build job repairs no go.sum", () => {
    const { jobs } = parse(readFile('.github/workflows/ci.yml')) as ICiWorkflow;

    expect(Object.keys(jobs)).toEqual(['lint', 'build', 'test']);
    expect(jobs.build?.steps.map(({ run, uses }) => run ?? uses?.split('@')[0])).toEqual([
      'actions/checkout',
      'actions/setup-go',
      'goreleaser/goreleaser-action',
    ]);
    // GoReleaser builds nine programs from an empty cache.
    expect(jobs.build?.['timeout-minutes']).toBe(30);
    for (const job of [jobs.lint, jobs.test]) {
      expect(job?.steps.some(({ run }) => run === './scripts/bootstrap')).toBe(true);
      expect(job?.['timeout-minutes']).toBe(10);
    }
    expect(readFile('.github/workflows/ci.yml')).toMatchSnapshot('ci.yml');
  });

  it('lets the CI read nothing but the repository, each action pinned by commit', () => {
    const text = readFile('.github/workflows/ci.yml');
    const { jobs, permissions } = parse(text) as ICiWorkflow;

    expect(permissions).toEqual({ contents: 'read' });
    expect(text).not.toContain('${{');
    for (const { uses } of Object.values(jobs).flatMap(({ steps }) => steps)) {
      expect(uses ?? 'a/b@'.padEnd(44, '0')).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/u);
    }
  });

  it('keeps its CI, without GoReleaser, under publish_packages: false', () => {
    if (model.cliTarget === null) {
      throw new Error('the fixture has no targets.cli');
    }
    const unpublished = { ...model, cliTarget: { ...model.cliTarget, publish: null } };
    const files = new CliPackageFilesService().listFiles(
      buildCliWriteContext(unpublished),
      new Map(),
    );
    const text = files.find(({ path }) => path === '.github/workflows/ci.yml')?.content ?? '';

    expect(text).toContain('run: ./scripts/build\n');
    expect(text).not.toContain('goreleaser');
  });

  it('writes no replace directive', () => {
    const goMod = readFile('go.mod');

    expect(goMod).toContain(`\t${sdkModulePath} v`);
    expect(goMod).not.toContain('replace');
  });

  it('ignores what its own scripts and commands leave in the repository', () => {
    expect(readFile('.gitignore')).toBe(
      '/acme\n/acme.exe\n/.stdy.log\n/man/man1/acme.1\n/man/man1/acme.1.gz\n',
    );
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
