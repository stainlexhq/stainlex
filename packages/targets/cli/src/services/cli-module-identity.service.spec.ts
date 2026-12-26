import { fileURLToPath } from 'node:url';

import { type ICliTargetModel, type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { ModulePathService } from '@stainlex/target-go/naming';
import { TargetConfigurationException, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { createCliModule } from '../cli.module.js';
import { CliModuleIdentityService } from './cli-module-identity.service.js';

/** The CLI fixture, whose `targets.cli` is empty: every name is derived. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli/', import.meta.url),
);
const service = new CliModuleIdentityService(new ModulePathService());
const { cliWriter } = createCliModule(new ModelNamingService());
const noReleases = new Map();
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
});

/** The fixture's model with some of `targets.cli` changed. */
function withCliTarget(changes: Partial<ICliTargetModel>): ISdkModel {
  if (model.cliTarget === null) {
    throw new Error('the CLI fixture has no targets.cli');
  }
  return { ...model, cliTarget: { ...model.cliTarget, ...changes } };
}

describe('CliModuleIdentityService (M10 task 795)', () => {
  it('reads the resolved repo and binary from the model', () => {
    expect(service.resolveIdentity(model, noReleases)).toMatchObject({
      modulePath: 'github.com/acme/acme-cli',
      binaryName: 'acme-cli',
      sdkModulePath: 'github.com/acme/acme-go',
      sdkPackageName: 'acme',
    });
    expect(
      service.resolveIdentity(
        withCliTarget({ repositorySlug: 'acme/tools', binaryName: 'acme' }),
        noReleases,
      ),
    ).toMatchObject({ modulePath: 'github.com/acme/tools', binaryName: 'acme' });
  });

  it.each([
    ['0.1.0-alpha.1', 'github.com/acme/acme-cli'],
    ['1.9.0', 'github.com/acme/acme-cli'],
    ['6.6.3', 'github.com/acme/acme-cli/v6'],
    ['v12.0.0', 'github.com/acme/acme-cli/v12'],
  ])('appends the major suffix: %s gives %s', (cliVersion, modulePath) => {
    expect(service.resolveIdentity(model, noReleases, cliVersion).modulePath).toBe(modulePath);
  });

  it('appends the major suffix to an override, but never a second one', () => {
    const override = withCliTarget({ goModulePathOverride: 'cli.acme.example/tools' });
    const suffixed = withCliTarget({ goModulePathOverride: 'cli.acme.example/tools/v2' });

    expect(service.resolveIdentity(override, noReleases, '3.0.0').modulePath).toBe(
      'cli.acme.example/tools/v3',
    );
    for (const cliVersion of ['0.1.0-alpha.1', '2.4.0', '3.0.0']) {
      expect(service.resolveIdentity(suffixed, noReleases, cliVersion).modulePath).toBe(
        'cli.acme.example/tools/v2',
      );
    }
  });

  it('writes one module path per CLI version, whatever the SDK has released (R42)', () => {
    const released = new Map([['go', { version: '1.46.0', goSumLines: [] }]]);

    expect(service.resolveIdentity(model, released, '1.2.0').modulePath).toBe(
      service.resolveModulePath(model.cliTarget, '1.2.0'),
    );
    expect(service.resolveIdentity(model, released).sdkModulePath).toBe('github.com/acme/acme-go');
  });

  it('takes go_sdk_package and go_sdk_version over the defaults', () => {
    const released = new Map([['go', { version: '1.4.0', goSumLines: [] }]]);
    const set = withCliTarget({ goSdkPackage: 'go.acme.example/sdk', goSdkVersion: 'v1.2.3' });

    expect(service.resolveIdentity(set, released)).toMatchObject({
      sdkModulePath: 'go.acme.example/sdk',
      sdkVersion: 'v1.2.3',
    });
  });

  it('falls back to the Go repo’s released version from dependencyReleases, else the first version', () => {
    const released = new Map([['go', { version: '1.4.0', goSumLines: [] }]]);

    expect(service.resolveIdentity(model, released).sdkVersion).toBe('v1.4.0');
    expect(service.resolveIdentity(model, noReleases).sdkVersion).toBe('v0.1.0-alpha.1');
  });

  it('defaults the go directive to what the CLI’s modules need, not to the Go target default', () => {
    expect(service.resolveIdentity(model, noReleases).goVersion).toBe('1.24.4');
    expect(
      service.resolveIdentity(withCliTarget({ goLanguageVersion: '1.25' }), noReleases).goVersion,
    ).toBe('1.25');
  });

  it('takes the Go SDK’s go directive when it is later, which Go requires', () => {
    const withSdkVersion = (goLanguageVersion: string): ISdkModel => ({
      ...model,
      goTarget: model.goTarget && { ...model.goTarget, goLanguageVersion },
    });

    expect(service.resolveIdentity(withSdkVersion('1.26'), noReleases).goVersion).toBe('1.26');
    expect(service.resolveIdentity(withSdkVersion('1.22'), noReleases).goVersion).toBe('1.24.4');
  });

  it.each([
    ['github.com/acme/acme-go', 'v0.1.0-alpha.1'],
    ['github.com/acme/acme-go/v4', 'v4.0.0-alpha.1'],
    ['gopkg.in/acme/acme-go.v3', 'v3.0.0-alpha.1'],
  ])(
    'defaults the SDK version to one its module path %s allows',
    (goModulePathOverride, version) => {
      const { goTarget } = model;
      const moved: ISdkModel = {
        ...model,
        goTarget: goTarget === null ? null : { ...goTarget, goModulePathOverride },
      };

      expect(service.resolveIdentity(moved, noReleases)).toMatchObject({
        sdkModulePath: goModulePathOverride,
        sdkVersion: version,
      });
    },
  );

  it.each([
    ['go.acme.example/sdk/v4', 'v1.2.3', 'a full v4 version such as v4.0.0'],
    ['go.acme.example/sdk', '4.46.0', 'a full v0 or v1 version such as v1.0.0'],
    ['go.acme.example/sdk', 'latest', 'a full v0 or v1 version such as v1.0.0'],
  ])(
    'refuses the SDK path %s at version %s, naming both keys',
    (goSdkPackage, goSdkVersion, need) => {
      const contradicting = withCliTarget({ goSdkPackage, goSdkVersion });
      const { shapes, warnings } = cliWriter.inspect(contradicting);
      const findings = warnings.filter(({ code }) => code === 'CLI/GoSdkVersionMismatch');

      expect(shapes).toHaveLength(1);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        severity: 'error',
        configKeyPath: 'targets.cli.options.go_sdk_version',
        description: `targets.cli.options.go_sdk_version is ${goSdkVersion}, but targets.cli.options.go_sdk_package makes the Go SDK's module path ${goSdkPackage}, which needs ${need}; change one of the two`,
      });
      expect(() => service.resolveIdentity(contradicting, noReleases)).toThrow(
        TargetConfigurationException,
      );
    },
  );

  it.each([
    ['go.acme.example/sdk/v4', '4.46.0'],
    ['go.acme.example/sdk', 'v1.2.3'],
    ['go.acme.example/sdk', 'v0.0.0-20260102030405-abcdef123456'],
    ['go.acme.example/sdk', 'v3.1.0+incompatible'],
  ])('accepts the SDK path %s at version %s', (goSdkPackage, goSdkVersion) => {
    expect(cliWriter.inspect(withCliTarget({ goSdkPackage, goSdkVersion })).shapes).toEqual([]);
  });

  it('refuses a release the SDK’s module path does not allow', () => {
    const released = new Map([['go', { version: '4.46.0', goSumLines: [] }]]);

    expect(() => service.resolveIdentity(model, released)).toThrow(
      /the Go SDK's released version is 4\.46\.0, but targets\.go\.production_repo makes/u,
    );
  });

  it('refuses a CLI with no module path of its own, naming the key most users set', () => {
    const homeless = withCliTarget({ productionRepo: null, repositorySlug: null });
    const { shapes, warnings } = cliWriter.inspect(homeless);
    const findings = warnings.filter(({ code }) => code === 'CLI/GoModuleUnresolved');

    expect(shapes).toHaveLength(1);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.description).toBe(
      'the CLI has no module path; set targets.cli.production_repo to its repository, which is all most users need, or targets.cli.options.go_module_path_override for a path of your own',
    );
    expect(findings[0]?.configKeyPath).toBe('targets.cli.production_repo');
    expect(() => service.resolveIdentity(homeless, noReleases)).toThrow(
      UnwritableSdkModelException,
    );
  });

  it('needs no Go module path when go_sdk_package names the SDK', () => {
    const { goTarget } = model;
    const packaged: ISdkModel = {
      ...withCliTarget({ goSdkPackage: 'go.acme.example/sdk' }),
      goTarget:
        goTarget === null ? null : { ...goTarget, productionRepo: null, repositorySlug: null },
    };

    expect(
      cliWriter.inspect(packaged).warnings.filter(({ code }) => code === 'CLI/GoModuleUnresolved'),
    ).toEqual([]);
  });

  it.each(['1.22', '1.24', '1.24.3', '1.9', 'latest'])(
    'refuses go_language_version %s, which the CLI’s modules cannot build with',
    (goLanguageVersion) => {
      const { shapes, warnings } = cliWriter.inspect(withCliTarget({ goLanguageVersion }));
      const findings = warnings.filter(({ code }) => code === 'CLI/GoVersionTooLow');

      expect(shapes).toHaveLength(1);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        severity: 'error',
        configKeyPath: 'targets.cli.options.go_language_version',
        description: `targets.cli.options.go_language_version is ${goLanguageVersion}, but the modules the CLI is built on need Go 1.24.4 or later; remove the key, or set 1.24.4 or later`,
      });
    },
  );

  it.each([undefined, '1.24.4', '1.25', '1.25rc1', '2.0'])(
    'accepts go_language_version %s',
    (goLanguageVersion) => {
      const { shapes, warnings } = cliWriter.inspect(withCliTarget({ goLanguageVersion }));

      expect(shapes).toEqual([]);
      expect(warnings.map(({ code }) => code)).not.toContain('CLI/GoVersionTooLow');
    },
  );

  it('raises the CLI/DerivedName Note on every inspection (R7)', () => {
    for (const run of [1, 2]) {
      expect(
        cliWriter.inspect(model).warnings.filter(({ code }) => code === 'CLI/DerivedName'),
        `run ${String(run)}`,
      ).toHaveLength(1);
    }
  });
});
