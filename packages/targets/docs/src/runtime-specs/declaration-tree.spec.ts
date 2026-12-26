import { describe, expect, it } from 'vitest';

import type { IDocsDeclaration } from '../../runtime/interfaces/i-docs-sdk-json.js';
import type { IDeclarationNode } from '../../runtime/interfaces/i-declaration-node.js';
import { buildDeclarationNodes, listNodeFlags } from '../../runtime/lib/declaration-tree.js';
import { printDeclarationTree } from '../../runtime/lib/markdown-tree.js';

const petModel = '(resource) pets > (model) pet';

const declarations: Readonly<Record<string, IDocsDeclaration>> = {
  body: {
    ident: 'body',
    typeText: 'PetCreateParams',
    optional: false,
    children: ['name', 'owner', 'kind', 'parent'],
  },
  name: {
    key: 'name',
    typeText: 'string',
    optional: false,
    docstring: 'The *name*.',
    constraints: { minLength: 1, pattern: '^a' },
  },
  owner: {
    key: 'owner',
    typeText: 'Owner | null',
    optional: true,
    nullable: true,
    children: ['email'],
  },
  email: { key: 'email', typeText: 'string', deprecated: 'Use phone.' },
  kind: {
    key: 'kind',
    typeText: "'cat' | 'dog'",
    childrenParentSchema: 'enum',
    children: ['cat', 'dog'],
    deprecated: true,
  },
  cat: { typeText: "'cat'" },
  dog: { ident: 'KindDog', value: 'dog' },
  parent: { key: 'parent', typeText: 'Pet', modelPath: petModel, children: ['name', 'parent'] },
  [`${petModel} > (schema)`]: { ident: 'Pet', children: ['name', 'parent'] },
  adoption: { ident: 'body', typeText: 'PetAdoptParams', children: ['pet'] },
  pet: { key: 'pet', typeText: 'PetParam', modelPath: petModel, children: ['name', 'parent'] },
  response: { typeText: 'Pet', modelPath: petModel, children: ['name', 'parent'] },
  union: { ident: 'Animal', childrenParentSchema: 'union', children: ['parent', 'owner'] },
  problem: { typeText: 'Problem', schemaPath: '(schema) Problem', children: ['code', 'cause'] },
  code: { ident: 'code', typeText: 'string' },
  form: {
    ident: 'body',
    typeText: 'any',
    optional: false,
    mediaType: 'application/x-www-form-urlencoded',
    docstring: 'Not described.',
  },
  serverSet: { ident: 'id', typeText: 'string', optional: false, readOnly: true },
  callerSet: { ident: 'password', typeText: 'string', optional: false, writeOnly: true },
  limit: { ident: 'limit', constraints: { default: '20' }, defaultJson: '"20"' },
  cursor: { ident: 'cursor', constraints: { default: '' }, defaultJson: '""' },
  tags: {
    ident: 'tags',
    constraints: { default: '["new"]' },
    parameterStyle: 'style: form, explode: false',
  },
  accepted: { typeText: 'no body', status: '202' },
  offer: {
    typeText: 'Offer',
    mediaType: 'application/json',
    otherMediaTypes: ['application/xml', 'text/csv'],
  },
  cause: {
    ident: 'cause',
    typeText: 'Problem',
    schemaPath: '(schema) Problem',
    children: ['code', 'cause'],
  },
  '(schema) Problem': { ident: 'Problem', children: ['code', 'cause'] },
  loop: { key: 'loop', typeText: 'Loop', children: ['loop', 'name'] },
};

const build = (...paths: string[]): IDeclarationNode[] =>
  buildDeclarationNodes(paths, declarations, (path) =>
    path === petModel ? '/api/typescript/resources/pets/#model-pet' : undefined,
  );

const names = (nodes: readonly IDeclarationNode[]): Array<string | undefined> =>
  nodes.map(({ name }) => name);

describe('buildDeclarationNodes (M20 task 1549)', () => {
  it('keeps the shared field order', () => {
    const [body] = build('body');
    expect(body).toMatchObject({ name: 'body', typeText: 'PetCreateParams', isOptional: false });
    expect(names(body?.children ?? [])).toEqual(['name', 'owner', 'kind', 'parent']);
  });

  it('carries flags, constraints, the description and the deprecation message', () => {
    const [name, owner, kind] = build('body')[0]?.children ?? [];
    expect(name).toMatchObject({
      description: 'The *name*.',
      constraints: ['minLength: 1', 'pattern: ^a'],
    });
    expect(owner).toMatchObject({ isOptional: true, isNullable: true, isDeprecated: false });
    expect(owner?.children[0]).toMatchObject({
      isDeprecated: true,
      deprecationMessage: 'Use phone.',
    });
    expect(kind).toMatchObject({ isDeprecated: true, deprecationMessage: undefined });
  });

  it('lists an enum’s values and gives it no children', () => {
    const kind = build('kind')[0];
    expect(kind?.enumValues).toEqual(["'cat'", 'KindDog = "dog"']);
    expect(kind?.children).toEqual([]);
  });

  it('expands a model below the top row, and links the models inside it', () => {
    const pet = build('adoption')[0]?.children[0];
    expect(pet?.typeHref).toBe('/api/typescript/resources/pets/#model-pet');
    expect(names(pet?.children ?? [])).toEqual(['name', 'parent']);
    expect(pet?.children[1]).toMatchObject({ name: 'parent', children: [] });
  });

  it('links the models inside a model’s own section', () => {
    const [pet] = build(`${petModel} > (schema)`);
    expect(names(pet?.children ?? [])).toEqual(['name', 'parent']);
    expect(pet?.children[1]?.children).toEqual([]);
  });

  it('expands the model a method responds with, and links the models inside it', () => {
    const [response] = build('response');
    expect(names(response?.children ?? [])).toEqual(['name', 'parent']);
    expect(response?.children[1]).toMatchObject({
      typeHref: '/api/typescript/resources/pets/#model-pet',
      children: [],
    });
  });

  it('expands a schema that is no model where it is met first, and says so after that', () => {
    const [problem, again] = build('problem', 'problem');
    expect(names(problem?.children ?? [])).toEqual(['code', 'cause']);
    expect(problem?.children[1]).toMatchObject({ shownSchema: 'Problem', children: [] });
    expect(names(again?.children ?? [])).toEqual(['code', 'cause']);
    expect(problem?.shownSchema).toBeUndefined();
    expect(printDeclarationTree(problem === undefined ? [] : [problem], false)).toBe(
      [
        '- `Problem`',
        '  - **`code`** `string`',
        '  - **`cause`** `Problem`: The fields of `Problem` are listed above',
      ].join('\n'),
    );
  });

  it('carries the media type and the status, and prints them', () => {
    const nodes = build('form', 'accepted');
    expect(nodes).toMatchObject([
      { mediaType: 'application/x-www-form-urlencoded', status: undefined },
      { mediaType: undefined, status: '202' },
    ]);
    expect(printDeclarationTree(nodes, true).split('\n')).toEqual([
      '- **`body`** `any` (required): Media type `application/x-www-form-urlencoded` · Not described.',
      '- `no body` (required): Status `202`',
    ]);
  });

  it('names the other media types a body can be sent as', () => {
    expect(printDeclarationTree(build('offer'), false)).toBe(
      '- `Offer`: Media type `application/json` or `application/xml` or `text/csv`',
    );
  });

  it('does not ask for a field only the server sets', () => {
    const [serverSet, callerSet] = build('serverSet', 'callerSet');
    expect(serverSet && listNodeFlags(serverSet, true, false)).toEqual(['read-only']);
    expect(callerSet && listNodeFlags(callerSet, true, false)).toEqual(['required', 'write-only']);
  });

  it('puts a string default in quotes, and says how a list is written', () => {
    const nodes = build('limit', 'cursor', 'tags');
    expect(nodes.flatMap(({ constraints }) => constraints)).toEqual([
      'default: "20"',
      'default: ""',
      'default: ["new"]',
    ]);
    expect(printDeclarationTree(nodes.slice(2), false)).toBe(
      '- **`tags`**: Written with `style: form, explode: false` · Constraints: `default: ["new"]`',
    );
  });

  it('names a union’s variants', () => {
    expect(build('union')[0]).toMatchObject({ isUnion: true });
    expect(build('union')[0]?.children.map(({ typeHref }) => typeHref !== undefined)).toEqual([
      true,
      false,
    ]);
  });

  it('stops at a declaration already above it, and skips a path that is not declared', () => {
    expect(names(build('loop')[0]?.children ?? [])).toEqual(['name']);
    expect(build('missing')).toEqual([]);
  });
});
