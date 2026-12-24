import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IUnwritableShape } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

/** The notes spec: `__SCHEMES__` is filled with the security schemes of each case. */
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
__SCHEMES__
__SECURITY__`;

/**
 * The notes config, with the options of each case.
 *
 * @param options - the `client_settings.opts` lines.
 * @returns the config.
 */
function buildConfig(options: string): string {
  return `organization: { name: noteco }
environments:
  production: https://api.notes.invalid
settings:
  per_endpoint_security: false
client_settings:
  opts:
${options}
resources:
  notes:
    models:
      note: Note
    methods:
      retrieve: get /notes/{note_id}
targets:
  go: { package_name: noteco, options: { go_module_path_override: example.invalid/noteco-go, enable_v2: true } }
`;
}

describe('GoSecuritySchemeShapeService (M5c task 458)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-scheme-shapes-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Lists what the writer refuses of a set of schemes.
   *
   * @param schemes - the `components.securitySchemes` lines.
   * @param options - the `client_settings.opts` lines.
   * @param security - the root `security` lines, or none.
   * @returns the descriptions of the refused shapes.
   */
  async function listRefusals(schemes: string, options: string, security = ''): Promise<string[]> {
    const shapes = await listShapes(schemes, options, security);
    return shapes.map(({ description }) => description);
  }

  async function listShapes(
    schemes: string,
    options: string,
    security: string,
  ): Promise<readonly IUnwritableShape[]> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(
      join(directory, 'openapi.yml'),
      notesSpec.replace('__SCHEMES__', schemes).replace('__SECURITY__', security),
    );
    writeFileSync(join(directory, 'stainless.yml'), buildConfig(options));
    const model = await buildFixtureModel(directory, ['go']);
    return goWriter.inspect(model).shapes;
  }

  it('writes a bearer token with a header and a query key, and refuses basic credentials beside the bearer token', async () => {
    const schemes = [
      '    BearerAuth: { type: http, scheme: bearer }',
      '    HeaderKey: { type: apiKey, in: header, name: X-Notes-Key }',
      '    QueryKey: { type: apiKey, in: query, name: key }',
      '    BasicAuth: { type: http, scheme: basic }',
    ].join('\n');
    const options = [
      '    token: { type: string, nullable: true, auth: { security_scheme: BearerAuth } }',
      '    header_key: { type: string, nullable: true, auth: { security_scheme: HeaderKey } }',
      '    query_key: { type: string, nullable: true, auth: { security_scheme: QueryKey } }',
      '    username: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: username } }',
      '    password: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: password } }',
    ].join('\n');

    expect(await listRefusals(schemes, options)).toEqual([
      'security scheme BasicAuth: it writes the authorization header that scheme BearerAuth also writes',
    ]);
  });

  it('refuses two schemes that write one header, naming the first', async () => {
    const schemes = [
      '    KeyOne: { type: apiKey, in: header, name: X-Key }',
      '    KeyTwo: { type: apiKey, in: header, name: x-key }',
    ].join('\n');
    const options = [
      '    one: { type: string, nullable: true, auth: { security_scheme: KeyOne } }',
      '    two: { type: string, nullable: true, auth: { security_scheme: KeyTwo } }',
    ].join('\n');

    expect(await listRefusals(schemes, options)).toEqual([
      'security scheme KeyTwo: it writes the x-key header that scheme KeyOne also writes',
    ]);
  });

  it('refuses an API key in a cookie, and a scheme_keyword on an API key', async () => {
    const schemes = [
      '    CookieKey: { type: apiKey, in: cookie, name: session }',
      '    KeyWord: { type: apiKey, in: header, name: X-Key, x-stainless-auth: { scheme_keyword: Token } }',
    ].join('\n');
    const options = [
      '    cookie: { type: string, nullable: true, auth: { security_scheme: CookieKey } }',
      '    word: { type: string, nullable: true, auth: { security_scheme: KeyWord } }',
    ].join('\n');

    expect(await listRefusals(schemes, options)).toEqual([
      'security scheme CookieKey: an API key in a cookie',
      'security scheme KeyWord: x-stainless-auth applies to http schemes only (scheme_keyword) and to basic only (disable_base64)',
    ]);
  });

  it('refuses a scheme that two options supply, naming both', async () => {
    const schemes = '    BearerAuth: { type: http, scheme: bearer }';
    const options = [
      '    first: { type: string, nullable: true, auth: { security_scheme: BearerAuth } }',
      '    second: { type: string, nullable: true, auth: { security_scheme: BearerAuth } }',
    ].join('\n');

    expect(await listRefusals(schemes, options)).toEqual([
      'security scheme BearerAuth: options first and second both supply it, and the last applied would win',
    ]);
  });

  it('refuses the operations that need credentials no option supplies, naming one', async () => {
    const schemes = [
      '    BearerAuth: { type: http, scheme: bearer }',
      '    KeyOne: { type: apiKey, in: header, name: X-Key }',
    ].join('\n');
    const options = '    one: { type: string, nullable: true, auth: { security_scheme: KeyOne } }';
    const security = 'security:\n  - BearerAuth: []\n';

    expect(await listRefusals(schemes, options, security)).toEqual([
      'client: 1 operation(s) require credentials that no client option supplies, for example notes.retrieve (one of: BearerAuth). Schemes with no option: BearerAuth. Bind a client option to each scheme of one alternative with client_settings.opts.<name>.auth: { security_scheme: <scheme> }',
    ]);
    expect(
      await listRefusals(schemes, options, 'security:\n  - BearerAuth: []\n  - KeyOne: []\n'),
    ).toEqual([]);
  });

  it('names the unbound schemes and the option to bind in the message, not only in detail (task 1312 fix round I-1)', async () => {
    const schemes = [
      '    BearerAuth: { type: http, scheme: bearer }',
      '    KeyOne: { type: apiKey, in: header, name: X-Key }',
    ].join('\n');
    const options = '    one: { type: string, nullable: true, auth: { security_scheme: KeyOne } }';
    const shapes = await listShapes(schemes, options, 'security:\n  - BearerAuth: []\n');

    expect(shapes.map(({ subject, userPhrase }) => ({ subject, userPhrase }))).toEqual([
      {
        subject: undefined,
        userPhrase:
          'some operations need security schemes no client option is bound to; bind one to each with client_settings.opts.<name>.auth: { security_scheme: <scheme> } (`BearerAuth`)',
      },
    ]);
  });
});
