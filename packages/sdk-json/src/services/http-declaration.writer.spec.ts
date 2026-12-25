import type {
  ISdkJson,
  ISdkJsonHttpMethodDeclaration,
  ISdkJsonTypeDeclaration,
} from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureSdkJson } from '../../test/fixture-sdk-json.js';

let sdkJson: ISdkJson;

/** Finds a declaration of a method. */
function findMethod(name: string): ISdkJsonHttpMethodDeclaration {
  const declaration = sdkJson.decls.http?.[`(resource) items > (method) ${name}`];
  if (declaration === undefined) {
    throw new Error(`no method ${name}`);
  }
  return declaration as ISdkJsonHttpMethodDeclaration;
}

/** Finds the declaration of a type or a field. */
function findType(path: string): ISdkJsonTypeDeclaration {
  const declaration = sdkJson.decls.http?.[path];
  if (declaration === undefined) {
    throw new Error(`no declaration ${path}`);
  }
  return declaration as ISdkJsonTypeDeclaration;
}

/** Writes a tree as indented lines, two levels deep: name, type and flags. */
function outline(paths: readonly string[], depth = 0): string[] {
  return paths.flatMap((path) => {
    const { ident, typeText, optional, children } = findType(path);
    const line = [ident, typeText, optional === true ? '(optional)' : undefined];
    return [
      `${'  '.repeat(depth)}${line.filter((part) => part !== undefined).join(' ')}`,
      ...(depth < 1 ? outline(children, depth + 1) : []),
    ];
  });
}

beforeAll(async () => {
  sdkJson = await buildFixtureSdkJson('http-declarations', ['typescript', 'python']);
}, 120_000);

describe('HttpDeclarationWriter (M20 task 1572)', () => {
  it('writes the wire name of a renamed parameter', () => {
    const lines = outline(findMethod('list').paramsChildren);
    expect(lines).toContain('  acme-beta string (optional)');
    expect(lines.join('\n')).not.toContain('betas');
  });

  it('groups parameters by place', () => {
    expect(outline(findMethod('list').paramsChildren)).toEqual([
      'query (optional)',
      '  after string (optional)',
      '  page_size integer (optional)',
      'header (optional)',
      '  acme-beta string (optional)',
    ]);
    expect(outline(findMethod('retrieve').paramsChildren)).toEqual(['path', '  item_id string']);
  });

  it('writes a body by its fields, those of a model it composes among them', () => {
    expect(outline(findMethod('create').paramsChildren)).toEqual([
      'body object',
      '  region string',
      '  note string (optional)',
      '  name string',
      '  priority string (optional)',
      '  quantity integer (optional)',
      '  tags array of string (optional)',
    ]);
  });

  it('writes a body that is no object as the body itself', () => {
    const [body = ''] = findMethod('replace').paramsChildren;
    expect(findType(body)).toMatchObject({
      ident: 'body',
      typeText: 'array of Item',
      optional: false,
      docstring: 'Every item.',
      constraints: { maxItems: 10 },
      modelPath: '(resource) items > (model) item',
    });
  });

  it('writes the raw response of a paged and of an unwrapped method', () => {
    expect(outline(findMethod('list').responseChildren)).toEqual([
      'object',
      '  data array of Item',
      '  next_cursor string (optional)',
    ]);
    expect(outline(findMethod('retrieve').responseChildren)).toEqual([
      'object',
      '  result Item',
      '  success boolean',
    ]);
  });

  it('writes a file by its kind, and nothing for a response without a body', () => {
    expect(outline(findMethod('download').responseChildren)).toEqual(['file']);
    expect(findMethod('ping')).toMatchObject({ paramsChildren: [], responseChildren: [] });
  });

  it('ends at a model that holds itself, and writes neutral types', () => {
    const item = findType('(resource) items > (model) item > (schema)');
    expect(item).toMatchObject({ kind: 'HttpDeclType', ident: 'Item' });
    expect(outline(item.children)).toEqual([
      'id string',
      'labels map of string (optional)',
      'parent Item (optional)',
      '  id string',
      '  labels map of string (optional)',
      '  parent Item (optional)',
      '  size integer or array of number (optional)',
      'size integer or array of number (optional)',
      '  integer',
      '  array of number',
    ]);
    const parent = findType(item.children[2] ?? '');
    expect(parent.children).toEqual(item.children);
    expect(parent.modelPath).toBe('(resource) items > (model) item');
  });

  it('lists an enum’s values as JSON writes them', () => {
    const [body = ''] = findMethod('create').paramsChildren;
    const priority = findType(`${body} > (property) priority`);
    expect(priority).toMatchObject({ typeText: 'string', childrenParentSchema: 'enum' });
    expect(priority.children.map((path) => findType(path).typeText)).toEqual(['"low"', '"normal"']);
  });

  it('has no call or signature, and names only declarations that exist', () => {
    const declarations = Object.values(sdkJson.decls.http ?? {});
    expect(declarations.length).toBeGreaterThan(30);
    for (const declaration of declarations) {
      expect(declaration.qualified).toBeUndefined();
      const { children = [] } = declaration as Partial<ISdkJsonTypeDeclaration>;
      const { paramsChildren = [], responseChildren = [] } =
        declaration as Partial<ISdkJsonHttpMethodDeclaration>;
      for (const path of [...children, ...paramsChildren, ...responseChildren]) {
        expect(sdkJson.decls.http).toHaveProperty([path]);
      }
    }
  });
});
