import type { GeneratedTypeKind } from '../enums/generated-type-kind.enum.js';
import type { IGeneratedMember } from './i-generated-member.js';

/**
 * A type as a generated SDK's source writes it, read back into a tree (F45, M20 task 1570).
 *
 * @remarks
 * One shape for every kind, so one walk serves TypeScript, Python and Go; `GeneratedTypeKind` says
 * which fields a kind fills.
 */
export interface IGeneratedType {
  /** What the type is. */
  kind: GeneratedTypeKind;
  /** The type as the source writes it, on one line. */
  text: string;
  /** The name of a scalar or a reference, qualified as written (`shared.ErrorBody`); else `null`. */
  name: string | null;
  /** A literal's value; else `null`. */
  literal: string | number | boolean | null;
  /** The item, the key and value, the type arguments, the variants or the pointed-to type. */
  parts: readonly IGeneratedType[];
  /** The members of an object written in place; empty for every other kind. */
  members: readonly IGeneratedMember[];
}
