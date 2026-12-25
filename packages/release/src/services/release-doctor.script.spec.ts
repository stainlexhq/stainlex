import {
  goreleaserRegistry,
  type ISdkModel,
  npmRegistry,
  pypiRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { GoreleaserRegistryPublisher } from './goreleaser.registry-publisher.js';
import { NpmRegistryPublisher } from './npm.registry-publisher.js';
import { PypiRegistryPublisher } from './pypi.registry-publisher.js';
import { ReleaseDoctorService } from './release-doctor.service.js';
import { runReleaseDoctorScript } from './release-doctor-script.spec-support.js';

const { model: acmeModel } = await loadAcmeFixture();

/** The doctor's script for npm with the given auth and PyPI by token. */
function buildScript(npmAuth: RegistryAuthMethod): string {
  const model: ISdkModel = {
    ...acmeModel,
    targetPackages: [
      {
        target: 'typescript',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries: [{ registry: npmRegistry, authMethod: npmAuth, releaseEnvironment: null }],
      },
      {
        target: 'python',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries: [
          {
            registry: pypiRegistry,
            authMethod: RegistryAuthMethod.token,
            releaseEnvironment: null,
          },
        ],
      },
    ],
  };
  const publishers = [new NpmRegistryPublisher(), new PypiRegistryPublisher()];
  const publishFiles = publishers.flatMap((publisher) => publisher.listFiles(model));
  return (
    new ReleaseDoctorService()
      .listFiles(model, publishers, publishFiles)
      .find(({ path }) => path === 'bin/check-release-environment')?.content ?? ''
  );
}

describe('bin/check-release-environment, run under bash (F39, task 582)', () => {
  it('with PYPI_TOKEN unset, fails naming PYPI_TOKEN, and names no npm line under OIDC', () => {
    const { run } = runReleaseDoctorScript(buildScript(RegistryAuthMethod.oidc), {});

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('PYPI_TOKEN');
    expect(run.stdout).not.toContain('NPM_TOKEN');
  });

  it('with an empty PYPI_TOKEN, fails as it does when unset', () => {
    const { run } = runReleaseDoctorScript(buildScript(RegistryAuthMethod.oidc), {
      PYPI_TOKEN: '',
    });

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('PYPI_TOKEN');
  });

  it('names every unset token, npm and PyPI', () => {
    const { run } = runReleaseDoctorScript(buildScript(RegistryAuthMethod.token), {});

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('NPM_TOKEN');
    expect(run.stdout).toContain('PYPI_TOKEN');
  });

  it('passes and says the environment is ready when every token is set', () => {
    const { run } = runReleaseDoctorScript(buildScript(RegistryAuthMethod.token), {
      NPM_TOKEN: 'npm-token',
      PYPI_TOKEN: 'pypi-token',
    });

    expect(run.status).toBe(0);
    expect(run.stdout).toContain('ready');
  });

  it('passes when npm is OIDC and the PyPI token is set', () => {
    const { run } = runReleaseDoctorScript(buildScript(RegistryAuthMethod.oidc), {
      PYPI_TOKEN: 'pypi-token',
    });

    expect(run.status).toBe(0);
  });

  it('never prints a token or writes it to disk, whether the check passes or fails', () => {
    const sentinel = 'pypi-SENTINEL_0123456789';
    const passing = runReleaseDoctorScript(buildScript(RegistryAuthMethod.oidc), {
      PYPI_TOKEN: sentinel,
    });
    // npm's token is unset, so this run fails while the PyPI token is set.
    const failing = runReleaseDoctorScript(buildScript(RegistryAuthMethod.token), {
      PYPI_TOKEN: sentinel,
    });

    expect(passing.run.status).toBe(0);
    expect(failing.run.status).toBe(1);
    for (const { run, writtenFiles } of [passing, failing]) {
      expect(run.stdout).not.toContain(sentinel);
      expect(run.stderr).not.toContain(sentinel);
      expect(writtenFiles.filter((content) => content.includes(sentinel))).toEqual([]);
    }
  });
});

describe('bin/check-release-environment of a CLI (F39, M10 task 821)', () => {
  const macosSecrets = [
    'MACOS_SIGN_P12',
    'MACOS_SIGN_PASSWORD',
    'MACOS_NOTARY_KEY',
    'MACOS_NOTARY_KEY_ID',
    'MACOS_NOTARY_ISSUER_ID',
  ];

  /** The doctor's script of a CLI, with the macOS binaries notarised or not. */
  function buildCliScript(isMacosNotarized: boolean): string {
    const model: ISdkModel = {
      ...acmeModel,
      cliTarget: {
        target: 'cli',
        edition: 'cli.2025-10-08',
        binaryName: 'acme',
        isBinaryNameDerived: false,
        productionRepo: 'acme/acme-cli',
        isProductionRepoDerived: false,
        repositorySlug: 'acme/acme-cli',
        homebrewTapRepo: null,
        publish: {
          registry: goreleaserRegistry,
          authMethod: RegistryAuthMethod.token,
          releaseEnvironment: null,
          homebrew: null,
          isMacosNotarized,
          isPrerelease: false,
          maintainer: 'acme',
        },
      },
    };
    const publishers = [new GoreleaserRegistryPublisher()];
    const publishFiles = publishers.flatMap((publisher) => publisher.listFiles(model));
    return (
      new ReleaseDoctorService()
        .listFiles(model, publishers, publishFiles)
        .find(({ path }) => path === 'bin/check-release-environment')?.content ?? ''
    );
  }

  it('names each missing macOS secret', () => {
    const { run } = runReleaseDoctorScript(buildCliScript(true), { MACOS_SIGN_P12: 'cert-bytes' });

    expect(run.status).toBe(1);
    expect(run.stdout).not.toContain('The MACOS_SIGN_P12 secret');
    for (const name of macosSecrets.slice(1)) {
      expect(run.stdout).toContain(`The ${name} secret has not been set`);
    }
    expect(`${run.stdout}${run.stderr}`).not.toContain('cert-bytes');
  });

  it('passes with every macOS secret set, and without publish.macos', () => {
    const secrets = Object.fromEntries(macosSecrets.map((name) => [name, 'x']));

    expect(runReleaseDoctorScript(buildCliScript(true), secrets).run.status).toBe(0);
    expect(runReleaseDoctorScript(buildCliScript(false), {}).run.status).toBe(0);
  });
});
