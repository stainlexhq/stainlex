import { fileURLToPath } from 'node:url';

import { type IMethodModel, type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { DiagnosticSeverity, type ITargetWarning } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { createCliModule } from '../cli.module.js';
import { cliRefusalRegistry } from '../constants/cli-refusal-registry.constant.js';
import { cliUnconfirmedForms } from '../constants/cli-unconfirmed-forms.constant.js';

/** The CLI fixture: one method of each kind the CLI tells apart. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli/', import.meta.url),
);
const { cliWriter } = createCliModule(new ModelNamingService());
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
});

/** The findings of one code. */
function listFindings(inspected: ISdkModel, code: string): readonly ITargetWarning[] {
  return cliWriter.inspect(inspected).warnings.filter((warning) => warning.code === code);
}

/** Changes each method of the top-level resources. */
function mapMethods(change: (method: IMethodModel) => IMethodModel): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map(change),
    })),
  };
}

/** The fixture's model with `publish.homebrew` set, and the tap it names. */
function withHomebrewTap(homebrewTapRepo: string | null): ISdkModel {
  const publish = model.cliTarget?.publish ?? null;
  if (model.cliTarget === null || publish === null) {
    throw new Error('the CLI fixture publishes no CLI');
  }
  const homebrew = { homepage: null, description: null };
  return {
    ...model,
    cliTarget: { ...model.cliTarget, homebrewTapRepo, publish: { ...publish, homebrew } },
  };
}

/** The fixture's model with a binary name set. */
function withBinaryName(binaryName: string): ISdkModel {
  if (model.cliTarget === null) {
    throw new Error('the CLI fixture has no targets.cli');
  }
  return { ...model, cliTarget: { ...model.cliTarget, binaryName, isBinaryNameDerived: false } };
}

describe('the CLI shape finder (M10 task 793)', () => {
  it.each([null, 'tools', 'acme/homebrew-tools#main', 'https://github.com/acme/homebrew-tools'])(
    'refuses a Homebrew cask with the tap %j (M10 task 820)',
    (tap) => {
      const [finding, ...others] = listFindings(withHomebrewTap(tap), 'CLI/HomebrewTapInvalid');

      expect(others).toEqual([]);
      expect(finding).toMatchObject({
        configKeyPath: 'targets.cli.publish.homebrew.tap_repo',
        severity: DiagnosticSeverity.error,
      });
      expect(cliWriter.inspect(withHomebrewTap(tap)).shapes).not.toEqual([]);
    },
  );

  it('takes owner/repository as the Homebrew tap', () => {
    const tapped = withHomebrewTap('acme/homebrew-tools');

    expect(listFindings(tapped, 'CLI/HomebrewTapInvalid')).toEqual([]);
  });

  it('refuses a Go SDK with no package name, with a finding at its key', () => {
    if (model.goTarget === null) {
      throw new Error('the CLI fixture has no targets.go');
    }
    const unnamed = { ...model, goTarget: { ...model.goTarget, packageName: undefined } };
    const [finding, ...others] = listFindings(unnamed, 'CLI/GoModuleUnresolved');

    expect(others).toEqual([]);
    expect(finding).toMatchObject({
      configKeyPath: 'targets.go.package_name',
      severity: DiagnosticSeverity.error,
    });
    expect(finding?.description).toBe(
      'the Go SDK the CLI is built on has no package name; set targets.go.package_name to the name Go code uses',
    );
    expect(cliWriter.inspect(unnamed).shapes).toHaveLength(1);
  });

  it.each([true, false])(
    'notes a Homebrew cask whose macOS program is not signed, with publish.macos %j',
    (isMacosNotarized) => {
      const tapped = withHomebrewTap('acme/homebrew-tools');
      const { cliTarget } = tapped;
      const publish = cliTarget?.publish ?? null;
      if (cliTarget === null || publish === null) {
        throw new Error('the CLI fixture publishes no CLI');
      }
      const notarized = {
        ...tapped,
        cliTarget: { ...cliTarget, publish: { ...publish, isMacosNotarized } },
      };

      const findings = listFindings(notarized, 'CLI/HomebrewNotSigned');

      expect(findings.map(({ configKeyPath, severity }) => `${configKeyPath} ${severity}`)).toEqual(
        isMacosNotarized ? [] : ['targets.cli.publish.macos note'],
      );
      expect(cliWriter.inspect(notarized).shapes).toEqual(cliWriter.inspect(model).shapes);
    },
  );

  it('warns CLI/UnsupportedCookie and omits the method', () => {
    const [finding, ...others] = listFindings(model, 'CLI/UnsupportedCookie');

    expect(others).toEqual([]);
    expect(finding).toMatchObject({
      configKeyPath: 'resources.sessions.methods.refresh',
      severity: DiagnosticSeverity.warning,
    });
    expect(finding?.description).toContain('`sessions refresh` is left out');
    const [refresh] = model.resources.find(({ name }) => name === 'sessions')?.methods ?? [];
    expect(cliWriter.languageProfile.listWrittenMethods(refresh ? [refresh] : [])).toEqual([]);
    expect(refresh?.name).toBe('refresh');
  });

  it('warns CLI/UnsupportedContentType and omits the method', () => {
    const findings = listFindings(model, 'CLI/UnsupportedContentType');

    expect(findings.map(({ configKeyPath }) => configKeyPath)).toEqual([
      'resources.notes.methods.write',
    ]);
    expect(findings[0]?.description).toContain('text/plain');
    const notes = model.resources.find(({ name }) => name === 'notes')?.methods ?? [];
    expect(notes).toHaveLength(1);
    expect(cliWriter.languageProfile.listWrittenMethods(notes)).toEqual([]);
  });

  it('warns CLI/UnsupportedMethodType for a webhook and a WebSocket method', () => {
    expect(
      listFindings(model, 'CLI/UnsupportedMethodType').map(({ configKeyPath }) => configKeyPath),
    ).toEqual(['resources.webhooks.methods.unwrap', 'resources.realtime.methods.connect']);
  });

  it('refuses a binary body of a type other than application/octet-stream', () => {
    const imageModel = mapMethods((method) =>
      method.name === 'upload_raw' ? { ...method, requestMediaType: 'image/png' } : method,
    );

    expect(
      listFindings(imageModel, 'CLI/UnsupportedContentType').map(
        ({ configKeyPath }) => configKeyPath,
      ),
    ).toEqual(['resources.files.methods.upload_raw', 'resources.notes.methods.write']);
  });

  it('says nothing of a method that has no command anyway', () => {
    const hidden = mapMethods((method) =>
      method.name === 'refresh' ? { ...method, cli: { isEnabled: false } } : method,
    );
    const skippedForGo = mapMethods((method) =>
      method.name === 'refresh' ? { ...method, excludedTargets: ['go'] } : method,
    );

    expect(listFindings(hidden, 'CLI/UnsupportedCookie')).toEqual([]);
    expect(listFindings(skippedForGo, 'CLI/UnsupportedCookie')).toEqual([]);
  });

  it('says nothing of a webhook or WebSocket method with cli.enabled false', () => {
    const hidden: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        webhookUnwrapMethods: resource.webhookUnwrapMethods.map((method) => ({
          ...method,
          cli: { isEnabled: false },
        })),
        webSocketMethod:
          resource.webSocketMethod === null
            ? null
            : { ...resource.webSocketMethod, cli: { isEnabled: false } },
      })),
    };

    expect(listFindings(hidden, 'CLI/UnsupportedMethodType')).toEqual([]);
  });

  it('reads cli.enabled of a webhook and a WebSocket method into the SDK model', () => {
    const methods = model.resources.flatMap(({ webhookUnwrapMethods, webSocketMethod }) => [
      ...webhookUnwrapMethods,
      ...(webSocketMethod === null ? [] : [webSocketMethod]),
    ]);

    expect(methods.map(({ name, cli }) => [name, cli])).toEqual([
      ['unwrap', { isEnabled: true }],
      ['unwrap_hidden', { isEnabled: false }],
      ['connect', { isEnabled: true }],
    ]);
  });

  it('blocks nothing for a warning: the target is still written', () => {
    expect(cliWriter.inspect(model).shapes).toEqual([]);
  });

  it('names both config paths in a collision', () => {
    const colliding = mapMethods((method) =>
      method.name === 'create' && method.specPointer === '/paths/~1accounts/post'
        ? {
            ...method,
            name: 'list-members',
            configKeyPath: 'resources.accounts.methods.list-members',
          }
        : method,
    );
    const { shapes } = cliWriter.inspect(colliding);
    const [finding, ...others] = listFindings(colliding, 'CLI/CommandNameCollision');

    expect(others).toEqual([]);
    expect(finding?.severity).toBe(DiagnosticSeverity.error);
    expect(finding?.description).toContain('`accounts list-members`');
    expect(finding?.detail).toContain('resources.accounts.methods.list-members');
    expect(finding?.detail).toContain('resources.accounts.methods.list_members');
    expect(finding?.description).toContain('cli.enabled: false');
    // No member owns the shape, so --skip-unsupported never drops one of the two on a guess.
    expect(shapes).toHaveLength(1);
    expect(shapes[0]).toMatchObject({ specPointer: null, configKeyPath: null });
  });

  it('finds a group and a $client command of one name', () => {
    const [health] = model.client.methods;
    if (health === undefined) {
      throw new Error('the CLI fixture has no $client method');
    }
    const colliding: ISdkModel = {
      ...model,
      client: { ...model.client, methods: [{ ...health, name: 'accounts' }] },
    };
    const [finding] = listFindings(colliding, 'CLI/CommandNameCollision');

    expect(finding?.detail).toContain('resources.$client.methods.health');
    expect(finding?.detail).toContain('resources.accounts');
  });

  it('names targets.go.production_repo when the module is unresolved', () => {
    const unresolved: ISdkModel = {
      ...model,
      goTarget:
        model.goTarget === null
          ? null
          : { ...model.goTarget, productionRepo: null, repositorySlug: null },
    };
    const [finding, ...others] = listFindings(unresolved, 'CLI/GoModuleUnresolved');

    expect(others).toEqual([]);
    expect(finding?.severity).toBe(DiagnosticSeverity.error);
    expect(finding?.description).toContain('targets.go.production_repo');
    expect(finding?.detail).toContain('targets.go.options.go_module_path_override');
    expect(cliWriter.inspect(unresolved).shapes).toHaveLength(1);
  });

  it('reports a Go module path conflict as unresolved, not as a second Go finding', () => {
    const conflicting: ISdkModel = {
      ...model,
      goTarget:
        model.goTarget === null
          ? null
          : { ...model.goTarget, modulePath: 'a.example/go', goModulePathOverride: 'b.example/go' },
    };

    const [finding, ...others] = listFindings(conflicting, 'CLI/GoModuleUnresolved');

    expect(others).toEqual([]);
    // A repository does not settle two keys that disagree.
    expect(finding?.description).not.toContain('production_repo');
    expect(finding?.description).toContain(
      'set only one of targets.go.module_path and targets.go.options.go_module_path_override',
    );
  });

  it.each(['my tool', '../../x', 'a/b', '-x', '_x', '.x', 'x.', ''])(
    'refuses the binary name %j, which cannot name its folder',
    (binaryName) => {
      const [finding, ...others] = listFindings(
        withBinaryName(binaryName),
        'CLI/BinaryNameNotAllowed',
      );

      expect(others).toEqual([]);
      expect(finding?.severity).toBe(DiagnosticSeverity.error);
      expect(finding?.configKeyPath).toBe('targets.cli.binary_name');
      expect(finding?.description).toBe(
        `the binary name '${binaryName}' cannot name a Go command; set targets.cli.binary_name to letters, digits, '.', '_' and '-', starting and ending with a letter or digit`,
      );
      expect(cliWriter.inspect(withBinaryName(binaryName)).shapes).toHaveLength(1);
    },
  );

  it.each(['acme', 'acme-cli', 'Acme_1.2', 'x'])('accepts the binary name %s', (binaryName) => {
    expect(cliWriter.inspect(withBinaryName(binaryName)).shapes).toEqual([]);
  });

  it.each([
    'https://github.com/acme/acme-cli',
    'x$(touch pwned)y',
    'github.com/acme/acme cli',
    'github.com/acme/',
    'github.com//acme',
    'GitHub.com/acme/cli',
    'acme-cli',
    'github.com/acme/.cli',
    'github.com/acme/con.x',
    'github.com/acme/cli/v1',
    '',
  ])("refuses the module path %j, the CLI's own and the Go SDK's", (path) => {
    if (model.cliTarget === null) {
      throw new Error('the CLI fixture has no targets.cli');
    }
    const cliTarget = { ...model.cliTarget, goModulePathOverride: path, goSdkPackage: path };
    const broken = { ...model, cliTarget };
    const findings = listFindings(broken, 'CLI/GoModulePathNotAllowed');

    expect(findings.map(({ configKeyPath }) => configKeyPath)).toEqual([
      'targets.cli.options.go_sdk_package',
      'targets.cli.options.go_module_path_override',
    ]);
    expect(findings[0]?.description).toContain('github.com/acme/acme-go');
    expect(findings[1]?.description).toBe(
      `targets.cli.options.go_module_path_override makes the CLI's Go module path '${path}', which Go does not allow; it must give a path such as github.com/acme/acme-cli, with no https:// before it`,
    );
    expect(findings[0]?.severity).toBe(DiagnosticSeverity.error);
    expect(cliWriter.inspect(broken).shapes).toHaveLength(2);
  });

  it.each(['github.com/acme/acme-cli', 'go.acme.dev/Cli_1.2~x', 'gopkg.in/acme.v3', 'a.dev/x/v2'])(
    'accepts the module path %s',
    (goModulePathOverride) => {
      if (model.cliTarget === null) {
        throw new Error('the CLI fixture has no targets.cli');
      }
      const cliTarget = { ...model.cliTarget, goModulePathOverride };
      expect(listFindings({ ...model, cliTarget }, 'CLI/GoModulePathNotAllowed')).toEqual([]);
    },
  );

  it('refuses a Go version below the one the Go SDK declares, and names both', () => {
    if (model.cliTarget === null || model.goTarget === null) {
      throw new Error('the CLI fixture has no targets.cli or targets.go');
    }
    const goTarget = { ...model.goTarget, goLanguageVersion: '1.26' };
    const withVersion = (goLanguageVersion: string): ISdkModel => ({
      ...model,
      goTarget,
      cliTarget: model.cliTarget && { ...model.cliTarget, goLanguageVersion },
    });

    expect(listFindings(withVersion('1.25.0'), 'CLI/GoVersionTooLow')[0]?.description).toBe(
      'targets.cli.options.go_language_version is 1.25.0, but the Go SDK the CLI is built on needs Go 1.26 or later; remove the key, or set 1.26 or later',
    );
    expect(listFindings(withVersion('1.26'), 'CLI/GoVersionTooLow')).toEqual([]);
  });

  it('puts owner and evidence in detail, not the message', () => {
    const { warnings } = cliWriter.inspect(model);

    expect(warnings.length).toBeGreaterThan(3);
    for (const { description, detail } of warnings) {
      expect(description).not.toMatch(/F30|M10|design|UNCONFIRMED|D20\d/u);
      expect(detail).toMatch(/^Owner: F30 \(M10\)\. Reason: .+\. Config path: .+\.$/u);
    }
  });

  it('registers no written form as a refusal', () => {
    expect(
      cliRefusalRegistry.map(({ id }) => id).filter((id) => id.includes('unconfirmed')),
    ).toEqual([]);
    expect(cliUnconfirmedForms.map(({ id }) => id)).toEqual(['U-1', 'U-2', 'U-3', 'U-12']);
  });

  it('raises the CLI/DerivedName Note while either name is derived, and not once both are set', () => {
    const [finding] = listFindings(model, 'CLI/DerivedName');

    expect(finding?.severity).toBe(DiagnosticSeverity.note);
    expect(finding?.description).toBe(
      'repo acme/acme-cli and binary acme-cli were derived; set targets.cli.production_repo and targets.cli.binary_name to pin them',
    );
    const { cliTarget } = model;
    if (cliTarget === null) {
      throw new Error('the CLI fixture has no targets.cli');
    }
    const repoSet = { ...model, cliTarget: { ...cliTarget, isProductionRepoDerived: false } };
    expect(listFindings(repoSet, 'CLI/DerivedName')[0]?.description).toBe(
      'binary acme-cli was derived; set targets.cli.binary_name to pin it',
    );
    const bothSet = {
      ...model,
      cliTarget: { ...cliTarget, isProductionRepoDerived: false, isBinaryNameDerived: false },
    };
    expect(listFindings(bothSet, 'CLI/DerivedName')).toEqual([]);
  });
});
