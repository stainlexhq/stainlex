import { describe, expect, it } from 'vitest';

import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceParameter } from '../interfaces/i-surface-parameter.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { pairByKey, SurfaceDiffService } from './surface-diff.service.js';

const service = new SurfaceDiffService();

const bodyParameter: ISurfaceParameter = {
  name: 'body',
  typeText: 'MessageCreateParams',
  passing: ParameterPassing.positional,
  isOptional: false,
};

/**
 * Builds a method symbol.
 *
 * @param path - its path.
 * @param typeText - its signature text.
 * @param parameters - its parameters.
 * @returns the symbol.
 */
function method(
  path: string,
  typeText = '(MessageCreateParams) => Promise<Message>',
  parameters: ISurfaceParameter[] = [bodyParameter],
): ISurfaceSymbol {
  return {
    path,
    kind: SurfaceSymbolKind.method,
    typeText,
    isOptional: false,
    isNullable: false,
    parameters,
    returnTypeText: 'Promise<Message>',
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  };
}

/**
 * Builds a property symbol.
 *
 * @param path - its path.
 * @param typeText - its type text.
 * @returns the symbol.
 */
function property(path: string, typeText = 'string'): ISurfaceSymbol {
  return {
    path,
    kind: SurfaceSymbolKind.property,
    typeText,
    isOptional: false,
    isNullable: false,
    parameters: [],
    returnTypeText: null,
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  };
}

/**
 * Builds a class symbol.
 *
 * @param path - its path.
 * @returns the symbol, with no bases.
 */
function declaredClass(path: string): ISurfaceSymbol {
  return { ...property(path, ''), kind: SurfaceSymbolKind.class };
}

/**
 * Builds a TypeScript surface.
 *
 * @param symbols - its symbols, in any order.
 * @returns the surface.
 */
function surfaceOf(...symbols: ISurfaceSymbol[]): IPublicSurface {
  return { target: 'typescript', symbols };
}

describe('SurfaceDiffService', () => {
  it('reports an added, a removed and a changed symbol, sorted by path', () => {
    const role = property('Message#role', "'user' | 'assistant'");
    const base = surfaceOf(role, property('Message#id'), property('Message#model'));
    const narrowed = property('Message#role', "'user'");
    const head = surfaceOf(
      property('Message#model'),
      narrowed,
      property('Message#type', "'message'"),
    );

    expect(service.diff(base, head)).toEqual([
      {
        kind: SurfaceChangeKind.removed,
        path: 'Message#id',
        renamedFrom: null,
        base: property('Message#id'),
        head: null,
      },
      {
        kind: SurfaceChangeKind.changed,
        path: 'Message#role',
        renamedFrom: null,
        base: role,
        head: narrowed,
      },
      {
        kind: SurfaceChangeKind.added,
        path: 'Message#type',
        renamedFrom: null,
        base: null,
        head: property('Message#type', "'message'"),
      },
    ]);
  });

  it('reports nothing for two equal surfaces', () => {
    const surface = surfaceOf(method('Client.messages.create'), property('Message#id'));

    expect(service.diff(surface, surface)).toEqual([]);
  });

  it('reports a changed flag or parameter, a parameter name included', () => {
    const optional = { ...property('Message#id'), isOptional: true };
    const nullable = { ...property('Message#id'), isNullable: true };
    const renamedParameter = method('Client.messages.create', undefined, [
      { ...bodyParameter, name: 'params' },
    ]);
    const base = surfaceOf(method('Client.messages.create'), property('Message#id'));

    expect(service.diff(base, surfaceOf(renamedParameter, optional))).toHaveLength(2);
    expect(service.diff(base, surfaceOf(method('Client.messages.create'), nullable))).toEqual([
      {
        kind: SurfaceChangeKind.changed,
        path: 'Message#id',
        renamedFrom: null,
        base: property('Message#id'),
        head: nullable,
      },
    ]);
  });

  it('pairs messages.create renamed to messages.send, with identical members, as one rename', () => {
    const base = surfaceOf(method('Client.messages.create'), method('Client.messages.count'));
    const head = surfaceOf(method('Client.messages.send'), method('Client.messages.count'));

    expect(service.diff(base, head)).toEqual([
      {
        kind: SurfaceChangeKind.renamed,
        path: 'Client.messages.send',
        renamedFrom: 'Client.messages.create',
        base: method('Client.messages.create'),
        head: method('Client.messages.send'),
      },
    ]);
  });

  it('does not pair a removed and an added symbol whose members differ', () => {
    const base = surfaceOf(method('Client.messages.create'));
    const head = surfaceOf(
      method('Client.messages.send', '(MessageSendParams) => Promise<Message>'),
    );

    expect(service.diff(base, head).map((change) => [change.kind, change.path])).toEqual([
      [SurfaceChangeKind.removed, 'Client.messages.create'],
      [SurfaceChangeKind.added, 'Client.messages.send'],
    ]);
  });

  it('does not pair across parents', () => {
    const base = surfaceOf(method('Client.messages.create'));
    const head = surfaceOf(method('Client.completions.send'));

    expect(service.diff(base, head).map((change) => change.kind)).toEqual([
      SurfaceChangeKind.added,
      SurfaceChangeKind.removed,
    ]);
  });

  it('reports a renamed type once, its identical members absorbed into the rename', () => {
    const base = surfaceOf(
      declaredClass('Message'),
      property('Message#id'),
      property('Message#role'),
    );
    const head = surfaceOf(declaredClass('Reply'), property('Reply#id'), property('Reply#role'));

    expect(service.diff(base, head)).toEqual([
      {
        kind: SurfaceChangeKind.renamed,
        path: 'Reply',
        renamedFrom: 'Message',
        base: declaredClass('Message'),
        head: declaredClass('Reply'),
      },
    ]);
  });

  it.each([
    ['a member of its own type', 'Account | null', 'Customer | null'],
    ["Go's metadata, a type that is not exported", 'accountJSON', 'customerJSON'],
  ])('pairs a renamed type that names itself in %s', (_case, baseType, headType) => {
    const base = surfaceOf(declaredClass('Account'), property('Account#parent', baseType));
    const head = surfaceOf(declaredClass('Customer'), property('Customer#parent', headType));

    expect(service.diff(base, head)).toMatchObject([
      { kind: SurfaceChangeKind.renamed, path: 'Customer', renamedFrom: 'Account' },
    ]);
  });

  it('does not pair types whose members name another type', () => {
    const base = surfaceOf(declaredClass('Account'), property('Account#parent', 'AccountGroup'));
    const head = surfaceOf(declaredClass('Customer'), property('Customer#parent', 'CustomerGroup'));

    expect(service.diff(base, head).map(({ kind }) => kind)).not.toContain(
      SurfaceChangeKind.renamed,
    );
  });

  it('does not pair a renamed type whose members differ, nor a prefix-sharing sibling', () => {
    const base = surfaceOf(declaredClass('Message'), property('Message#id'));
    const head = surfaceOf(declaredClass('Reply'), property('Reply#id'), property('Reply#role'));

    expect(service.diff(base, head).map((change) => change.kind)).not.toContain(
      SurfaceChangeKind.renamed,
    );
    const siblingBase = surfaceOf(
      declaredClass('Item'),
      declaredClass('ItemList'),
      property('ItemList#id'),
    );
    const siblingHead = surfaceOf(
      declaredClass('Entry'),
      declaredClass('ItemList'),
      property('ItemList#id'),
    );

    expect(service.diff(siblingBase, siblingHead)).toMatchObject([
      { kind: SurfaceChangeKind.renamed, path: 'Entry', renamedFrom: 'Item' },
    ]);
  });

  it('does not pair the methods of a renamed resource, which is no symbol of its own', () => {
    const base = surfaceOf(method('Client.messages.create'), method('Client.messages.count'));
    const head = surfaceOf(method('Client.msgs.create'), method('Client.msgs.count'));

    expect(service.diff(base, head).map((change) => [change.kind, change.path])).toEqual([
      [SurfaceChangeKind.removed, 'Client.messages.count'],
      [SurfaceChangeKind.removed, 'Client.messages.create'],
      [SurfaceChangeKind.added, 'Client.msgs.count'],
      [SurfaceChangeKind.added, 'Client.msgs.create'],
    ]);
  });

  it('leaves an ambiguous pairing as removed and added', () => {
    const base = surfaceOf(property('Message#id'), property('Message#name'));
    const head = surfaceOf(property('Message#key'));

    expect(service.diff(base, head).map((change) => [change.kind, change.path])).toEqual([
      [SurfaceChangeKind.removed, 'Message#id'],
      [SurfaceChangeKind.added, 'Message#key'],
      [SurfaceChangeKind.removed, 'Message#name'],
    ]);
  });
});

describe('pairByKey', () => {
  it('pairs two keyed lists in ordinal key order, absent sides undefined', () => {
    expect(pairByKey(['b', 'a'], ['c', 'b'], (entry) => entry)).toEqual([
      { key: 'a', base: 'a', head: undefined },
      { key: 'b', base: 'b', head: 'b' },
      { key: 'c', base: undefined, head: 'c' },
    ]);
  });
});

describe('SurfaceDiffService: the type-only and protected flags', () => {
  it('reports the type-only and protected flags as a change', () => {
    const base = surfaceOf(declaredClass('Client'), property('Client#secret'));

    const changes = service.diff(
      base,
      surfaceOf(
        { ...declaredClass('Client'), isTypeOnly: true },
        { ...property('Client#secret'), isProtected: true },
      ),
    );

    expect(changes.map((change) => [change.kind, change.path])).toEqual([
      [SurfaceChangeKind.changed, 'Client'],
      [SurfaceChangeKind.changed, 'Client#secret'],
    ]);
  });
});

describe('SurfaceDiffService: a declaration whose members change owner path', () => {
  const declaration = 'resources/messages:Message';

  /**
   * Builds a member of the `Message` declaration, listed under one owner path.
   *
   * @param owner - the owner path.
   * @param name - the member's name.
   * @param typeText - its type text.
   * @returns the symbol.
   */
  function member(owner: string, name: string, typeText = 'string'): ISurfaceSymbol {
    return {
      ...property(`${owner}#${name}`, typeText),
      owner: { declaration, path: owner },
    };
  }

  it('reports one owner move, not every member removed and added', () => {
    const base = surfaceOf(
      declaredClass('Anthropic.Messages.Message'),
      member('Anthropic.Messages.Message', 'id'),
      member('Anthropic.Messages.Message', 'role'),
    );
    const head = surfaceOf(
      declaredClass('Anthropic.Message'),
      declaredClass('Anthropic.Messages.Message'),
      member('Anthropic.Message', 'id'),
      member('Anthropic.Message', 'role'),
    );

    expect(service.diff(base, head)).toEqual([
      {
        kind: SurfaceChangeKind.ownerMoved,
        path: 'Anthropic.Message',
        renamedFrom: 'Anthropic.Messages.Message',
        base: declaredClass('Anthropic.Messages.Message'),
        head: declaredClass('Anthropic.Message'),
      },
      {
        kind: SurfaceChangeKind.added,
        path: 'Anthropic.Message',
        renamedFrom: null,
        base: null,
        head: declaredClass('Anthropic.Message'),
      },
    ]);
  });

  it('still reports a member that changed or went missing in the move', () => {
    const base = surfaceOf(
      member('Anthropic.Messages.Message', 'id'),
      member('Anthropic.Messages.Message', 'role', "'user' | 'assistant'"),
    );
    const head = surfaceOf(member('Anthropic.Message', 'role', "'user'"));

    const changes = service.diff(base, head);

    expect(changes.map((change) => [change.kind, change.path])).toEqual([
      [SurfaceChangeKind.ownerMoved, 'Anthropic.Message'],
      [SurfaceChangeKind.changed, 'Anthropic.Message#role'],
      [SurfaceChangeKind.removed, 'Anthropic.Messages.Message#id'],
    ]);
    expect(changes[2]?.base).toEqual(member('Anthropic.Messages.Message', 'id'));
  });

  it('reports no move for a declaration listed under two owner paths', () => {
    const base = surfaceOf(member('Anthropic.A', 'id'), member('Anthropic.B', 'id'));
    const head = surfaceOf(member('Anthropic.C', 'id'), member('Anthropic.B', 'id'));

    expect(service.diff(base, head).map((change) => change.kind)).toEqual([
      SurfaceChangeKind.removed,
      SurfaceChangeKind.added,
    ]);
  });
});
