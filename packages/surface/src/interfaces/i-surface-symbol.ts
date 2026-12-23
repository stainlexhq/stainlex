import type { ModelWireUse } from '@stainlex/sdk-model';

import type { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { ISurfaceOwner } from './i-surface-owner.js';
import type { ISurfaceParameter } from './i-surface-parameter.js';

/**
 * One public symbol of an SDK, one per path, in the neutral surface model (design §3.1.1).
 */
export interface ISurfaceSymbol {
  /**
   * Where a caller reaches the symbol, unique within one surface: `.` joins a container to what it
   * holds (`Client.messages.create`) and `#` joins a type to an instance member (`Message#role`).
   *
   * These two separators are the one form for every target. A reader whose language writes paths
   * another way (a Python module path `anthropic/types`, a Go import path) normalises them into it, so
   * one ignore entry and one diagnostic location read alike everywhere.
   */
  path: string;
  /** What the symbol is. */
  kind: SurfaceSymbolKind;
  /**
   * The symbol's type as normalised text: a property's or a value's type, a callable's signature
   * text (its parameter and return types, so a narrowed parameter type shows), or a type
   * declaration's own text. The reader normalises it, so equal text means an equal type on every OS.
   */
  typeText: string;
  /** Whether a caller may leave the symbol out, as with an optional property. */
  isOptional: boolean;
  /**
   * Whether the symbol's value may be null (`null`, `None`, or a nil-able Go type). A reader whose
   * {@link ISurfaceSymbol.typeText} does not already show nullability relies on its target's rules
   * judging this flag.
   */
  isNullable: boolean;
  /** A callable's parameters in declaration order; empty for a symbol that is not callable. */
  parameters: ISurfaceParameter[];
  /**
   * The return type text of a callable that has one signature, so a rule can compare the return type
   * apart from the parameters; `null` for an overloaded callable and for a symbol that is not callable
   * (their whole signature text is {@link ISurfaceSymbol.typeText}). A callable with several return
   * values (Go's `(T, error)`) writes them as one text.
   */
  returnTypeText: string | null;
  /**
   * Whether the name gives a type only, so a caller cannot use it as a value (a TypeScript
   * `export type { Client }`, or an interface). Turning a value export into a type-only one breaks
   * callers that use it as a value. A reader sets `false` for a target with no such notion.
   */
  isTypeOnly: boolean;
  /**
   * Whether only a subclass reaches the symbol (a TypeScript `protected` member). It is subclass
   * surface rather than caller surface, but a subclass written against it breaks when it goes. A
   * reader sets `false` for a target with no such notion.
   */
  isProtected: boolean;
  /**
   * The declaration this symbol is a member of, with the path its members are listed under; `null`
   * for a symbol that is not a member (an export, a resource method).
   */
  owner: ISurfaceOwner | null;
  /**
   * Which side of the wire the symbol's data sits on (F41, design 3 §10.2): what a caller sends
   * (`request`), what the API returns (`response`), or both. The writer records it in
   * `.stainlex/surface-positions.json`; the reader gives a symbol its own entry, else its owner's,
   * else the entry of the nearest declaration whose namespace holds it. `null` when none applies (a
   * runtime class, a method, an SDK with no sidecar): the shared policy then judges it as `both`, and
   * a callable's parameters as `request` and its return type as `response` whatever it holds.
   */
  position: ModelWireUse | null;
}
