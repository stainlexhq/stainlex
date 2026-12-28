import {
  GoModuleFilesService,
  ReleaseFileInvalidException,
  ReleaseJsonService,
  ReleaseManifestService,
} from '@stainlex/release';
import type { ICliTargetModel } from '@stainlex/sdk-model';
import { ModulePathService } from '@stainlex/target-go/naming';
import { describe, expect, it } from 'vitest';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { DependencyReleaseService } from './dependency-release.service.js';

const sdkPath = 'example.test/acme/acme-go';
const sumLines = [`${sdkPath} v1.4.0 h1:source=`, `${sdkPath} v1.4.0/go.mod h1:mod=`];
const goMod = `module example.test/acme-cli\n\nrequire ${sdkPath} v1.4.0\n`;
const goSum = `example.com/a v1.0.0 h1:a=\n${sumLines.join('\n')}\n`;
const manifestPath = '.release-please-manifest.json';

/** The files of a CLI's branches, by `<ref>:<path>`. */
type BranchFiles = Readonly<Record<string, string>>;

const releasedFiles: BranchFiles = {
  [`refs/remotes/origin/main:${manifestPath}`]: '{ ".": "2.1.0" }',
  [`refs/heads/next:${manifestPath}`]: '{ ".": "2.0.0" }',
  'refs/heads/next:go.mod': goMod,
  'refs/heads/next:go.sum': goSum,
};

const clone: IIntegrationClone = {
  target: 'cli',
  outputPath: '/clones/cli',
  scratchPath: '/scratch/cli',
  productionRepo: 'acme/acme-cli',
  keepFiles: [],
  integratedBranch: 'next',
  configBranch: null,
};

const cliTargetModel: ICliTargetModel = {
  target: 'cli',
  edition: 'cli.2025-10-08',
  binaryName: 'acme',
  isBinaryNameDerived: false,
  productionRepo: 'acme/acme-cli',
  isProductionRepoDerived: false,
  repositorySlug: 'acme/acme-cli',
  goSdkPackage: sdkPath,
  homebrewTapRepo: null,
  publish: null,
};

/** The acme build's inputs with a CLI. */
async function buildInputs(target: Partial<ICliTargetModel> = {}): Promise<ITargetBuildInputs> {
  const inputs = await buildAcmeTargetInputs();
  return {
    ...inputs,
    model: { ...inputs.model, cliTarget: { ...cliTargetModel, ...target } },
  };
}

/** The service over branches that hold the given files. */
function createService(files: BranchFiles): DependencyReleaseService {
  return new DependencyReleaseService({
    gitBranchService: {
      findTip: (_path, ref) =>
        Promise.resolve(Object.keys(files).some((key) => key.startsWith(`${ref}:`)) ? 'tip' : null),
    },
    history: {
      readFileAt: (_path, revision, path) => Promise.resolve(files[`${revision}:${path}`] ?? null),
    },
    modulePathService: new ModulePathService(),
    goModuleFilesService: new GoModuleFilesService(),
    releaseManifestService: new ReleaseManifestService(new ReleaseJsonService()),
  });
}

/** The CLI target the writer gets. */
const findCliTarget = ({ targetModels }: ITargetBuildInputs): ICliTargetModel | null | undefined =>
  targetModels.find(({ target }) => target === 'cli')?.model.cliTarget;

describe('DependencyReleaseService (M10 task 833)', () => {
  it("gives the CLI its released version and its repository's Go SDK, with the go.sum lines", async () => {
    const applied = await createService(releasedFiles).applyReleases(await buildInputs(), [clone]);

    expect(findCliTarget(applied)).toMatchObject({
      releasedVersion: '2.1.0',
      goSdkVersion: 'v1.4.0',
    });
    expect(applied.dependencyReleases).toEqual(
      new Map([['go', { version: 'v1.4.0', goSumLines: sumLines }]]),
    );
  });

  it('writes a new repository as one with no release', async () => {
    const applied = await createService({}).applyReleases(await buildInputs(), [clone]);

    expect(findCliTarget(applied)?.releasedVersion).toBeUndefined();
    expect(findCliTarget(applied)?.goSdkVersion).toBeUndefined();
    expect(applied.dependencyReleases).toEqual(new Map());
  });

  it('takes no version that go.sum does not know, or of another module path', async () => {
    const service = createService({ ...releasedFiles, 'refs/heads/next:go.sum': '' });
    const moved = await createService(releasedFiles).applyReleases(
      await buildInputs({ goSdkPackage: `${sdkPath}/v2` }),
      [clone],
    );

    expect(
      findCliTarget(await service.applyReleases(await buildInputs(), [clone]))?.goSdkVersion,
    ).toBeUndefined();
    expect(moved.dependencyReleases).toEqual(new Map());
  });

  it('keeps the version the config sets', async () => {
    const applied = await createService(releasedFiles).applyReleases(
      await buildInputs({ goSdkVersion: '1.0.0' }),
      [clone],
    );

    expect(findCliTarget(applied)?.goSdkVersion).toBe('1.0.0');
    expect(applied.dependencyReleases).toEqual(new Map());
  });

  it('leaves a run without a CLI as it is, and refuses a broken manifest', async () => {
    const inputs = await buildInputs();
    const service = createService({ [`refs/heads/next:${manifestPath}`]: '[]' });

    expect(await service.applyReleases(inputs, [])).toBe(inputs);
    await expect(service.applyReleases(inputs, [clone])).rejects.toThrow(
      ReleaseFileInvalidException,
    );
  });
});
