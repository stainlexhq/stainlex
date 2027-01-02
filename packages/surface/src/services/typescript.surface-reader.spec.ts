import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import { SurfaceDiffService } from './surface-diff.service.js';
import { compareOrdinal } from './surface-type-text.js';
import { TypeScriptSurfaceReader } from './typescript.surface-reader.js';

/** The fixture SDK written as source, with its entry at `index.ts`. */
const sdkDirectory = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'parity-surface-ts',
);

/** The reader's own fixtures, one small SDK per case. */
const readerFixtures = join(sdkDirectory, '..', 'surface-reader');

const reader = new TypeScriptSurfaceReader();

/**
 * Reads one of the reader's fixtures and lists its symbols' paths.
 *
 * @param fixture - the fixture's directory name.
 * @returns the paths, in the reader's order.
 */
async function readPaths(fixture: string): Promise<string[]> {
  const surface = await reader.read(join(readerFixtures, fixture));
  return surface.symbols.map((symbol) => symbol.path);
}

describe('TypeScriptSurfaceReader', () => {
  it('reads a resource method at the client path, by position', async () => {
    const surface = await reader.read(sdkDirectory);

    expect(surface.target).toBe('typescript');
    expect(surface.symbols.find((symbol) => symbol.path === 'Client.items.retrieve')).toEqual({
      path: 'Client.items.retrieve',
      kind: SurfaceSymbolKind.method,
      typeText: '(string, ClientOptions?) => Promise<Item>',
      isOptional: false,
      isNullable: false,
      parameters: [
        {
          name: 'itemID',
          typeText: 'string',
          passing: ParameterPassing.positional,
          isOptional: false,
        },
        {
          name: 'options',
          typeText: 'ClientOptions',
          passing: ParameterPassing.positional,
          isOptional: true,
        },
      ],
      returnTypeText: 'Promise<Item>',
      isTypeOnly: false,
      isProtected: false,
      owner: null,
      position: null,
    });
  });

  it('reads an instance member under its type with `#`', async () => {
    const surface = await reader.read(sdkDirectory);

    expect(surface.symbols.find((symbol) => symbol.path === 'Item#id')).toEqual({
      path: 'Item#id',
      kind: SurfaceSymbolKind.property,
      typeText: 'string',
      isOptional: false,
      isNullable: false,
      parameters: [],
      returnTypeText: null,
      isTypeOnly: false,
      isProtected: false,
      owner: { declaration: 'client:Item', path: 'Item' },
      position: null,
    });
    expect(surface.symbols.find((symbol) => symbol.path === 'ClientOptions#apiKey')).toMatchObject({
      typeText: 'string | null',
      isOptional: true,
      isNullable: true,
    });
  });

  it('sorts the symbols by ordinal path, each path once', async () => {
    const paths = (await reader.read(sdkDirectory)).symbols.map((symbol) => symbol.path);

    expect(paths).toEqual([...paths].sort(compareOrdinal));
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toEqual(
      expect.arrayContaining(['Client', 'Client.constructor', 'Client.items.retrieve', 'Item#id']),
    );
  });

  it('merges overloads and gives a merged class and namespace one kind', async () => {
    const surface = await reader.read(sdkDirectory);

    expect(surface.symbols.find((symbol) => symbol.path === 'Items')?.kind).toBe(
      SurfaceSymbolKind.class,
    );
    expect(surface.symbols.find((symbol) => symbol.path === 'Items#stream')).toMatchObject({
      typeText:
        '((string) => Promise<Item>) & ((string, ...Array<string>) => Promise<Array<Item>>)',
      parameters: [
        { name: 'itemID', passing: ParameterPassing.positional, isOptional: false },
        { name: 'flags', passing: ParameterPassing.rest, isOptional: true },
      ],
    });
  });

  it('maps index, call and construct signatures onto property and method', async () => {
    const declarationDirectory = join(sdkDirectory, '..', 'parity-surface');
    const symbols = (await reader.read(declarationDirectory)).symbols.filter((symbol) =>
      symbol.path.startsWith('Metadata#'),
    );

    expect(symbols.map((symbol) => [symbol.path, symbol.kind, symbol.typeText])).toEqual([
      ['Metadata#()', SurfaceSymbolKind.method, '(string) => boolean'],
      ['Metadata#[string]', SurfaceSymbolKind.property, 'unknown'],
      ['Metadata#new()', SurfaceSymbolKind.method, '(number) => Metadata'],
      ['Metadata#version', SurfaceSymbolKind.property, 'number'],
    ]);
  });

  it('rejects a directory that holds no entry module', async () => {
    await expect(reader.read(join(sdkDirectory, 'absent'))).rejects.toThrow(
      SurfaceExtractionException,
    );
  });
});

describe('TypeScriptSurfaceReader: the entry and the symbols beside the members', () => {
  it('reads the entry package.json names, then index.d.ts, before src/index.ts', async () => {
    expect(await readPaths('published')).toEqual(['fromTypes']);
    expect(await readPaths('typings')).toEqual(['fromTypings']);
    expect(await readPaths('unnamed')).toEqual(['fromRoot']);
  });

  it('reads the source entry of an SDK that is not built, whose named entry is missing', async () => {
    expect(await readPaths('unbuilt')).toEqual(['fromSource']);
  });

  it('treats an empty types field as absent and refuses a manifest that is no object', async () => {
    expect(await readPaths('empty-types')).toEqual(['fromRoot']);
    await expect(reader.read(join(readerFixtures, 'null-manifest'))).rejects.toThrow(
      SurfaceExtractionException,
    );
  });

  it('keeps a top-level null and undefined apart in the type text', async () => {
    const surface = await reader.read(join(readerFixtures, 'nullability'));

    expect(
      surface.symbols
        .filter((symbol) => symbol.path.startsWith('Nullability#'))
        .map((symbol) => [symbol.path, symbol.typeText, symbol.isOptional, symbol.isNullable]),
    ).toEqual([
      ['Nullability#nullable', 'string | null', false, true],
      ['Nullability#optional', 'string', true, false],
      ['Nullability#undefinable', 'string | undefined', false, false],
    ]);
  });

  it('lists enum members as constants whose type text is their value', async () => {
    const surface = await reader.read(join(readerFixtures, 'enums'));

    expect(surface.symbols.map((symbol) => [symbol.path, symbol.kind, symbol.typeText])).toEqual([
      ['Color', SurfaceSymbolKind.enum, ''],
      ['Color.Blue', SurfaceSymbolKind.constant, '"blue"'],
      ['Color.Red', SurfaceSymbolKind.constant, '"red"'],
      ['Level', SurfaceSymbolKind.enum, ''],
      ['Level.High', SurfaceSymbolKind.constant, '1'],
      ['Level.Low', SurfaceSymbolKind.constant, '0'],
    ]);
  });

  it('reads `typeof` of a function as its signature, as where the annotation is left out', async () => {
    const { symbols } = await reader.read(join(readerFixtures, 'function-query'));
    const typeTextAt = (path: string): string | undefined =>
      symbols.find((symbol) => symbol.path === path)?.typeText;

    expect(typeTextAt('Client.written')).toContain('=> Promise<File>');
    expect(typeTextAt('Client.written')).toBe(typeTextAt('Client.inferred'));
    expect(typeTextAt('Client.errors')).toBe('typeof Errors');
  });

  it('gives a path a static member shares with a type-only export to the static member', async () => {
    const surface = await reader.read(join(readerFixtures, 'collisions'));

    expect(surface.symbols.filter((symbol) => symbol.path.startsWith('Client.'))).toEqual([
      {
        path: 'Client.NotFoundError',
        kind: SurfaceSymbolKind.property,
        typeText: 'typeof NotFoundErrorClass',
        isOptional: false,
        isNullable: false,
        parameters: [],
        returnTypeText: null,
        isTypeOnly: false,
        isProtected: false,
        owner: { declaration: 'index:Client', path: 'Client' },
        position: null,
      },
      expect.objectContaining({ path: 'Client.constructor' }),
    ]);
    // The type alias reaches `NotFoundErrorBody`, so its members list once, under that path.
    expect(surface.symbols.find((symbol) => symbol.path === 'NotFoundErrorBody#type')).toEqual({
      path: 'NotFoundErrorBody#type',
      kind: SurfaceSymbolKind.property,
      typeText: '"not_found_error"',
      isOptional: false,
      isNullable: false,
      parameters: [],
      returnTypeText: null,
      isTypeOnly: false,
      isProtected: false,
      owner: { declaration: 'index:NotFoundErrorBody', path: 'NotFoundErrorBody' },
      position: null,
    });
  });

  it('lists the members an alias reaches once, under the shortest path', async () => {
    const paths = (await reader.read(sdkDirectory)).symbols.map((symbol) => symbol.path);

    expect(paths).toEqual(
      expect.arrayContaining([
        'default',
        'Client.ItemsResource',
        'Client.Options',
        'Items#count',
        'ClientOptions#apiKey',
        'Client#apiKey',
        'Client.constructor',
      ]),
    );
    const aliasMembers = paths.filter((path) =>
      ['default', 'Client.ItemsResource', 'Client.Options'].some(
        (alias) => path.startsWith(`${alias}#`) || path.startsWith(`${alias}.`),
      ),
    );
    expect(aliasMembers).toEqual(['Client.ItemsResource.ItemAlias']);
  });

  it('rejects two symbols that share a path any other way', async () => {
    await expect(reader.read(join(readerFixtures, 'duplicate'))).rejects.toThrow(
      'Two public symbols share the path Client.items.retrieve.',
    );
  });

  it('keeps the members under the declared name when a shorter alias is added', async () => {
    const base = await reader.read(join(readerFixtures, 'alias-base'));
    const head = await reader.read(join(readerFixtures, 'alias-head'));

    expect(head.symbols.map((symbol) => symbol.path)).toEqual([
      'A',
      'Kit',
      'Kit.Widget',
      'Kit.Widget#resize',
      'Kit.Widget#size',
      'Kit.Widget.constructor',
    ]);
    expect(new SurfaceDiffService().diff(base, head)).toEqual([
      {
        kind: SurfaceChangeKind.added,
        path: 'A',
        renamedFrom: null,
        base: null,
        head: head.symbols[0],
      },
    ]);
  });

  it('reports a same-name re-export that takes over the listing as one owner move', async () => {
    const base = await reader.read(join(readerFixtures, 'alias-base'));
    const head = await reader.read(join(readerFixtures, 'owner-move-head'));

    expect(head.symbols.filter((symbol) => symbol.path.includes('#')).map((s) => s.path)).toEqual([
      'Widget#resize',
      'Widget#size',
    ]);
    const changes = new SurfaceDiffService().diff(base, head);

    expect(changes.map((change) => [change.kind, change.path, change.renamedFrom])).toEqual([
      [SurfaceChangeKind.ownerMoved, 'Widget', 'Kit.Widget'],
      [SurfaceChangeKind.added, 'Widget', null],
    ]);
  });

  it('flags a protected member and a type-only name', async () => {
    const { symbols } = await reader.read(join(readerFixtures, 'flags'));
    const flagsOf = (path: string): boolean[] | undefined => {
      const found = symbols.find((symbol) => symbol.path === path);
      return found && [found.isTypeOnly, found.isProtected];
    };

    expect(flagsOf('Base#hidden')).toEqual([false, true]);
    expect(flagsOf('Base#shown')).toEqual([false, false]);
    expect(flagsOf('Base')).toEqual([false, false]);
    expect(flagsOf('ValueBase')).toEqual([false, false]);
    expect(flagsOf('TypeOnlyBase')).toEqual([true, false]);
    expect(flagsOf('Shape')).toEqual([true, false]);
  });
});
