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

  it('names only the package formats GoReleaser makes from these builds', () => {
    const config = parse(readFile(publishing({}), configPath)) as {
      nfpms: Array<{ formats: string[] }>;
    };

    // `termux.deb` needs a build of its own: GoReleaser 2.18.2 makes none from these and says nothing.
    expect(config.nfpms[0]?.formats).toEqual(['apk', 'deb', 'rpm', 'archlinux']);
  });

  it('names the Linux package as every package format allows', () => {
    const config = parse(readFile(publishing({}, { binaryName: 'Acme_Tool' }), configPath)) as {
      nfpms: Array<{ package_name: string }>;
    };

    expect(config.nfpms[0]?.package_name).toBe('acme-tool');
  });
});

const workflowPath = '.github/workflows/publish-release.yml';

/** The parts of a workflow the specs read. */
interface IWorkflow {
  on: {
    workflow_dispatch?: null;
    push: { tags?: string[]; branches?: string[] };
    pull_request?: null;
  };
  permissions: Record<string, string>;
  jobs: Record<
    string,
    {
      environment?: string;
      if?: string;
      permissions?: Record<string, string>;
      steps: Array<{ run?: string; uses?: string; env?: Record<string, string>; with?: object }>;
    }
  >;
}

/** Every publish option on, in one environment. */
const fullPublishing: Partial<ICliPublishingModel> = {
  homebrew,
  isMacosNotarized: true,
  releaseEnvironment: 'production: "x"',
};

describe('the workflows of a CLI release (F39, M10 task 821)', () => {
  it('lists the config and the publish workflow', () => {
    expect(publisher.listFiles(publishing({})).map(({ path }) => path)).toEqual([
      workflowPath,
      configPath,
    ]);
  });

  it('writes the publish workflow without homebrew and macos', () => {
    expect(readFile(publishing({}), workflowPath)).toMatchSnapshot();
  });

  it('writes the publish workflow with homebrew, macos and an environment', () => {
    expect(readFile(publishing(fullPublishing), workflowPath)).toMatchSnapshot();
  });

  it('runs on a version tag, also by hand, and never on a branch; it may write to the repository only where it uploads', () => {
    const workflow = parse(readFile(publishing(fullPublishing), workflowPath)) as IWorkflow;

    expect(workflow.on).toEqual({ workflow_dispatch: null, push: { tags: ['v*'] } });
    expect(workflow.jobs.publish?.if).toBe("github.ref_type == 'tag'");
    expect(workflow.permissions).toEqual({});
    expect(workflow.jobs.publish?.permissions).toEqual({ contents: 'write' });
    expect(workflow.jobs.publish?.environment).toBe('production: "x"');
  });

  it('says that the environment must allow version tags, when there is one', () => {
    const note = "must allow the tags 'v*'";

    expect(readFile(publishing(fullPublishing), workflowPath)).toContain(note);
    expect(readFile(publishing({}), workflowPath)).not.toContain(note);
  });

  it('passes a secret only when its key is set', () => {
    const plain = readFile(publishing({}), workflowPath);

    expect(plain).not.toMatch(/HOMEBREW|MACOS_|environment:/u);
    expect(readFile(publishing({ homebrew }), workflowPath)).not.toContain('MACOS_');
    expect(readFile(publishing({ isMacosNotarized: true }), workflowPath)).not.toContain(
      'HOMEBREW',
    );
  });

  it('pins each action by commit, and puts no expression in a shell command', () => {
    const { jobs } = parse(readFile(publishing(fullPublishing), workflowPath)) as IWorkflow;
    for (const { run = '', uses } of Object.values(jobs).flatMap(({ steps }) => steps)) {
      expect(run).not.toContain('${{');
      expect(uses ?? 'a/b@'.padEnd(44, '0')).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/u);
    }
  });

  it('checks each secret a release needs, in the environment of the publish workflow', () => {
    const checks = publisher.listDoctorChecks(publishing(fullPublishing));

    expect(checks.map(({ variableName }) => variableName)).toEqual([
      'STAINLEX_RELEASE_TOKEN',
      'HOMEBREW_TAP_GITHUB_TOKEN',
      'MACOS_SIGN_P12',
      'MACOS_SIGN_PASSWORD',
      'MACOS_NOTARY_KEY',
      'MACOS_NOTARY_KEY_ID',
      'MACOS_NOTARY_ISSUER_ID',
    ]);
    expect(new Set(checks.map(({ releaseEnvironment }) => releaseEnvironment))).toEqual(
      new Set(['production: "x"']),
    );
    expect(publisher.listDoctorChecks(publishing({}))).toHaveLength(1);
    expect(publisher.listDoctorChecks(publishing(null))).toEqual([]);
  });
});
