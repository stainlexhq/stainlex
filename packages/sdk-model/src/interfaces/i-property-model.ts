import type { JsonValue } from '@stainlex/config';

import type { IDeprecationModel } from './i-deprecation-model.js';
import type { ITerraformPropertyModel } from './i-terraform-property-model.js';
import type { TypeReference } from './i-type-reference.js';

/**
 * One property of a model or of an inline object.
 */
export interface IPropertyModel {
  /** The property name exactly as it travels on the wire, for example `account_id`. */
  wireName: string;
  /**
   * The JSON pointer of its schema, which locates findings about it, for example
   * `/components/schemas/Account/properties/id`.
   */
  specPointer: string;
  /** The property's type. */
  type: TypeReference;
  /** Whether the schema lists the property under `required`. Independent of `type.isNullable`. */
  isRequired: boolean;
  /**
   * Whether the server sets it: `readOnly: true` on the property's own schema or on an inline `allOf`
   * entry beside it, never through a `$ref` (F19, `isRequestReadOnly`, ruling 2026-11-05). A request
   * type leaves such a property out; a declared model, typed for both sides, keeps it with this
   * marker, so a writer can leave it out of what a request sends.
   */
  isReadOnly: boolean;
  /**
   * Whether the server never returns it: `writeOnly: true` on the property's own schema or on an inline `allOf` entry beside it, never
   * through a `$ref` (the reading `readOnly` has). A response
   * type leaves such a property out; a declared model, typed for both sides, keeps it with this
   * marker (F19; M2-Q40, D79: a writer writes it optional, as one type for both sides).
   */
  isWriteOnly: boolean;
  /** The schema's `description`, or `null` when it has none. */
  description: string | null;
  /**
   * The schema's own `example`, else the first of its OpenAPI 3.1 `examples`, else the same of the
   * schema its bare `$ref` chain ends at (M2c task 123, OD-57); `null` when there is none. A literal
   * `null` example reads as none, which is harmless: `null` is valid only for a nullable type, where
   * the derived value is too. A target writer's test value takes it first when it is valid for the
   * type; it never reaches a mock spec or a generated type.
   */
  example: JsonValue | null;
  /**
   * The schema's `default`, else that of the schema it refers to by a bare `$ref` or an `allOf` of one part; `null` when there is none, as for a
   * literal `null`. For the documentation only (F45, M20 task 1573): no SDK sends it.
   */
  defaultValue: JsonValue | null;
  /**
   * Its purpose in a pagination scheme, from `x-stainless-pagination-property`, for example
   * `next_cursor_field`; `null` when it has none. Pagination itself is F13's (M1b).
   */
  paginationPurpose: string | null;
  /**
   * Its deprecation, from the schema's `deprecated` and `x-stainless-deprecation-message`, or `null`
   * when it is not deprecated. A property written as a `$ref` (or a lone `allOf` entry) to a
   * component that is no declared model takes the component's when it has none of its own (M2a task
   * 9, F-3); one naming a declared model is not deprecated by it (F8).
   */
  deprecation: IDeprecationModel | null;
  /**
   * The targets it is excluded from, by its schema's `x-stainless-skip`, `x-stainless-model-skip` and
   * `x-stainless-model-only`, in the config reference's order with `node` read as `typescript`;
   * empty when it is written for every target. A `$ref`'d undeclared component's are united in
   * (F-3), and an `allOf` entry with `x-stainless-skip: true` excludes it from every target (ruling
   * 9-a). A writer omits it from its types and test values.
   */
  excludedTargets: readonly string[];
  /** What its Terraform extensions say, or `null` when it has none (D31: carried only). */
  terraform: ITerraformPropertyModel | null;
  /**
   * The alternate names the CLI accepts for it in piped YAML or JSON input, from its schema's
   * `x-stainless-cli-data-alias` (a name or a list of names; the value's shape is UNCONFIRMED), in
   * written order; empty when it has none (F30, M10 A.23, M8 task 707; carried only).
   */
  cliDataAliases: readonly string[];
}
