import {
  type IClientOptionModel,
  type ISdkModel,
  OptionTransportLocation,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildAuthFixtureModel } from '../../test/auth-fixture-model.js';
import { buildConformanceFixtureModel, buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  createTestResourceFileService,
  createTestTypesServices,
  skeletonFixtureDirectory,
  withPythonPackage,
} from './python-fixture.spec-support.js';
import { fileURLToPath } from 'node:url';

/** The writer's resource fixture: one GET and one POST method. */
const resourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/resources/', import.meta.url),
);

/** Writes the SDK of a model and returns one file's content. */
async function writeFileOf(model: ISdkModel, path: string): Promise<string> {
  const files: readonly IOutputFile[] = await createTestPythonModule().pythonWriter.write(model, {
    generatorVersion: '0.0.0-spec',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

/** Counts the times a text occurs. */
const countOf = (text: string, part: string): number => text.split(part).length - 1;

describe('the client headers, idempotency header and log names (M5a task 415)', () => {
  let model: ISdkModel;
  let resourcesModel: ISdkModel;

  beforeAll(async () => {
    model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    resourcesModel = await buildFixtureModel(resourcesFixtureDirectory, ['python']);
  });

  it('reads <PREFIX>_CUSTOM_HEADERS in both constructors, the explicit default_headers winning', async () => {
    const client = await writeFileOf(model, 'src/acme/_client.py');

    expect(countOf(client, 'os.environ.get("ACME_CUSTOM_HEADERS")')).toBe(2);
    expect(
      countOf(
        client,
        'default_headers = {**parsed, **(default_headers if is_mapping_t(default_headers) else {})}',
      ),
    ).toBe(2);
    expect(client).toContain('is_mapping_t');
    expect(client.indexOf('ACME_CUSTOM_HEADERS')).toBeLessThan(client.indexOf('super().__init__('));
  });

  it('writes no idempotency header, omit attribute or log names for a client that sets none', async () => {
    const client = await writeFileOf(model, 'src/acme/_client.py');

    expect(client).not.toContain('_idempotency_header');
    expect(client).not.toContain('_omit_stainless_headers');
    expect(client).not.toContain('register_credential_names');
    expect(client).toContain('"X-Stainless-Async": "false"');
  });

  it('sets the configured idempotency header on both clients, after the base constructor', async () => {
    const withHeader: ISdkModel = {
      ...model,
      client: { ...model.client, idempotencyHeader: 'Idempotency-Key' },
    };
    const client = await writeFileOf(withHeader, 'src/acme/_client.py');

    expect(countOf(client, 'self._idempotency_header = "Idempotency-Key"')).toBe(2);
    expect(client.indexOf('super().__init__(')).toBeLessThan(
      client.indexOf('self._idempotency_header'),
    );
  });

  it('gives a POST method an idempotency_key keyword, and no GET method one, when the header is set', async () => {
    const withHeader: ISdkModel = {
      ...resourcesModel,
      client: { ...resourcesModel.client, idempotencyHeader: 'Idempotency-Key' },
    };
    const cards = await writeFileOf(withHeader, 'src/acme/resources/cards.py');
    const withoutHeader = await writeFileOf(resourcesModel, 'src/acme/resources/cards.py');

    expect(countOf(cards, 'idempotency_key: str | None = None,')).toBe(2);
    expect(countOf(cards, 'idempotency_key=idempotency_key')).toBe(2);
    expect(withoutHeader).not.toContain('idempotency_key');
  });

  it('turns the X-Stainless headers off for omit_stainless_headers, and leaves the User-Agent', async () => {
    const quiet: ISdkModel = {
      ...model,
      client: { ...model.client, isStainlessHeadersOmitted: true },
    };
    const client = await writeFileOf(quiet, 'src/acme/_client.py');

    expect(countOf(client, '    _omit_stainless_headers = True')).toBe(2);
    expect(client).not.toContain('X-Stainless-Async');
    expect(client).toContain('**self._custom_headers,');
  });

  it('writes the config default headers, then each option sent in a header, in default_headers, under omit_stainless_headers too (task 435)', async () => {
    const [apiKey] = model.client.options;
    if (apiKey === undefined) {
      throw new Error('the skeleton fixture has an api_key option');
    }
    const headerOption = (
      name: string,
      header: string,
      isRequired: boolean,
    ): IClientOptionModel => ({
      ...apiKey,
      name,
      environmentVariable: null,
      securitySchemeName: null,
      credentialRole: null,
      isRequired,
      transport: { location: OptionTransportLocation.header, name: header },
    });
    const withHeaders: ISdkModel = {
      ...model,
      client: {
        ...model.client,
        isStainlessHeadersOmitted: true,
        defaultHeaders: [{ name: 'Acme-Version', value: '2024-01-01' }],
        options: [
          apiKey,
          headerOption('organization', 'Acme-Organization', false),
          headerOption('workspace', 'Acme-Workspace', true),
        ],
      },
    };
    const client = await writeFileOf(withHeaders, 'src/acme/_client.py');

    expect(
      countOf(
        client,
        [
          '            **super().default_headers,',
          '            "Acme-Version": "2024-01-01",',
          '            "Acme-Organization": self.organization if self.organization is not None else Omit(),',
          '            "Acme-Workspace": self.workspace,',
          '            **self._custom_headers,',
        ].join('\n'),
      ),
    ).toBe(2);
    expect(countOf(client, '    organization: str | None\n')).toBe(2);
    expect(countOf(client, '        self.workspace = workspace\n')).toBe(2);
    expect(client).not.toContain('register_credential_names');
  });

  it('reads idempotency_key and the omit flag from the real client-quiet config', async () => {
    const quiet = withPythonPackage(await buildConformanceFixtureModel('client-quiet'), 'acme');
    const { pythonLayoutService } = createTestTypesServices();
    const location = pythonLayoutService
      .listWrittenResources(quiet)
      .find(({ resource }) => resource.name === 'cards');
    if (location === undefined) {
      throw new Error('no cards resource');
    }
    const create = location.resource.methods.filter(({ name }) => name === 'create');
    const file = createTestResourceFileService().buildResourceFile(
      quiet,
      { ...location, resource: { ...location.resource, methods: create } },
      createTestTypesServices().modelFileService.mapModelsByName(quiet),
    );

    expect([quiet.client.idempotencyHeader, quiet.client.isStainlessHeadersOmitted]).toEqual([
      'Idempotency-Key',
      true,
    ]);
    expect(file.content).toContain('idempotency_key: str | None = None,');
  });

  it('registers the header and query names the schemes send a key in, not Authorization', async () => {
    const auth = await buildAuthFixtureModel('auth');
    const client = await writeFileOf(auth, 'src/acme/_client.py');

    expect(client).toContain('from ._utils._logs import register_credential_names');
    expect(client).toMatch(
      /register_credential_names\(\s*headers=\[[^\]]*\],\s*queries=\["api_key"\]/,
    );
    expect(client).not.toMatch(/register_credential_names\([^)]*"Authorization"/);
  });
});
