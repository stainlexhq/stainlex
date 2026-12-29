import { ModelWireUse } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { IClassifiedSurfaceChange } from '../interfaces/i-classified-surface-change.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceParameter } from '../interfaces/i-surface-parameter.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { BreakingClassifierService } from './breaking-classifier.service.js';
import { SurfaceDiffService } from './surface-diff.service.js';
import { TypeScriptCompatibilityRules } from './typescript.compatibility-rules.js';

const classifier = new BreakingClassifierService(new SurfaceDiffService(), [
  new TypeScriptCompatibilityRules(),
]);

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
 * Diffs two surfaces and judges every change.
 *
 * @param base - the symbols before.
 * @param head - the symbols after.
 * @returns the changes with their verdicts.
 */
function judgeAll(
  base: ISurfaceSymbol[],
  head: ISurfaceSymbol[],
): readonly IClassifiedSurfaceChange[] {
  return classifier.classify(
    { target: 'typescript', symbols: base },
    { target: 'typescript', symbols: head },
  ).changes;
}

/**
 * Diffs two one-symbol surfaces and judges the one change.
 *
 * @param base - the symbol before.
 * @param head - the symbol after.
 * @returns the verdict of the only change.
 */
function judgeOne(base: ISurfaceSymbol, head: ISurfaceSymbol): CompatibilityVerdict | undefined {
  const [change, ...others] = judgeAll([base], [head]);
  return change === undefined || others.length > 0 ? undefined : change.verdict;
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

    expect(judgeAll([], [symbol]).map(({ verdict }) => verdict)).toEqual([
      CompatibilityVerdict.additive,
    ]);
    expect(judgeAll([symbol], []).map(({ verdict }) => verdict)).toEqual([
      CompatibilityVerdict.breaking,
    ]);
  });

  it('judges a renamed method breaking', () => {
    const [renamed] = judgeAll(
      [create(parameter('body'))],
      [method('Client.messages.send', [parameter('body')])],
    );

    expect(renamed?.change.kind).toBe(SurfaceChangeKind.renamed);
    expect(renamed?.verdict).toBe(CompatibilityVerdict.breaking);
  });

  it('judges an optional property made required breaking, and the reverse too', () => {
    const optional = property('Message#id', 'string', true);
    const required = property('Message#id');

    expect(judgeOne(optional, required)).toBe(CompatibilityVerdict.breaking);
    expect(judgeOne(required, optional)).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a new required property breaking and a new optional one additive', () => {
    const judgeAdded = (symbol: ISurfaceSymbol): CompatibilityVerdict[] =>
      judgeAll([], [symbol]).map(({ verdict }) => verdict);

    expect(judgeAdded(property('Message#type'))).toEqual([CompatibilityVerdict.breaking]);
    expect(judgeAdded(property('Message#type', 'string', true))).toEqual([
      CompatibilityVerdict.additive,
    ]);
  });

  it('judges a resource added to the client or to a resource class additive, and its removal breaking', () => {
    const owned = (ownerPath: string, name: string): ISurfaceSymbol => ({
      ...property(`${ownerPath}#${name}`, 'Reviews'),
      owner: { declaration: ownerPath, path: ownerPath },
    });
    const classes = ['Library', 'Library.Books'].map((path) => ({
      ...property(path, ''),
      kind: SurfaceSymbolKind.class,
    }));
    const added = [owned('Library', 'reviews'), owned('Library.Books', 'reviews')];

    expect(judgeAll(classes, [...classes, ...added]).map(({ verdict }) => verdict)).toEqual([
      CompatibilityVerdict.additive,
      CompatibilityVerdict.additive,
    ]);
    expect(judgeAll([...classes, ...added], classes).map(({ verdict }) => verdict)).toEqual([
      CompatibilityVerdict.breaking,
      CompatibilityVerdict.breaking,
    ]);
  });

  it('judges a new required property of an interface breaking where no position is recorded', () => {
    const options = { ...property('ClientOptions', ''), kind: SurfaceSymbolKind.interface };
    const token: ISurfaceSymbol = {
      ...property('ClientOptions#token'),
      owner: { declaration: 'ClientOptions', path: 'ClientOptions' },
    };

    expect(judgeAll([options], [options, token]).map(({ verdict }) => verdict)).toEqual([
      CompatibilityVerdict.breaking,
    ]);
  });

  it('judges a renamed type, with its members absorbed, breaking', () => {
    const declared = (name: string): ISurfaceSymbol[] => [
      { ...property(name, ''), kind: SurfaceSymbolKind.interface },
      property(`${name}#id`),
    ];

    const changes = judgeAll(declared('Message'), declared('Reply'));

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      change: { kind: SurfaceChangeKind.renamed, renamedFrom: 'Message' },
      verdict: CompatibilityVerdict.breaking,
    });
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

    const surface = { target: 'typescript', symbols: [] };
    const verdict = new TypeScriptCompatibilityRules().judge(moved, {
      base: surface,
      head: surface,
    });

    expect(verdict).toBe(CompatibilityVerdict.neutral);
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
