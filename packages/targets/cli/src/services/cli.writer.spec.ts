import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import { type IOutputFile, isScriptOutput } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { createCliModule } from '../cli.module.js';
import { cliRuntimeProvenance } from '../constants/cli-runtime-provenance.constant.js';
import { withPetstoreCliModule } from '../test-support/cli-write-context.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/openapi/petstore-v3/', import.meta.url),
);

/** Writes petstore-v3's CLI over one Go surface. */
function writeCli(model: ISdkModel, surface: GoSurface): Promise<readonly IOutputFile[]> {
  const { cliWriter } = createCliModule(new ModelNamingService());
  return cliWriter.write(
    {
      ...model,
      goTarget: model.goTarget && { ...model.goTarget, enableV2: surface === GoSurface.v2 },
    },
    { generatorVersion: '0.0.0-spec', sdkJson: null, dependencyReleases: new Map() },
  );
}

/** The text of the files written for this API: the fixed runtime has tests of its own. */
const toWrittenText = (files: readonly IOutputFile[]): Record<string, string> => {
  const runtimePaths = new Set(cliRuntimeProvenance.map(({ path }) => path));
  return Object.fromEntries(
    files
      .filter(({ path }) => !runtimePaths.has(path) && path !== 'go.sum')
      .map(({ content, path }) => [path, content]),
  );
};

describe('CliWriter (M10 task 816)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = withPetstoreCliModule(
      await buildFixtureModel(fixtureDirectory, ['go', 'cli'], 'openapi.json'),
    );
  });

  it('writes the CLI of petstore-v3 over the v1 Go SDK', async () => {
    expect(toWrittenText(await writeCli(model, GoSurface.v1))).toMatchSnapshot();
  });

  it('writes the same CLI over the v2 Go SDK, but for the calls that differ', async () => {
    const v1Text = toWrittenText(await writeCli(model, GoSurface.v1));
    const v2Text = toWrittenText(await writeCli(model, GoSurface.v2));

    expect(Object.keys(v2Text)).toEqual(Object.keys(v1Text));
    expect(
      Object.fromEntries(Object.entries(v2Text).filter(([path, text]) => text !== v1Text[path])),
    ).toMatchSnapshot();
  });

  it('writes the pin file set minus hosted files', async () => {
    const paths = (await writeCli(model, GoSurface.v2)).map(({ path }) => path);
    const binaryName = model.cliTarget?.binaryName ?? '';

    // Design §2, less the documents (artefacts) and the release files (tasks 820 and 821). `ci.yml` is the CLI's own.
    expect(paths).toEqual(
      expect.arrayContaining([
        `cmd/${binaryName}/main.go`,
        ...['clientoptions', 'cmd', 'cmdutil', 'cmdutil_unix', 'cmdutil_windows'].map(
          (stem) => `pkg/cmd/${stem}.go`,
        ),
        ...['flagoptions', 'pet', 'pet_test', 'suggest', 'version'].map(
          (stem) => `pkg/cmd/${stem}.go`,
        ),
        ...['bootstrap', 'build', 'format', 'link', 'lint', 'mock', 'run', 'test', 'unlink'].map(
          (name) => `scripts/${name}`,
        ),
        'go.mod',
        'go.sum',
      ]),
    );
    expect(new Set(paths.filter((path) => path.startsWith('internal/')).map(toFolder))).toEqual(
      new Set(
        cliRuntimeProvenance
          .map(({ path }) => path)
          .filter((path) => path.startsWith('internal/'))
          .map(toFolder),
      ),
    );
    expect(paths.filter((path) => /upload-artifact|\.github/u.test(path))).toEqual([
      '.github/workflows/ci.yml',
    ]);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('checks the CLI in a workspace outside it, with the Go SDK beside it (M10 task 815)', () => {
    const { cliWriter } = createCliModule(new ModelNamingService());
    const [workspace, ...others] = cliWriter.buildCheckConfigFiles(model, {
      sdkPath: '/out/petstore-cli',
      configDirectory: '/tmp/check',
      resolvePackageDirectory: () => '',
      resolveDependencyOutputPath: (target) => `/out/petstore-${target}`,
    });

    expect(others).toEqual([]);
    expect(workspace?.path).toBe('go.work');
    expect(workspace?.content).toContain('use (\n\t"/out/petstore-cli"\n\t"/out/petstore-go"\n)\n');
    expect(cliWriter.resolveCheckCommands().map(({ args }) => args.slice(2).join(' '))).toEqual([
      'build ./...',
      'vet ./...',
      'test ./...',
    ]);
  });

  it('lets a build go over the program of scripts/build, under both its names, and its man page, and no user file (R-L, R90)', () => {
    const { cliWriter } = createCliModule(new ModelNamingService());
    const scriptOutputs = cliWriter.listScriptOutputs(model);

    const listAccepted = (paths: readonly string[], isDirectory: boolean): readonly string[] =>
      paths.filter((path) => isScriptOutput({ path, isDirectory, isLink: false }, scriptOutputs));
    const scriptFiles = [
      'petstore',
      'petstore.exe',
      '.stdy.log',
      'man/man1/petstore.1',
      'man/man1/petstore.1.gz',
    ];
    const userFiles = ['cmd/petstore/custom.go', 'petstore/custom.go', 'man/guide.md'];

    expect(listAccepted([...scriptFiles, ...userFiles], false)).toEqual(scriptFiles);
    expect(listAccepted(['petstore', 'man', 'man/man1', 'man/man2'], true)).toEqual([
      'man',
      'man/man1',
    ]);
  });

  it('is byte-identical across two runs, with LF line ends only', async () => {
    const files = await writeCli(model, GoSurface.v2);

    expect(await writeCli(model, GoSurface.v2)).toEqual(files);
    expect(files.filter(({ content }) => content.includes('\r'))).toEqual([]);
  });
});

/** The first two folders of a path. */
function toFolder(path: string): string {
  return path.split('/').slice(0, 2).join('/');
}
