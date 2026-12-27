import type { IGeneratedMember } from './i-generated-member.js';
import type { IGeneratedType } from './i-generated-type.js';

/**
 * A named type of a generated SDK, read back from its source (F45, M20 task 1570).
 */
export interface IGeneratedDeclaration {
  /** Its name, with the namespaces that hold it: `Account`, `Account.Owner`. */
  name: string;
  /** Where a name in it is looked up first: the file that declares it. */
  scope: string;
  /** Its first line without the body: `interface Account`, `class Account(BaseModel)`. */
  text: string;
  /** The types an object extends or embeds. */
  heritage: readonly IGeneratedType[];
  /** An object's fields; empty for an alias. */
  members: readonly IGeneratedMember[];
  /** What an alias stands for; `null` for an object. */
  type: IGeneratedType | null;
  /** A Go enum's constants, each typed by its literal, whose one part is the enum; else empty. */
  constants: readonly IGeneratedMember[];
}
