import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import { GoWriter } from '@stainlex/target-go';
import { TypeScriptWriter } from '@stainlex/target-typescript';
import { type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { createAcmeBuildRequest, stubTargetWrites } from './acme-model.spec-support.js';

/** The repository root, where the fixtures live. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The Petstore fixture: a Swagger 2 spec converted to OpenAPI 3, and the config that binds its JSON operations. */
const petstoreDirectory = join(repositoryRoot, 'test/fixtures/openapi/petstore-swagger2');

/** The acme M0 fixture: one resource, one model, two methods. */
const acmeDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');

/**
 * The Petstore config's OAuth2 scheme, bound as a client option: without it the Go target is
 * blocked by a client-level shape, which `--skip-unsupported` never skips (ruling (c)).
 */
const petstoreOAuthOption =
  '    petstore_auth: { type: string, read_env: PETSTORE_AUTH_TOKEN, auth: { security_scheme: petstore_auth } }\n';

/** The Python and Go targets, in place of the fixture's TypeScript one. */
const petstoreTargets = [
  '  python: { package_name: petstore }',
  '  go: { package_name: petstore, options: { go_module_path_override: example.invalid/petstore } }',
  '',
].join('\n');

/**
 * Every Petstore method the Go writer refuses today, with `petstore_auth` bound. The Python writer
 * refuses none since M18 (tasks 1320 to 1329 write the integer path parameters and the rest), and
 * the M18 Go lane writes the map response, integer path parameters and array bodies, so Go's skip
 * of `pets.delete` is the one left.
 */
const goRefusedMethods = ['pets.delete'];

/** An API whose `Thing` has an inline `meta` beside a model `ThingMeta`: two `ThingMetaParam` in Go's version 2. */
const clashingSpec = `openapi: 3.1.0
info: { title: Things, version: 1.0.0 }
paths:
  /things:
    post:
      requestBody: { content: { application/json: { schema: { $ref: '#/components/schemas/Thing' } } } }
      responses: { '204': { description: Done. } }
  /metas:
    post:
      requestBody: { content: { application/json: { schema: { $ref: '#/components/schemas/ThingMeta' } } } }
      responses: { '204': { description: Done. } }
components:
  schemas:
    Thing: { type: object, properties: { meta: { type: object, properties: { a: { type: string } } } } }
    ThingMeta: { type: object, properties: { b: { type: string } } }
`;

/** The config of `clashingSpec`, with Go on version 2. */
const clashingConfig = `organization: { name: things }
environments: { production: https://things.invalid }
resources:
  things: { models: { thing: Thing }, methods: { create: post /things } }
  metas: { models: { thing_meta: ThingMeta }, methods: { create: post /metas } }
targets:
  go: { package_name: things, options: { go_module_path_override: example.invalid/things, enable_v2: true } }
`;

/** A refusal of the acme `Account` model, as a target writer raises one. */
const accountShape: IUnwritableShape = {
  kind: UnwritableShapeKind.httpMethod,
  specPointer: '/components/schemas/Account',
  configKeyPath: null,
  owner: 'F21 (M1b)',
  description: 'model Account: a test refusal',
  userPhrase: 'test shapes are not supported',
};

/** A refusal of a model the acme config declares and nothing uses (`stageAcmeWithUnusedModel`). */
const noteShape: IUnwritableShape = { ...accountShape, specPointer: '/components/schemas/Note' };

/** A refusal of the Petstore `Pet` model, which most of its methods use. */
const petShape: IUnwritableShape = { ...accountShape, specPointer: '/components/schemas/Pet' };

/** A refusal of the acme client as a whole. */
const clientShape: IUnwritableShape = {
  kind: UnwritableShapeKind.httpMethod,
  specPointer: null,
  configKeyPath: 'client_settings.opts',
  owner: 'F21 (M1b)',
  description: 'client: a test refusal',
  userPhrase: 'test clients are not supported',
};

/** What one build with the write stage stubbed found and passed on. */
interface IStubbedBuild {
  diagnostics: readonly IDiagnostic[];
  inputs: ITargetBuildInputs;
  isFailing: boolean;
  /** Each skipped member as `<target>:<name>`, in order. */
  skipped: readonly string[];
}

/**
 * `build --skip-unsupported` and the `skip` patch of `lint --fix` (design v1 §4, H-5 to H-8;
 * task 1313), through the real composition root, with the write stage stubbed so nothing is
 * written and no toolchain runs.
 */
describe('build --skip-unsupported', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-skip-unsupported-'));
  let counter = 0;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Stages Petstore v3 with the Python and Go targets and `petstore_auth` bound.
   *
   * @returns a request for the staged copy.
   */
  function stagePetstore(): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `petstore-${String(counter)}`);
    cpSync(petstoreDirectory, directory, { recursive: true });
    cpSync(join(petstoreDirectory, 'openapi3.yaml'), join(directory, 'openapi.yml'));
    const config = readFileSync(join(directory, 'stainlex.yml'), 'utf8')
      .replace(/^(\s{4}api_key:.*\n)/mu, `$1${petstoreOAuthOption}`)
      .replace(/^ {2}typescript: .*\n/mu, petstoreTargets);
    writeFileSync(join(directory, 'stainlex.yml'), config);
    return createAcmeBuildRequest(directory);
  }

  /**
   * Stages the acme fixture with a `Note` model declared beside `Account` that no method uses.
   *
   * @returns a request for the staged copy.
   */
  function stageAcmeWithUnusedModel(): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `acme-${String(counter)}`);
    cpSync(acmeDirectory, directory, { recursive: true });
    const specPath = join(directory, 'openapi.yml');
    writeFileSync(
      specPath,
      readFileSync(specPath, 'utf8').replace(
        '  securitySchemes:',
        '    Note:\n      type: object\n      properties:\n        text:\n          type: string\n  securitySchemes:',
      ),
    );
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        'models: { account: Account }',
        'models: { account: Account, note: Note }',
      ),
    );
    return createAcmeBuildRequest(directory);
  }

  /**
   * Runs a build with the write stage stubbed.
   *
   * @returns the outcome and what the write stage was given.
   */
  async function buildStubbed(request: IBuildRequest): Promise<IStubbedBuild> {
    const buildTargets = stubTargetWrites();
    const outcome = await core.build(request);
    const inputs = buildTargets.mock.calls[0]?.[0];
    if (inputs === undefined) {
      throw new Error('the build did not reach the write stage');
    }
    return {
      diagnostics: outcome.diagnostics,
      inputs,
      isFailing: outcome.isFailing,
      skipped: (outcome.skippedMembers ?? []).map(({ target, name }) => `${target}:${name}`),
    };
  }

  /** Refuses the acme `Account` model in TypeScript until it is skipped. */
  function refuseAccountModel(): void {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockImplementation((model: ISdkModel) => {
      const account = model.models.find(({ name }) => name === 'Account');
      const isWritten = account !== undefined && !account.excludedTargets.includes('typescript');
      return { shapes: isWritten ? [accountShape] : [], warnings: [] };
    });
  }

  /** The excluded targets of each acme method and model in the model the write stage got. */
  function listExclusions(inputs: ITargetBuildInputs): string[] {
    const model = inputs.targetModels.find(({ target }) => target === 'typescript')?.model;
    return [
      ...(model?.resources ?? []).flatMap(({ name, methods }) =>
        methods.map((method) => `${name}.${method.name}: ${method.excludedTargets.join(',')}`),
      ),
      ...(model?.models ?? []).map(
        ({ name, excludedTargets }) => `${name}: ${excludedTargets.join(',')}`,
      ),
    ];
  }

  it('raises one Unsupported/Skipped per skipped member', async () => {
    const { diagnostics, skipped } = await buildStubbed({
      ...stagePetstore(),
      isSkippingUnsupported: true,
    });
    const skippedFindings = diagnostics.filter(({ code }) => code === 'Unsupported/Skipped');

    expect(diagnostics.filter(({ code }) => code === 'Unsupported/NotYetWritten')).toEqual([]);
    expect(skipped).toEqual(goRefusedMethods.map((name) => `go:${name}`));
    // The findings are sorted by location, so each is matched to its member by the name it gives.
    expect(
      skippedFindings
        .map(({ target, severity, message }) => {
          const [, member] = /^Skipped `([^`]+)`/u.exec(message) ?? [];
          return `${String(target)}:${String(member)}:${severity}`;
        })
        .sort(),
    ).toEqual(skipped.map((entry) => `${entry}:${DiagnosticSeverity.warning}`).sort());
    expect(skippedFindings[0]).toMatchObject({
      target: 'go',
      message:
        'Skipped `pets.delete` in the go SDK: header parameters of this kind are not supported (`api_key`) yet. To keep this out of the SDK on purpose, add `skip: [go]` to the method (`stainlex lint --fix` does it).',
      detail: 'Owner: F23 (M5). Reason: method pets.delete: header parameter api_key.',
      location: {
        spec: { jsonPointer: '/paths/~1pet~1{petId}/delete' },
        config: { keyPath: 'resources.pets.methods.delete' },
      },
    });
  });

  it('leaves out only the model whose inline type clashes with another in Go, and names both', async () => {
    const directory = join(temporaryRoot, 'clash');
    mkdirSync(directory);
    writeFileSync(join(directory, 'openapi.yml'), clashingSpec);
    writeFileSync(join(directory, 'stainlex.yml'), clashingConfig);

    const { diagnostics, isFailing, skipped } = await buildStubbed({
      ...createAcmeBuildRequest(directory),
      isSkippingUnsupported: true,
    });

    expect(isFailing).toBe(false);
    expect(skipped).toEqual(['go:Thing', 'go:things.create']);
    expect(
      diagnostics
        .filter(({ code }) => code === 'Unsupported/Skipped')
        .map(({ message }) => message)
        .join(),
    ).toMatch(/`ThingMetaParam`, `model Thing .* field meta`, `model ThingMeta /u);
  });

  it('says that the CLI loses the command of a method the Go SDK leaves out (task 831)', async () => {
    const request = stagePetstore();
    const configPath = join(request.startDirectory, 'stainlex.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        /^targets:\n/mu,
        'targets:\n  cli: { production_repo: petstore/petstore-cli }\n',
      ),
    );

    const { diagnostics } = await buildStubbed({ ...request, isSkippingUnsupported: true });

    const messages = diagnostics
      .filter(({ code, target }) => code === 'Unsupported/Skipped' && target === 'go')
      .map(({ message }) => message);
    expect(messages).toHaveLength(goRefusedMethods.length);
    for (const message of messages) {
      expect(message).toMatch(/ The cli target, which is built on it, leaves it out too\.$/u);
    }
  });

  it('changes nothing without the flag', async () => {
    const { diagnostics, inputs, skipped } = await buildStubbed(stagePetstore());

    expect(diagnostics.filter(({ code }) => code === 'Unsupported/Skipped')).toEqual([]);
    expect(skipped).toEqual([]);
    expect(inputs.blockedTargets).toEqual(['go']);
    expect(
      diagnostics.filter(({ code }) => code === 'Unsupported/NotYetWritten').length,
    ).toBeGreaterThan(0);
  });

  it('skips the methods that use a skipped model', async () => {
    refuseAccountModel();

    const { diagnostics, inputs, skipped } = await buildStubbed({
      ...createAcmeBuildRequest(),
      isSkippingUnsupported: true,
    });

    expect(skipped).toEqual([
      'typescript:Account',
      'typescript:accounts.retrieve',
      'typescript:accounts.create',
    ]);
    expect(inputs.blockedTargets).toEqual([]);
    expect(listExclusions(inputs)).toEqual([
      'accounts.retrieve: typescript',
      'accounts.create: typescript',
      'Account: typescript',
    ]);
    expect(
      diagnostics
        .filter(({ code }) => code === 'Unsupported/Skipped')
        .map(({ message }) => message),
    ).toEqual([
      'Skipped `accounts.retrieve` in the typescript SDK: it uses `Account`, which is skipped. To keep this out of the SDK on purpose, add `skip: [typescript]` to the method.',
      'Skipped `accounts.create` in the typescript SDK: it uses `Account`, which is skipped. To keep this out of the SDK on purpose, add `skip: [typescript]` to the method.',
      'Skipped `Account` in the typescript SDK: test shapes are not supported yet. To keep this out of the SDK on purpose, add `skip: [typescript]` to the model.',
    ]);
  });

  it('still blocks on a client-level shape', async () => {
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [clientShape],
      warnings: [],
    });

    const { diagnostics, inputs, skipped } = await buildStubbed({
      ...createAcmeBuildRequest(),
      isSkippingUnsupported: true,
    });

    expect(skipped).toEqual([]);
    expect(inputs.blockedTargets).toEqual(['typescript']);
    expect(
      diagnostics
        .filter(({ code }) => code.startsWith('Unsupported/'))
        .map(({ code, message, patch }) => ({ code, message, patch })),
    ).toEqual([
      {
        code: 'Unsupported/NotYetWritten',
        message: 'The typescript SDK cannot be built yet: test clients are not supported.',
        patch: undefined,
      },
    ]);
  });

  it('exits 0 with skips and 1 with --fail-on warning', async () => {
    refuseAccountModel();
    const request = { ...createAcmeBuildRequest(), isSkippingUnsupported: true };

    const withSkips = await buildStubbed(request);
    const failingOnWarning = await buildStubbed({ ...request, failOn: FailOnThreshold.warning });
    const withoutFlag = await buildStubbed({ ...request, isSkippingUnsupported: false });

    expect(withSkips.skipped).not.toEqual([]);
    expect(withSkips.isFailing).toBe(false);
    expect(failingOnWarning.isFailing).toBe(true);
    expect(withoutFlag.isFailing).toBe(true);
  });

  it('offers only --skip-unsupported, and no patch, for a model that written members use', async () => {
    refuseAccountModel();

    const { diagnostics } = await core.lint(createAcmeBuildRequest());
    const refusal = diagnostics.find(({ code }) => code === 'Unsupported/NotYetWritten');

    expect(refusal).toMatchObject({
      message:
        'The typescript SDK cannot include `Account` yet: test shapes are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      fix: null,
      location: { config: null },
    });
    expect(refusal?.patch).toBeUndefined();
  });

  it('keeps the skip patch, and prints the remedy once, for a model nothing else uses', async () => {
    const request = stageAcmeWithUnusedModel();
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockImplementation((model: ISdkModel) => {
      const note = model.models.find(({ name }) => name === 'Note');
      const isWritten = note !== undefined && !note.excludedTargets.includes('typescript');
      return { shapes: isWritten ? [noteShape] : [], warnings: [] };
    });

    const { diagnostics } = await core.lint(request);

    expect(diagnostics.find(({ code }) => code === 'Unsupported/NotYetWritten')).toMatchObject({
      message:
        'The typescript SDK cannot include `Note` yet: test shapes are not supported. Skip it with `skip: [typescript]` on the model, or build with `--skip-unsupported`.',
      fix: null,
      location: { config: { keyPath: 'resources.accounts.models.note' } },
      patch: {
        operations: [
          { kind: 'expand', keyPath: 'resources.accounts.models.note', value: 'openapi_uri' },
          { kind: 'append', keyPath: 'resources.accounts.models.note.skip', value: 'typescript' },
        ],
      },
    });
  });

  it('never leaves a Go type naming a skipped model after lint --fix and a build without the flag', async () => {
    const request = stagePetstore();
    // Only the `Pet` refusal stands in for Go's inspection: the case is about that one model.
    vi.spyOn(GoWriter.prototype, 'inspect').mockImplementation((model: ISdkModel) => {
      const pet = model.models.find(({ name }) => name === 'Pet');
      const isWritten = pet !== undefined && !pet.excludedTargets.includes('go');
      return { shapes: isWritten ? [petShape] : [], warnings: [] };
    });

    await core.fixLint(request);
    const config = readFileSync(join(request.startDirectory, 'stainlex.yml'), 'utf8');
    const { inputs, diagnostics } = await buildStubbed(request);

    expect(config).toContain('models: { pet: Pet, category: Category, tag: Tag }');
    expect(inputs.blockedTargets).toContain('go');
    expect(
      diagnostics.find(
        ({ code, target, message }) =>
          code === 'Unsupported/NotYetWritten' && target === 'go' && message.includes('`Pet`'),
      )?.patch,
    ).toBeUndefined();
  });

  it('adds skip: [go] with lint --fix, and none for Python, which writes every Petstore method', async () => {
    const request = stagePetstore();

    const outcome = await core.fixLint(request);
    const config = readFileSync(join(request.startDirectory, 'stainlex.yml'), 'utf8');

    // The same run's `Config/DefaultApplied` patch is a `set`, which prints the document back, so
    // its flow sequences gain inner spaces; the skip patches alone keep the file's own spacing.
    expect(config).toContain('      delete: { endpoint: "delete /pet/{petId}", skip: [ go ] }');
    expect(config).toContain('      retrieve: get /pet/{petId}');
    expect(config).toContain('      update: put /user/{username}');
    expect(config).not.toContain('python ]');
    expect(outcome.diagnostics.filter(({ code }) => code === 'Unsupported/NotYetWritten')).toEqual(
      [],
    );
  });

  it('writes no README call to a skipped method: Petstore falls back to a written one, with one finding', async () => {
    const request = stagePetstore();
    appendFileSync(
      join(request.startDirectory, 'stainlex.yml'),
      [
        '',
        'readme:',
        '  example_requests:',
        '    default: { type: request, endpoint: "delete /pet/{petId}", params: { petId: 1 } }',
        '    errors: { type: request, endpoint: "delete /pet/{petId}", params: { petId: 2 } }',
        '',
      ].join('\n'),
    );

    const { diagnostics, inputs } = await buildStubbed({ ...request, isSkippingUnsupported: true });

    const toCalls = (target: string): string[] | undefined =>
      inputs.targetModels
        .find((entry) => entry.target === target)
        ?.model.readmeExamples.map(({ name, resourcePath, methodName }) =>
          [name, ...resourcePath, methodName].join(':'),
        );
    // Python writes pets.delete on this base, so its examples are not moved; Go refuses it.
    expect(toCalls('python')).toEqual(['default:pets:delete', 'errors:pets:delete']);
    expect(toCalls('go')).toEqual(['default:store:place_order', 'errors:store:place_order']);
    expect(
      diagnostics
        .filter(({ code }) => code === 'ReadmeExample/MethodSkipped')
        .map(({ target, severity, message }) => ({ target, severity, message })),
    ).toEqual([
      {
        target: 'go',
        severity: DiagnosticSeverity.warning,
        message:
          'The README examples `default`, `errors` call `pets.delete`, which --skip-unsupported left out of the go SDK, so they call `store.place_order` instead.',
      },
    ]);
    expect(diagnostics.filter(({ code }) => code === 'ReadmeExample/TypeCheckFailed')).toEqual([]);
  });

  it('keeps ReadmeExample/EndpointNotConfigured (Error) and writes no call for a config skip', async () => {
    const request = stagePetstore();
    const configPath = join(request.startDirectory, 'stainlex.yml');
    writeFileSync(
      configPath,
      `${readFileSync(configPath, 'utf8').trimEnd().replace('retrieve: get /pet/{petId}', 'retrieve: { endpoint: "get /pet/{petId}", skip: [python, go] }')}
readme:
  example_requests:
    default: { type: request, endpoint: "get /pet/{petId}", params: { petId: 1 } }
`,
    );

    const { diagnostics, inputs } = await buildStubbed({ ...request, isSkippingUnsupported: true });

    expect(
      diagnostics
        .filter(({ code }) => code === 'ReadmeExample/EndpointNotConfigured')
        .map(({ target, severity }) => `${String(target)}:${severity}`),
    ).toEqual([`python:${DiagnosticSeverity.error}`, `go:${DiagnosticSeverity.error}`]);
    expect(diagnostics.filter(({ code }) => code === 'ReadmeExample/MethodSkipped')).toEqual([]);
    expect(inputs.model.readmeExamples).toEqual([]);
  });
});
