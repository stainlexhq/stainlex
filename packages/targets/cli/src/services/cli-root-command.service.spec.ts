import { fileURLToPath } from 'node:url';

import {
  CliOutputFormat,
  type IClientOptionModel,
  type ISdkModel,
  OptionTransportLocation,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { listClientFlags } from '../constants/cli-client-flag.constant.js';
import {
  buildCliWriteContext,
  withPetstoreCliModule,
} from '../test-support/cli-write-context.spec-support.js';
import { CliRootCommandService } from './cli-root-command.service.js';

/** A fixture under `test/fixtures/`. */
const toFixturePath = (name: string): string =>
  fileURLToPath(new URL(`../../../../../test/fixtures/${name}/`, import.meta.url));
const service = new CliRootCommandService();
let petstoreModel: ISdkModel;
let acmeModel: ISdkModel;

beforeAll(async () => {
  petstoreModel = withPetstoreCliModule(
    await buildFixtureModel(toFixturePath('openapi/petstore-v3'), ['go', 'cli'], 'openapi.json'),
  );
  acmeModel = await buildFixtureModel(toFixturePath('cli'), ['go', 'cli']);
});

/** Writes `cmd.go` for a model. */
const writeCommandFile = (model: ISdkModel): string =>
  service.buildFile(buildCliWriteContext(model)).content;

/** The acme model with its first client option changed. */
function withFirstOption(changes: Partial<IClientOptionModel>): ISdkModel {
  const [first, ...others] = acmeModel.client.options;
  if (first === undefined) {
    throw new Error('the CLI fixture has no client option');
  }
  return {
    ...acmeModel,
    client: { ...acmeModel.client, options: [{ ...first, ...changes }, ...others] },
  };
}

describe('CliRootCommandService (M10 task 804)', () => {
  it('writes the petstore-v3 root command', () => {
    const file = service.buildFile(buildCliWriteContext(petstoreModel));

    expect(file.path).toBe('pkg/cmd/cmd.go');
    expect(file.content).toMatchSnapshot();
  });

  it('writes the same bytes on a second run, with LF line ends (P3)', () => {
    expect(writeCommandFile(petstoreModel)).toBe(writeCommandFile(petstoreModel));
    expect(writeCommandFile(petstoreModel)).not.toContain('\r');
  });

  it('sorts its imports as gofmt does, wherever the module path falls', () => {
    const context = buildCliWriteContext(petstoreModel);
    const { content } = service.buildFile({
      ...context,
      identity: { ...context.identity, modulePath: 'go.petstore.example/cli' },
    });

    expect(content).toContain(
      '\t"github.com/urfave/cli/v3"\n\t"go.petstore.example/cli/internal/autocomplete"\n\t"go.petstore.example/cli/internal/debugmiddleware"\n)',
    );
  });

  it('adds --environment only for several environments', () => {
    const acmeFile = writeCommandFile(acmeModel);

    expect(acmeFile).toContain('var environments = []string{"production", "sandbox"}');
    expect(acmeFile).toContain('Validator: validateEnvironment,');
    expect(writeCommandFile(petstoreModel)).not.toContain('nvironment(');
    const templated: ISdkModel = {
      ...acmeModel,
      client: {
        ...acmeModel.client,
        environments: [
          ...acmeModel.client.environments.slice(0, 1),
          { name: 'regional', baseUrl: 'https://{region}.acme.example' },
        ],
      },
    };
    expect(writeCommandFile(templated)).not.toContain('"environment"');
  });

  it('sources each credential flag from its read_env', () => {
    const file = writeCommandFile(petstoreModel);

    expect(file).toMatch(/Name: +"api-key",\n.*\n\t+Sources: cli\.EnvVars\("PETSTORE_API_KEY"\),/u);
    expect(file).toMatch(
      /Name: +"petstore-auth-value",\n.*\n\t+Sources: cli\.EnvVars\("PETSTORE_OAUTH_TOKEN"\),/u,
    );
  });

  it('writes an option with no read_env without a source', () => {
    expect(writeCommandFile(withFirstOption({ environmentVariable: null }))).not.toContain(
      'ACME_API_KEY',
    );
  });

  it('keeps a client option off the names of the root flags', () => {
    const file = writeCommandFile(withFirstOption({ name: 'format' }));

    expect(file).toContain('"client-format"');
    expect(file.match(/Name: +"format",/gu)).toHaveLength(1);
  });

  it('gives each client option a flag of its own', () => {
    const [option] = acmeModel.client.options;
    if (option === undefined) {
      throw new Error('the CLI fixture has no client option');
    }
    const names = ['debug', 'client_debug', 'apiKey', 'api_key'];
    const clashing: ISdkModel = {
      ...acmeModel,
      client: { ...acmeModel.client, options: names.map((name) => ({ ...option, name })) },
    };

    expect(listClientFlags(clashing).map(({ flagName }) => flagName)).toEqual([
      'client-debug',
      'client-debug-2',
      'api-key',
      'api-key-2',
    ]);
    expect(writeCommandFile(clashing).match(/"(?:client-debug|api-key)(?:-2)?"/gu)).toEqual([
      '"client-debug"',
      '"client-debug-2"',
      '"api-key"',
      '"api-key-2"',
    ]);
  });

  it('lists the global flags in the pins’ order', () => {
    const names = [
      ...(writeCommandFile(acmeModel).split('Commands: []*cli.Command{')[0] ?? '').matchAll(
        /Name: +"([^"]+)",\n\t+Usage/gu,
      ),
    ].map(([, name]) => name);

    expect(names).toEqual([
      'acme-cli',
      'debug',
      'base-url',
      'format',
      'format-error',
      'transform',
      'transform-error',
      'raw-output',
      'api-key',
      'webhook-secret',
      'environment',
    ]);
  });

  it('names every credential once, for the debug log and the error messages alike', () => {
    const [scheme] = acmeModel.client.securitySchemes;
    const [option, ...others] = acmeModel.client.options;
    if (scheme === undefined || option === undefined) {
      throw new Error('the CLI fixture has no credential');
    }
    const apiKey = { ...scheme, kind: SecuritySchemeKind.apiKey };
    const queryTransport = { location: OptionTransportLocation.query, name: 'api_key' };
    const file = writeCommandFile({
      ...acmeModel,
      client: {
        ...acmeModel.client,
        securitySchemes: [
          scheme,
          { ...apiKey, apiKeyName: 'api_key', apiKeyLocation: ParameterLocation.query },
          { ...apiKey, apiKeyName: 'X-Api-Key', apiKeyLocation: ParameterLocation.header },
        ],
        options: [
          { ...option, transport: { ...queryTransport, name: 'token' } },
          ...others.map((other) => ({ ...other, transport: queryTransport })),
        ],
      },
    });

    expect(file).toContain(
      '\tHeaders:     []string{"Authorization", "X-Api-Key"},\n\tQueryParams: []string{"api_key", "token"},\n',
    );
    expect(file.match(/"api_key"/gu)).toHaveLength(1);
  });

  it('takes the default formats from the config', () => {
    const { cliTarget } = acmeModel;
    if (cliTarget === null) {
      throw new Error('the CLI fixture has no targets.cli');
    }
    const file = writeCommandFile({
      ...acmeModel,
      cliTarget: {
        ...cliTarget,
        defaultFormat: CliOutputFormat.yaml,
        defaultErrorFormat: CliOutputFormat.pretty,
      },
    });

    expect(file).toMatch(/Name: +"format",\n.*\n\t+Value: +"yaml",/u);
    expect(file).toMatch(/Name: +"format-error",\n.*\n\t+Value: +"pretty",/u);
  });

  it('writes the compressed man page to man/ unless told otherwise (D207)', () => {
    const file = writeCommandFile(petstoreModel);

    expect(file).toMatch(/Name: +"output",\n.*\n.*\n\t+Value: +"man",/u);
    expect(file).toContain('filepath.Join(cmd.String("output"), "man1")');
    expect(file).toContain('\tif cmd.Bool("text") {\n');
  });

  it('takes a format in any case', () => {
    expect(writeCommandFile(petstoreModel)).toContain(
      'if !slices.Contains(OutputFormats, strings.ToLower(format)) {',
    );
  });

  it('marks a deprecated resource on its group (P1)', () => {
    const [accounts, ...others] = acmeModel.resources;
    if (accounts === undefined) {
      throw new Error('the CLI fixture has no resource');
    }
    const deprecation = { defaultMessage: 'Use members.', byTarget: [] };
    const file = writeCommandFile({
      ...acmeModel,
      resources: [{ ...accounts, deprecation }, ...others],
    });

    expect(file).toMatch(/Name: +"accounts",\n\t+Usage: +"\(deprecated: Use members\.\)",\n/u);
    expect(file.match(/deprecated/gu)).toHaveLength(1);
  });

  it('puts the $client commands at the root, before the groups', () => {
    const file = writeCommandFile(acmeModel);

    expect(file).toContain('\t\t\t&clientHealth,\n\t\t\t{\n\t\t\t\tName:     "accounts",');
    expect(file).toContain('Name:     "accounts:card-programs",');
  });
});
