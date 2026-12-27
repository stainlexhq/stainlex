import type { JsonValue } from '@stainlex/config';

import type { ParameterLocation } from '../enums/parameter-location.enum.js';
import type { IDeprecationModel } from './i-deprecation-model.js';
import type { TypeReference } from './i-type-reference.js';

/**
 * One argument of a method: a path, query, header or cookie parameter, or one property of the
 * request body.
 */
export interface IParameterModel {
  /** The name exactly as it travels on the wire. A target writer applies its own casing. */
  wireName: string;
  /**
   * The name the SDK gives it: the string `x-stainless-param` on the Parameter Object or on its own
   * schema (erratum 40-R1: Anthropic's `anthropic-beta` is the argument `betas`), else
   * {@link wireName}. A target writer names the argument or params field by it and sends the value
   * as {@link wireName}. A body field is never renamed: the extension renames only a parameter.
   */
  name: string;
  /**
   * The JSON pointer of the spec node it comes from, which locates findings about it: the parameter
   * (`/paths/~1items/get/parameters/0`, or `/components/parameters/Cursor` through a `$ref`), or for
   * a body field its property schema; for a body that is one parameter, the body's schema.
   */
  specPointer: string;
  /** Where the value is sent. */
  location: ParameterLocation;
  /** The parameter's type. */
  type: TypeReference;
  /**
   * The media type a parameter written with `content` instead of `style` is serialised in
   * (`application/json`, usually), which sends the value as one string of that type; `null` for a
   * parameter serialised by `style` and for a body field (F19).
   */
  contentMediaType: string | null;
  /** Whether the caller must supply it. A path parameter always must. */
  isRequired: boolean;
  /**
   * Whether it is a positional argument rather than a field of the params object. By default only
   * the last parameter of the path template is; `positional_params` replaces that list, and
   * `settings.positional_params: false` empties it (F6). The one parameter that holds a whole body
   * (`IMethodModel.bodyParameterName`) is positional, after the listed ones, unless it is a JSON body
   * beside a path or header params field: then it is the last params field, as Cloudflare's SDK
   * writes it (`placeWholeBody`, CF-M2c 1). Its other positional forms are UNCONFIRMED (D38).
   */
  isPositional: boolean;
  /**
   * Whether the method signature requires it although the wire does not, from
   * `x-stainless-soft-required` (F6). Independent of {@link isRequired}, which is the wire's rule.
   */
  isSoftRequired: boolean;
  /**
   * Whether it is a header the client sends on every request: a header parameter whose name, in any
   * case, is a `client_settings.default_headers` key or a client option's `send_in_header` (OD-59).
   * Such a header is left out of the signature and the params object, and the method does not send
   * it, unless it is a constant the SDK fills in. Anthropic's SDK has no params field for the
   * `anthropic-version` header its spec declares on every operation; the rule that produces that is
   * UNCONFIRMED against Stainless (D38). `false` for a body field.
   */
  isClientManaged: boolean;
  /**
   * What the spec says it is, for a params field's doc comment (M2c task 114, F21): a path, query,
   * header or cookie parameter's Parameter Object `description`, else its schema's; a body field's is
   * its property's ({@link IPropertyModel.description}). `null` when there is none, and for a body
   * sent whole.
   */
  description: string | null;
  /**
   * The example a test value takes first when it is valid for the type (M2c task 123): a path,
   * query, header or cookie parameter's Parameter Object `example`, else its schema's `example`, else
   * the first of its 3.1 `examples` (the schema's own, else the one its `$ref` chain ends at); a body
   * field's is its property's. `null` when there is none, and for a body sent whole; a literal `null`
   * example reads as none, which is harmless: `null` is valid only for a nullable type, where the
   * derived value is too. A Parameter
   * Object's `examples` map is not read yet. It never reaches a mock spec or a generated type.
   */
  example: JsonValue | null;
  /**
   * A path, query, header or cookie parameter's schema `default`, or a body field's
   * ({@link IPropertyModel.defaultValue}); `null` when it has none, and for a body sent whole. It is sent only with
   * {@link isDefaultSent}, which `x-stainless-useDefault` sets on top-level parameters only.
   */
  defaultValue: JsonValue | null;
  /**
   * `x-stainless-useDefault`: the SDK sends {@link defaultValue} when the caller omits the value
   * (F19). By default an SDK never sends defaults.
   */
  isDefaultSent: boolean;
  /**
   * Its purpose in a pagination scheme, from its schema's `x-stainless-pagination-property`, or
   * `null` (F13).
   */
  paginationPurpose: string | null;
  /**
   * Its deprecation, as {@link IPropertyModel.deprecation}: a body field's, or a query, header or
   * cookie parameter's: the Parameter Object's own `deprecated` with its
   * `x-stainless-deprecation-message` (M2c task 115), else its schema's (M2a task 9). `null` for a body
   * sent whole and for a path parameter, whose deprecation the extension scan reports as not honoured.
   */
  deprecation: IDeprecationModel | null;
  /**
   * Its excluded targets, as {@link IPropertyModel.excludedTargets}: a body field's or a parameter
   * schema's, united with what the request body's own schema excludes for a body field or a body
   * sent whole (M2a task 9, F-5, UNCONFIRMED). A path parameter is never excluded from
   * `typescript`: the extension scan reports that skip as not honoured.
   */
  excludedTargets: readonly string[];
  /**
   * The alternate names the CLI accepts for it in piped YAML or JSON input, as
   * {@link IPropertyModel.cliDataAliases}: a body field's are its property's. Empty for any other
   * parameter and for a body sent whole, where the catalogue does not place the extension (F30,
   * M10 task 807).
   */
  cliDataAliases: readonly string[];
}
