import type { IGeneratedType } from './i-generated-type.js';

/**
 * A field of a generated type, an argument of a generated method, or a constant of a generated enum,
 * read back from the SDK's source (F45, M20 task 1570).
 */
export interface IGeneratedMember {
  /** Its name in the language, unquoted: `closed_at`, `ClosedAt`, `accountID`. */
  name: string;
  /** The name it is sent or read by on the wire, which joins it to the SDK model's field. */
  wireName: string;
  /** Its type. */
  type: IGeneratedType;
  /** Whether a caller may leave it out, as the source says it. */
  isOptional: boolean;
  /** The declaration on one line, without its comment or a default: `closed_at?: string | null`. */
  text: string;
}
