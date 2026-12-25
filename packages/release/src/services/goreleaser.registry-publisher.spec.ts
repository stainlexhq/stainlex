import {
  goreleaserRegistry,
  type ICliPublishingModel,
  type ICliTargetModel,
  type ISdkModel,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { GoreleaserRegistryPublisher } from './goreleaser.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const publisher = new GoreleaserRegistryPublisher();
const configPath = '.goreleaser.yml';

const plainPublishing: ICliPublishingModel = {
  registry: goreleaserRegistry,
  authMethod: RegistryAuthMethod.token,
  releaseEnvironment: null,
  homebrew: null,
  isMacosNotarized: false,
  isPrerelease: false,
  maintainer: 'dev@acme.example',
};

const homebrew = { homepage: 'https://docs.acme.example', description: 'Moves widgets.' };

/** The acme model with a CLI published as given. */
function publishing(
  publish: Partial<ICliPublishingModel> | null,
  target: Partial<ICliTargetModel> = {},
): ISdkModel {
  return {
    ...acmeModel,
    cliTarget: {
      target: 'cli',
      edition: 'cli.2025-10-08',
      binaryName: 'acme',
      isBinaryNameDerived: false,
      productionRepo: 'acme/acme-cli',
      isProductionRepoDerived: false,
      repositorySlug: 'acme/acme-cli',
      homebrewTapRepo:
        publish?.homebrew === undefined || publish.homebrew === null ? null : 'acme/homebrew-tools',
      publish: publish === null ? null : { ...plainPublishing, ...publish },
      ...target,
    },
  };
}

/** Reads one written file's text. */
function readFile(model: ISdkModel, path: string): string {
  const file = publisher.listFiles(model).find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('GoreleaserRegistryPublisher (F39, M10 task 820)', () => {
  it('names its registry goreleaser', () => {
    expect(publisher.registry).toBe(goreleaserRegistry);
  });

  it('writes nothing without a CLI, or under publish_packages: false', () => {
    expect(publisher.listFiles({ ...acmeModel, cliTarget: null })).toEqual([]);
    expect(publisher.listFiles(publishing(null))).toEqual([]);
  });

  it('writes the config without homebrew and macos', () => {
    expect(readFile(publishing({}), configPath)).toMatchSnapshot();
  });

  it('writes the config with homebrew and macos', () => {
    expect(
      readFile(publishing({ homebrew, isMacosNotarized: true, isPrerelease: true }), configPath),
    ).toMatchSnapshot();
  });

  it('writes no cask without publish.homebrew', () => {
    const config = parse(readFile(publishing({}), configPath)) as Record<string, unknown>;

    expect(config).not.toHaveProperty('homebrew_casks');
    expect(config).not.toHaveProperty('notarize');
    expect(readFile(publishing({}), configPath)).not.toMatch(/HOMEBREW|MACOS_/u);
  });

  it('notarises only when the signing secret is set', () => {
    const config = parse(readFile(publishing({ isMacosNotarized: true }), configPath)) as Record<
      string,
      { macos: Array<{ enabled: string }> }
    >;

    expect(config.notarize?.macos[0]?.enabled).toBe('{{ isEnvSet "MACOS_SIGN_P12" }}');
  });

  it('gives text of the config no way into a template, a shell or the Ruby of the cask', () => {
    const hostile = 'x"; system("id") #{`id`} \\ {{ .Env.GITHUB_TOKEN }}\n# end: y';
    const text = readFile(
      publishing({ homebrew: { homepage: hostile, description: hostile }, maintainer: hostile }),
      configPath,
    );
    const config = parse(text) as {
      homebrew_casks: Array<{ description: string; homepage: string }>;
      nfpms: Array<{ maintainer: string }>;
      before: { hooks: string[] };
    };
    const cask = config.homebrew_casks[0];

    for (const value of [cask?.description, cask?.homepage]) {
      expect(value).not.toMatch(/\n|\|#\{/u);
      // The one double quote left is the escape GoReleaser turns back into `{{`.
      expect(value?.replaceAll('{{ "{{" }}', '')).not.toMatch(/"|\{\{/u);
    }
    expect(config.nfpms[0]?.maintainer.replaceAll('{{ "{{" }}', '')).not.toContain('{{');
    expect(config.before.hooks.join('\n')).not.toContain('system');
  });

  it('names the Linux package as every package format allows', () => {
    const config = parse(readFile(publishing({}, { binaryName: 'Acme_Tool' }), configPath)) as {
      nfpms: Array<{ package_name: string }>;
    };

    expect(config.nfpms[0]?.package_name).toBe('acme-tool');
  });
});
