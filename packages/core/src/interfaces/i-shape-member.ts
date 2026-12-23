import type { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';

/**
 * The one member an unwritable shape belongs to (`ShapeMemberService.resolveMember`, task 1313).
 */
export interface IShapeMember {
  /** A method, a declared model or a pagination scheme. */
  kind: ShapeMemberKind;
  /**
   * How the user names it: a method's resource path and name (`pets.retrieve`), a model's type name
   * (`Pet`) or a scheme's config `name`.
   */
  name: string;
  /**
   * The config key it is declared at, which a fix patch edits (`resources.pets.methods.retrieve`,
   * `pagination[0]`); `null` for a method or model only the spec declares.
   */
  configKeyPath: string | null;
  /** The JSON pointer of its spec node, or `null` for one only the config makes. */
  specPointer: string | null;
}
