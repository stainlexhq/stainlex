import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import {
  buildClientCoreModel,
  buildFixtureModel,
  clientCoreRefusedKeys,
} from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The Go tests written beside the SDKs under test: support files, never shipped. */
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/** A notes spec with a bearer scheme and one method. */
const notesSpec = `openapi: 3.0.3
info: { title: Notes API, version: 1.0.0 }
paths:
  /notes/{note_id}:
    get:
      operationId: getNote
      parameters:
        - { name: note_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The note.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Note' }
components:
  schemas:
    Note:
      type: object
      required: [id]
      properties:
        id: { type: string }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/**
 * The notes config: two environments, and two options whose environment variables are not in
 * alphabetical order (`NOTECO_ZETA_TOKEN` is declared before `NOTECO_ALPHA_ID`), so the order the
 * client writes them in shows what it follows.
 */
const notesConfig = `organization: { name: noteco }
environments:
  production: https://api.notes.invalid
  sandbox: https://sandbox.notes.invalid
client_settings:
  opts:
    zeta_token: { type: string, read_env: NOTECO_ZETA_TOKEN, auth: { security_scheme: BearerAuth } }
    alpha_id: { type: string, read_env: NOTECO_ALPHA_ID }
resources:
  notes:
    models:
      note: Note
    methods:
      retrieve: get /notes/{note_id}
targets:
  go: { package_name: noteco, options: { go_module_path_override: example.invalid/noteco-go, enable_v2: true } }
`;

/**
 * Builds the model of the notes spec and a config.
 *
 * @param root - a scratch directory.
 * @param configYaml - the config.
 * @param specYaml - the spec; the notes spec by default.
 * @returns the model.
 */
async function buildNotesModel(
  root: string,
  configYaml: string,
  specYaml: string = notesSpec,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(root, 'fixture-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  return buildFixtureModel(directory, ['go']);
}

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('the v2 client (M5b task 451)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v2-client-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes client-core on v2 as snapshotted, and it passes client/f10-acceptance-1-a replayed in Go',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildClientCoreModel(repositoryRoot, GoSurface.v2);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'client-core-v2');
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'f10_acceptance_1_a_test.go'),
        readFileSync(join(goTestsDirectory, 'f10_acceptance_1_a_v2_test.go'), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes.map(({ configKeyPath }) => configKeyPath)).toEqual(
        clientCoreRefusedKeys,
      );
      for (const path of ['client.go', 'option/requestoption.go']) {
        expect(files.find((file) => file.path === path)?.content).toMatchSnapshot(path);
      }
      expect(await goWriter.write(model, context)).toEqual(files);
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it(
    'reads the base URL, then each option in config order, then the custom headers; one function per environment',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildNotesModel(root, notesConfig);
      const files = await goWriter.write(model, context);
      const client = files.find(({ path }) => path === 'client.go')?.content ?? '';
      const readOrder = [...client.matchAll(/os\.LookupEnv\("(\w+)"\)/g)].map(([, name]) => name);
      const directory = join(root, 'notes-v2');
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'client_options_test.go'),
        readFileSync(join(goTestsDirectory, 'client_options_test.go'), 'utf8'),
      );

      expect(readOrder).toEqual([
        'NOTECO_BASE_URL',
        'NOTECO_ZETA_TOKEN',
        'NOTECO_ALPHA_ID',
        'NOTECO_CUSTOM_HEADERS',
      ]);
      expect(client).toContain(
        '// DefaultClientOptions read from the environment (NOTECO_ZETA_TOKEN,\n// NOTECO_ALPHA_ID, NOTECO_BASE_URL).',
      );
      expect(client).toContain(
        '[]option.RequestOption{option.WithHTTPClient(defaultHTTPClient()), option.WithEnvironmentProduction()}',
      );
      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(
        goWriter
          .inspect(model)
          .warnings.filter(({ code }) => code === 'Unsupported/BehaviourNotWritten')
          .map(({ description }) => description),
      ).toEqual([]);
      expect(files.some(({ path }) => path === 'shared/shared.go')).toBe(false);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('writes an API key in a header, and refuses an API key in a cookie', async () => {
    const spec = notesSpec.replace(
      '    BearerAuth: { type: http, scheme: bearer }\n',
      '    BearerAuth: { type: http, scheme: bearer }\n    KeyAuth: { type: apiKey, in: header, name: X-Notes-Key }\n    CookieAuth: { type: apiKey, in: cookie, name: session }\n',
    );
    const config = notesConfig.replace(
      'zeta_token: { type: string, read_env: NOTECO_ZETA_TOKEN, auth: { security_scheme: BearerAuth } }',
      'zeta_token: { type: string, read_env: NOTECO_ZETA_TOKEN, auth: { security_scheme: KeyAuth } }\n    session: { type: string, auth: { security_scheme: CookieAuth } }',
    );
    const model = await buildNotesModel(root, config, spec);
    const { shapes, warnings } = goWriter.inspect(model);
    const files = await goWriter.write(model, context);

    expect(shapes.map(({ description }) => description)).toEqual([
      'security scheme CookieAuth: an API key in a cookie',
      'client: 1 operation(s) require credentials that no client option supplies, for example notes.retrieve (one of: BearerAuth). Schemes with no option: BearerAuth. Bind a client option to each scheme of one alternative with client_settings.opts.<name>.auth: { security_scheme: <scheme> }',
    ]);
    expect(warnings.filter(({ code }) => code === 'Unsupported/BehaviourNotWritten')).toEqual([]);
    expect(files.find(({ path }) => path === 'option/requestoption.go')?.content).toContain(
      'r.Apply(WithHeader("X-Notes-Key", r.ZetaToken))',
    );
  });

  it('does not write an environment whose URL has a server variable, and warns of it', async () => {
    const config = notesConfig.replace(
      'sandbox: https://sandbox.notes.invalid',
      'sandbox: https://{region}.notes.invalid',
    );
    const model = await buildNotesModel(root, config);
    const files = await goWriter.write(model, context);
    const requestOption = files.find(({ path }) => path === 'option/requestoption.go')?.content;

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(
      goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Unsupported/BehaviourNotWritten')
        .map(({ description }) => description),
    ).toEqual(['client: environment sandbox server variable is not written yet']);
    expect(requestOption).toContain('func WithEnvironmentProduction()');
    expect(requestOption).not.toContain('WithEnvironmentSandbox');
  });

  it('writes one function per environment without a server variable on v1 too', async () => {
    const model = await buildClientCoreModel(repositoryRoot, GoSurface.v1);
    const files = await goWriter.write(model, context);
    const requestOption = files.find(({ path }) => path === 'option/requestoption.go')?.content;

    expect(requestOption).toContain('func WithEnvironmentProduction()');
    expect(requestOption).toContain('func WithEnvironmentSandbox()');
    expect(requestOption).not.toContain('WithEnvironmentRegional');
  });

  it('refuses an option whose function takes the name of an environment function', async () => {
    const config = notesConfig.replace(
      '    alpha_id:',
      `    environment_sandbox: { type: string }
    alpha_id:`,
    );
    const model = await buildNotesModel(root, config);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'client functions environment sandbox and option environment_sandbox, both written as WithEnvironmentSandbox',
    ]);
  });

  it('refuses two environments whose functions take one name', async () => {
    const config = notesConfig.replace(
      'sandbox: https://sandbox.notes.invalid',
      `sandbox: https://sandbox.notes.invalid
  Sandbox: https://other.notes.invalid`,
    );
    const model = await buildNotesModel(root, config);

    expect(
      goWriter
        .inspect(model)
        .shapes.map(({ description, configKeyPath }) => [description, configKeyPath]),
    ).toEqual([
      [
        'client functions environment sandbox and environment Sandbox, both written as WithEnvironmentSandbox',
        'environments',
      ],
    ]);
  });

  it('does not count an environment with a server variable, which is not written', async () => {
    const config = notesConfig
      .replace('sandbox: https://sandbox.notes.invalid', 'sandbox: https://{region}.notes.invalid')
      .replace(
        '    alpha_id:',
        `    environment_sandbox: { type: string }
    alpha_id:`,
      );
    const model = await buildNotesModel(root, config);

    expect(goWriter.inspect(model).shapes).toEqual([]);
  });

  it.each([
    ['', 'true'],
    [', escape_html_in_json: true', 'true'],
    [', escape_html_in_json: false', 'false'],
  ])(
    'writes escape_html_in_json%s as the fallback JSON encoder SetEscapeHTML(%s), on v2 and v1 (M5b task 457)',
    async (option, escaped) => {
      for (const surfaceOption of [', enable_v2: true', '']) {
        const config = notesConfig.replace(', enable_v2: true', `${surfaceOption}${option}`);
        const model = await buildNotesModel(root, config);
        const requestConfig = (await goWriter.write(model, context)).find(
          ({ path }) => path === 'internal/requestconfig/requestconfig.go',
        )?.content;

        expect(goWriter.inspect(model).shapes).toEqual([]);
        expect(requestConfig).toContain(
          `encoder := json.NewEncoder(buffer)\n\t\tencoder.SetEscapeHTML(${escaped})\n`,
        );
      }
    },
  );
});
