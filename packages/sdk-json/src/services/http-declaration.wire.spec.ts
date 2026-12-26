import type {
  ISdkJson,
  ISdkJsonHttpMethodDeclaration,
  ISdkJsonTypeDeclaration,
} from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildInlineSdkJson } from '../../test/fixture-sdk-json.js';

const specYaml = `
openapi: 3.0.3
info: { title: Wire API, version: 1.0.0 }
paths:
  /open:
    post:
      requestBody: { required: true, content: { application/json: { schema: { type: object, required: [name], properties: { name: { type: string } }, additionalProperties: true } } } }
      responses: { '202': { description: Accepted. } }
  /form:
    post:
      requestBody: { required: true, content: { application/x-www-form-urlencoded: { schema: { type: object, properties: { a: { type: string } } } } } }
      responses: { '201': { description: Created., content: { application/vnd.acme+json: { schema: { $ref: '#/components/schemas/User' } } } } }
  /text:
    post:
      requestBody: { required: true, content: { text/plain: { schema: { type: string } } } }
      responses:
        '200': { description: Text., content: { text/plain: { schema: { type: string } } } }
        '418': { description: Teapot., content: { text/plain: { schema: { type: string } } } }
  /undecided:
    get:
      responses: { default: { description: A problem., content: { application/problem+json: { schema: { $ref: '#/components/schemas/Problem' } } } } }
  /mix:
    post:
      requestBody: { required: true, content: { application/json: { schema: { allOf: [{ $ref: '#/components/schemas/Mix' }, { type: object, properties: { d: { type: string } } }] } } } }
      responses: { '200': { description: Derived., content: { application/json: { schema: { $ref: '#/components/schemas/Derived' } } } } }
  /list:
    get:
      parameters:
        - { name: ids, in: query, style: form, explode: false, schema: { type: array, items: { type: string } } }
        - { name: filter, in: query, style: deepObject, explode: true, schema: { type: object, properties: { a: { type: string } } } }
        - { name: where, in: query, content: { application/json: { schema: { type: object, properties: { a: { type: string } } } } } }
        - { name: usual, in: query, schema: { type: array, items: { type: string } } }
        - { name: size, in: query, schema: { type: string, default: '20' } }
        - { name: status, in: query, explode: false, schema: { allOf: [{ $ref: '#/components/schemas/Status' }], description: Which ones. } }
      responses: { '200': { description: A list., content: { application/json: { schema: { type: object, properties: { state: { allOf: [{ $ref: '#/components/schemas/Status' }] } } } } } } }
  /user:
    put:
      requestBody: { required: true, content: { application/json: { schema: { type: object, required: [user], properties: { user: { $ref: '#/components/schemas/User' } } } } } }
      responses: { '204': { description: Done. } }
  /many:
    get:
      responses:
        '200': { description: Found., content: { application/json: { schema: { $ref: '#/components/schemas/User' } } } }
        '202': { description: Still looking., content: { application/json: { schema: { type: object, properties: { retry: { type: integer } } } } } }
        '203': { description: A note., content: { text/plain: { schema: { type: string } } } }
        '204': { description: Nothing there. }
        '304': { description: Not changed. }
        '404': { description: No such thing. }
  /moved:
    get:
      responses: { '302': { description: The address is in Location. } }
  /offers:
    post:
      requestBody: { required: true, content: { application/xml: { schema: { $ref: '#/components/schemas/Mix' } }, application/json: { schema: { $ref: '#/components/schemas/Mix' } } } }
      responses:
        '200': { description: The offer., content: { application/json: { schema: { $ref: '#/components/schemas/User' } }, application/xml: { schema: { $ref: '#/components/schemas/User' } } } }
        '201': { description: A new offer., content: { application/json: { schema: { $ref: '#/components/schemas/User' } }, text/csv: { schema: { type: string } } } }
  /attach:
    post:
      requestBody: { required: true, content: { multipart/form-data: { schema: { type: object, description: The scan and its label., properties: { scan: { $ref: '#/components/schemas/Scan' } }, oneOf: [{ type: object, properties: { b: { type: string } } }, { type: object, properties: { c: { type: string } } }] } } } }
      responses: { '204': { description: Kept. } }
components:
  schemas:
    Scan: { type: object, properties: { file: { type: string, format: binary } } }
    User:
      type: object
      required: [id, password]
      properties: { id: { type: string, readOnly: true }, password: { type: string, writeOnly: true }, name: { type: string } }
    Status: { type: string, enum: [open, closed], default: open }
    Problem: { type: object, properties: { code: { type: string } } }
    Mix: { type: object, properties: { a: { type: string } }, oneOf: [{ type: object, properties: { b: { type: string } } }, { type: object, properties: { c: { type: string } } }] }
    Derived: { allOf: [{ $ref: '#/components/schemas/Mix' }, { type: object, properties: { e: { type: string } } }] }
`;

const configYaml = `
organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  things:
    models: { user: User, mix: Mix, derived: Derived, scan: Scan }
    methods:
      open: post /open
      form: post /form
      text: { endpoint: post /text, body_param_name: content }
      undecided: get /undecided
      mix: post /mix
      user: put /user
      list: get /list
      many: get /many
      moved: get /moved
      offers: post /offers
      attach: { endpoint: post /attach, body_param_name: upload }
targets:
  typescript: { package_name: acme }
`;

let sdkJson: ISdkJson;

/** Finds the path of a method. */
const toPath = (name: string): string => `(resource) things > (method) ${name}`;

/** Finds an HTTP declaration. */
function find(path: string): ISdkJsonTypeDeclaration {
  const declaration = sdkJson.decls.http?.[path];
  if (declaration === undefined) {
    throw new Error(`no declaration ${path}`);
  }
  return declaration as ISdkJsonTypeDeclaration;
}

/** Lists the names of a declaration's children, or their types where they have none. */
const listChildren = (path: string): Array<string | undefined> =>
  find(path).children.map((child) => find(child).ident ?? find(child).typeText);

beforeAll(async () => {
  sdkJson = await buildInlineSdkJson(specYaml, configYaml);
}, 120_000);

describe('what an HTTP page must not leave out', () => {
  it('has a row for a body the SDK model cannot describe, and no snippet without it', () => {
    const body = find(`${toPath('open')} > (param) body`);
    expect(body).toMatchObject({
      typeText: 'any',
      optional: false,
      mediaType: 'application/json',
    });
    expect(body.docstring).toContain('stainlex cannot describe');
    expect(sdkJson.snippets['http.curl']?.[toPath('open')]).toBeUndefined();
    expect(sdkJson.snippets['http.curl']?.[toPath('mix')]).toBeDefined();
  });

  it('says how a body and a response are encoded, and the status', () => {
    expect(find(`${toPath('form')} > (param) body`)).toMatchObject({
      typeText: 'object',
      mediaType: 'application/x-www-form-urlencoded',
    });
    expect(find(`${toPath('text')} > (param) body`).mediaType).toBe('text/plain');
    expect(find(`${toPath('form')} > (response)`)).toMatchObject({
      typeText: 'User',
      status: '201',
      mediaType: 'application/vnd.acme+json',
    });
  });

  it('has a row for a response without a body', () => {
    const response = find(`${toPath('open')} > (response)`);
    expect(response).toMatchObject({ typeText: 'no body', status: '202' });
    expect(response.mediaType).toBeUndefined();
  });

  it('gives the media type of an error body, one that is not JSON among them', () => {
    expect(sdkJson.resources.things?.methods.text?.errorResponses).toEqual([
      { status: '418', mediaType: 'text/plain', description: 'Teapot.', declaration: null },
    ]);
  });

  it('shows a response declared only as default, which may be the success', () => {
    expect(find(`${toPath('undecided')} > (response)`)).toMatchObject({
      typeText: 'Problem',
      status: 'default',
      mediaType: 'application/problem+json',
      docstring: 'A problem.',
    });
    expect(listChildren(`${toPath('undecided')} > (response)`)).toEqual(['code']);
    expect(sdkJson.resources.things?.methods.undecided?.errorResponses).toEqual([]);
  });
});

describe('a call with more than one answer or encoding', () => {
  /** Lists the rows of what a method responds with. */
  const listRows = (name: string): ISdkJsonTypeDeclaration[] =>
    (
      sdkJson.decls.http?.[toPath(name)] as ISdkJsonHttpMethodDeclaration | undefined
    )?.responseChildren.map(find) ?? [];

  it('has a row for each success and each redirect, and none for an error', () => {
    expect(
      listRows('many').map(({ status, typeText, docstring }) => [status, typeText, docstring]),
    ).toEqual([
      ['200', 'User', undefined],
      ['202', 'object', 'Still looking.'],
      ['203', 'string', 'A note.'],
      ['204', 'no body', 'Nothing there.'],
      ['304', 'no body', 'Not changed.'],
    ]);
    expect(listChildren(`${toPath('many')} > (response) 2`)).toEqual(['retry']);
    expect(
      sdkJson.resources.things?.methods.many?.errorResponses.map(({ status }) => status),
    ).toEqual(['404']);
  });

  it('shows a call that only redirects', () => {
    expect(listRows('moved')).toMatchObject([
      { status: '302', typeText: 'no body', docstring: 'The address is in Location.' },
    ]);
  });

  it('names the other media types of a request body and of each response', () => {
    expect(find(`${toPath('offers')} > (param) body`)).toMatchObject({
      mediaType: 'application/json',
      otherMediaTypes: ['application/xml'],
    });
    expect(
      listRows('offers').map(({ mediaType, otherMediaTypes }) => [mediaType, otherMediaTypes]),
    ).toEqual([
      ['application/json', ['application/xml']],
      ['application/json', ['text/csv']],
    ]);
    expect(find(`${toPath('form')} > (param) body`).otherMediaTypes).toBeUndefined();
    expect(find(`${toPath('form')} > (response)`).otherMediaTypes).toBeUndefined();
  });

  it('keeps the description of a body before the sentence on what it cannot show', () => {
    const { docstring = '' } = find(`${toPath('attach')} > (param) body`);
    const [description, sentence] = docstring.split('\n\n');
    expect(description).toBe('The scan and its label.');
    expect(sentence).toContain('This body holds a file inside a model');
  });
});

describe('a composed model, and a field sent one way only', () => {
  it.each([
    [`${toPath('mix')} > (param) body`, ['a', 'd', 'object or object']],
    [`${toPath('mix')} > (response)`, ['a', 'e', 'object or object']],
  ])('keeps the oneOf part of a model that %s composes', (path, expected) => {
    expect(listChildren(path)).toEqual(expected);
    const [union = ''] = find(path).children.slice(2);
    expect(find(union).children.map(listChildren)).toEqual([['b'], ['c']]);
  });

  it('marks what only the server sets, and what no response has', () => {
    const user = `${toPath('user')} > (param) body > (property) user`;
    const [id, password, name] = ['id', 'password', 'name'].map((field) =>
      find(find(user).children.find((path) => find(path).ident === field) ?? ''),
    );
    expect(id).toMatchObject({ readOnly: true });
    expect(id?.writeOnly).toBeUndefined();
    expect(password).toMatchObject({ writeOnly: true });
    expect([name?.readOnly, name?.writeOnly]).toEqual([undefined, undefined]);
  });
});

describe('parameters and defaults', () => {
  const query = `${toPath('list')} > (param) query > (property)`;

  it('says how a list or an object is written, when not in the default way', () => {
    expect(find(`${query} ids`).parameterStyle).toBe('style: form, explode: false');
    expect(find(`${query} filter`).parameterStyle).toBe('style: deepObject, explode: true');
    expect(find(`${query} where`)).toMatchObject({ mediaType: 'application/json' });
    expect(find(`${query} usual`).parameterStyle).toBeUndefined();
    expect(find(`${query} status`).parameterStyle).toBeUndefined();
  });

  it('gives a string default as JSON too, and finds one behind a single allOf', () => {
    expect(find(`${query} size`)).toMatchObject({
      constraints: { default: '20' },
      defaultJson: '"20"',
    });
    expect(find(`${query} status`)).toMatchObject({ constraints: { default: 'open' } });
    expect(find(`${toPath('list')} > (response) > (property) state`)).toMatchObject({
      constraints: { default: 'open' },
    });
  });
});
