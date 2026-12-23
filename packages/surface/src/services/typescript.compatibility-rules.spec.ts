import { ModelWireUse } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceParameter } from '../interfaces/i-surface-parameter.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { SurfaceDiffService } from './surface-diff.service.js';
import { TypeScriptCompatibilityRules } from './typescript.compatibility-rules.js';

const rules = new TypeScriptCompatibilityRules();
const diffService = new SurfaceDiffService();

/**
 * Builds a positional parameter.
 *
 * @param name - its name.
 * @param typeText - its type text.
 * @param isOptional - whether a caller may leave it out.
 * @returns the parameter.
 */
function parameter(name: string, typeText = 'string', isOptional = false): ISurfaceParameter {
  return { name, typeText, passing: ParameterPassing.positional, isOptional };
}

/**
 * Builds a method with one signature, writing its type text from the parameters the way the reader does.
 *
 * @param path - its path.
 * @param parameters - its parameters.
 * @param returnTypeText - its return type text.
 * @returns the symbol.
 */
function method(
  path: string,
  parameters: ISurfaceParameter[],
  returnTypeText = 'Promise<Message>',
): ISurfaceSymbol {
  const texts = parameters.map((entry) => `${entry.typeText}${entry.isOptional ? '?' : ''}`);
  return {
    path,
    kind: SurfaceSymbolKind.method,
    typeText: `(${texts.join(', ')}) => ${returnTypeText}`,
    isOptional: false,
    isNullable: false,
    parameters,
    returnTypeText,
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  };
}

/**
 * Builds a property.
 *
 * @param path - its path.
 * @param typeText - its type text.
 * @param isOptional - whether a caller may leave it out.
 * @returns the symbol.
 */
function property(path: string, typeText = 'string', isOptional = false): ISurfaceSymbol {
  return {
    path,
    kind: SurfaceSymbolKind.property,
    typeText,
    isOptional,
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
 * Diffs two one-symbol surfaces and judges the one change.
 *
 * @param base - the symbol before.
 * @param head - the symbol after.
 * @returns the verdict of the only change.
 */
function judgeOne(base: ISurfaceSymbol, head: ISurfaceSymbol): CompatibilityVerdict | undefined {
  const [change, ...others] = diffService.diff(
    { target: 'typescript', symbols: [base] },
    { target: 'typescript', symbols: [head] },
  );
  return change === undefined || others.length > 0 ? undefined : rules.judge(change);
}

const create = (...parameters: ISurfaceParameter[]): ISurfaceSymbol =>
  method('Client.messages.create', parameters);

describe('TypeScriptCompatibilityRules: parameters', () => {
  it('judges a renamed parameter neutral, since TypeScript passes by position', () => {
    expect(judgeOne(create(parameter('body')), create(parameter('params')))).toBe(
      CompatibilityVerdict.neutral,
    );
  });

  it('judges a new optional parameter additive, and a new rest parameter too', () => {
    const base = create(parameter('body'));

    expect(judgeOne(base, create(parameter('body'), parameter('options', 'Options', true)))).toBe(
      CompatibilityVerdict.additive,
    );
    expect(
      judgeOne(base, {
        ...create(parameter('body')),
        typeText: '(string, ...string[]) => Promise<Message>',
        parameters: [
          parameter('body'),
          { ...parameter('rest', 'string[]'), passing: ParameterPassing.rest },
        ],
      }),
    ).toBe(CompatibilityVerdict.additive);
  });

  it('judges a new required parameter breaking', () => {
    expect(
      judgeOne(create(parameter('body')), create(parameter('body'), parameter('options', 'O'))),
    ).toBe(CompatibilityVerdict.breaking);
  });

  it('judges an optional parameter made required breaking, and the reverse additive', () => {
    const optional = create(parameter('body', 'string', true));
    const required = create(parameter('body'));

    expect(judgeOne(optional, required)).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(required, optional)).toBe(CompatibilityVerdict.additive);
  });

  it('judges a removed parameter, a retyped parameter and another return type breaking', () => {
    const base = create(parameter('body'), parameter('options', 'Options', true));

    expect(judgeOne(base, create(parameter('body')))).toBe(CompatibilityVerdict.breaking);
    expect(
      judgeOne(base, create(parameter('body', 'number'), parameter('o', 'Options', true))),
    ).toBe(CompatibilityVerdict.breaking);
    expect(
      judgeOne(
        create(parameter('body')),
        method('Client.messages.create', [parameter('b')], 'void'),
      ),
    ).toBe(CompatibilityVerdict.breaking);
  });

  it('judges any change of an overloaded signature breaking, since its parameters are merged', () => {
    const overloaded = { ...create(parameter('body')), returnTypeText: null };

    expect(
      judgeOne(overloaded, { ...overloaded, typeText: '((string) => A) & ((number) => B)' }),
    ).toBe(CompatibilityVerdict.breaking);
  });
});

describe('TypeScriptCompatibilityRules: symbols', () => {
  it('judges an added symbol additive and a removed one breaking', () => {
    const symbol = create(parameter('body'));
    const base = { target: 'typescript', symbols: [] };
    const head = { target: 'typescript', symbols: [symbol] };

    expect(diffService.diff(base, head).map((change) => rules.judge(change))).toEqual([
      CompatibilityVerdict.additive,
    ]);
    expect(diffService.diff(head, base).map((change) => rules.judge(change))).toEqual([
      CompatibilityVerdict.breaking,
    ]);
  });

  it('judges a renamed method breaking', () => {
    const [renamed] = diffService.diff(
      { target: 'typescript', symbols: [create(parameter('body'))] },
      {
        target: 'typescript',
        symbols: [method('Client.messages.send', [parameter('body')])],
      },
    );

    expect(renamed?.kind).toBe(SurfaceChangeKind.renamed);
    expect(renamed && rules.judge(renamed)).toBe(CompatibilityVerdict.breaking);
  });

  it('judges an optional property made required breaking, and the reverse too', () => {
    const optional = property('Message#id', 'string', true);
    const required = property('Message#id');

    expect(judgeOne(optional, required)).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(required, optional)).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a new required property breaking and a new optional one additive', () => {
    const none: ISurfaceSymbol[] = [];
    const judgeAdded = (symbol: ISurfaceSymbol): CompatibilityVerdict[] =>
      diffService
        .diff({ target: 'typescript', symbols: none }, { target: 'typescript', symbols: [symbol] })
        .map((change) => rules.judge(change));

    expect(judgeAdded(property('Message#type'))).toEqual([CompatibilityVerdict.breaking]);
    expect(judgeAdded(property('Message#type', 'string', true))).toEqual([
      CompatibilityVerdict.additive,
    ]);
  });

  it('judges a renamed type, with its members absorbed, breaking', () => {
    const declared = (name: string): ISurfaceSymbol[] => [
      { ...property(name, ''), kind: SurfaceSymbolKind.interface },
      property(`${name}#id`),
    ];

    const changes = diffService.diff(
      { target: 'typescript', symbols: declared('Message') },
      { target: 'typescript', symbols: declared('Reply') },
    );

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: SurfaceChangeKind.renamed, renamedFrom: 'Message' });
    expect(changes[0] && rules.judge(changes[0])).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a narrowed type, a widened type and another kind breaking', () => {
    const wide = property('Message#role', "'user' | 'assistant'");

    expect(judgeOne(wide, property('Message#role', "'user'"))).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(property('Message#role', "'user'"), wide)).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(wide, { ...wide, kind: SurfaceSymbolKind.constant })).toBe(
      CompatibilityVerdict.breaking,
    );
  });

  it('judges a value turned type-only breaking, and the reverse additive', () => {
    const value = { ...property('Client', ''), kind: SurfaceSymbolKind.class };
    const typeOnly = { ...value, isTypeOnly: true };

    expect(judgeOne(value, typeOnly)).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(typeOnly, value)).toBe(CompatibilityVerdict.additive);
  });

  it('judges a member made protected breaking, and the reverse additive', () => {
    const open = property('Client#hook');
    const protectedMember = { ...open, isProtected: true };

    expect(judgeOne(open, protectedMember)).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(protectedMember, open)).toBe(CompatibilityVerdict.additive);
  });

  it('judges an owner move neutral', () => {
    const moved: ISurfaceChange = {
      kind: SurfaceChangeKind.ownerMoved,
      path: 'Anthropic.Message',
      renamedFrom: 'Anthropic.Messages.Message',
      base: null,
      head: null,
    };

    expect(rules.judge(moved)).toBe(CompatibilityVerdict.neutral);
  });
});

describe('TypeScriptCompatibilityRules: by position (design 3 §10.2)', () => {
  const placed = (symbol: ISurfaceSymbol, position: ModelWireUse): ISurfaceSymbol => ({
    ...symbol,
    position,
  });
  const status = (typeText: string): ISurfaceSymbol => ({
    ...property('Acme.PetStatus', typeText),
    kind: SurfaceSymbolKind.typeAlias,
  });

  it('judges an enum value added to a request type additive and to a response type breaking (SC 10g)', () => {
    const base = status('"available" | "sold"');
    const head = status('"available" | "reserved" | "sold"');

    expect(judgeOne(placed(base, ModelWireUse.request), placed(head, ModelWireUse.request))).toBe(
      CompatibilityVerdict.additive,
    );
    expect(judgeOne(placed(base, ModelWireUse.response), placed(head, ModelWireUse.response))).toBe(
      CompatibilityVerdict.breaking,
    );
    expect(judgeOne(base, head)).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a response field made required additive and made nullable breaking (SC 10i, 10i2)', () => {
    const optional = placed(property('Acme.Pet#owner', 'Owner', true), ModelWireUse.response);
    const required = placed(property('Acme.Pet#owner', 'Owner'), ModelWireUse.response);
    const nullable = { ...required, typeText: 'Owner | null', isNullable: true };

    expect(judgeOne(optional, required)).toBe(CompatibilityVerdict.additive);
    expect(judgeOne(required, nullable)).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a widened parameter type additive and a widened return type breaking', () => {
    const base = method('Client.pets.list', [parameter('status', '"a" | "b"')], '"a" | "b"');
    const widenedParameter = method(
      'Client.pets.list',
      [parameter('status', '"a" | "b" | "c"')],
      '"a" | "b"',
    );
    const widenedReturn = method(
      'Client.pets.list',
      [parameter('status', '"a" | "b"')],
      '"a" | "b" | "c"',
    );

    expect(judgeOne(base, widenedParameter)).toBe(CompatibilityVerdict.additive);
    expect(judgeOne(base, widenedReturn)).toBe(CompatibilityVerdict.breaking);
  });

  it('keeps a union inside a generic one member', () => {
    const base = placed(property('Acme.Page#data', 'Array<A | B>'), ModelWireUse.request);
    const head = placed(property('Acme.Page#data', 'Array<A | B | C>'), ModelWireUse.request);

    expect(judgeOne(base, head)).toBe(CompatibilityVerdict.breaking);
  });
});
