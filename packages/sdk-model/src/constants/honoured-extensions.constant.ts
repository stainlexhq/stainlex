import { HonouredExtensionScope } from '../enums/honoured-extension-scope.enum.js';
import type { IHonouredExtension } from '../interfaces/i-honoured-extension.js';

/**
 * The catalogued extensions whose effect stainlex honours today, and where.
 *
 * @remarks
 * Each honouring task adds its extensions as it makes them take effect. A catalogued extension at a
 * valid placement that is missing here, or outside its scope, is `Config/NotYetHonoured` (P1), so
 * none is silently ignored.
 * - Task 15 (F7) reads the union variant name, the enum member extensions, `x-stainless-const` and
 *   `x-stainless-any` into the SDK model.
 * - Task 16 (F7) reads `x-stainless-model` on a component schema; `x-stainless-skip`,
 *   `x-stainless-model-skip` and `x-stainless-model-only` on a declared model's schema; and
 *   `x-stainless-param` as a
 *   params type name on a request body's schema (its `false` form, and its parameter placement,
 *   are not honoured yet).
 * - Task 19 (F6) reads `x-stainless-soft-required` on a parameter, its only placement.
 * - Task 20 (F8) binds operations with `x-stainless-method`, applies `x-stainless-override-schema`
 *   and reads `x-stainless-auth` (config winning), and carries every other catalogued extension
 *   into a model field (D31: the Go, Terraform and docs fields are carried only, and a writer
 *   refuses a field that would change its output before its owner lands). `x-stainless-snippets`
 *   and `x-stainless-examples` are no longer carried only: SDKJSON writes them (M8 task 721, D174). `x-stainless-only` is
 *   carried on a request body's media types; `x-stainless-go-rename-response-model` on a declared
 *   model. Elsewhere those two stay not honoured, as do the model extensions on a schema that is not a
 *   declared model, and `x-stainless-param` beyond a params type name.
 * - Task 34 (F6, F7, F8) reads `x-stainless-deprecation-message` on an operation, a declared model's
 *   schema, a property and a union variant. On any other schema (an array item, a parameter's
 *   schema) it stays not honoured.
 * - Task 35 (F6, F7) reads `x-stainless-skip`, `x-stainless-model-skip` and `x-stainless-model-only` on a
 *   declared model's schema, a property and a union variant (D47), where Task 16 read them on a
 *   declared model's schema only. On any other schema they stay not honoured.
 * - Task 33 (F7) reads `x-stainless-naming` on any schema, where a type, a union variant or a model
 *   carries it (erratum 33-R1); the catalogue places it on schemas only. It reads
 *   `x-stainless-typescript-use-array-suffix` on any schema that is not a declared model's, where
 *   it names an inline array item (erratum 33-R2). On a declared model, whose name the config
 *   gives, its effect is UNCONFIRMED, so it stays not honoured there.
 * - Task 40 (F6, F8) reads a string `x-stainless-param` on a parameter and on a parameter's own
 *   schema as the parameter's SDK name (erratum 40-R1). On the schema of a body sent whole with no
 *   params type, the name names nothing, so `MethodBindingService` reports it not honoured. Its
 *   `false` form stays not honoured. It reads `x-stainless-only` on the media types of an
 *   operation's success response too.
 * - M2a task 9 (F6, F7, F8; D73, D82) widens the skip, model-skip, model-only and deprecation
 *   readings: to a component schema every use of which is a property, a union variant or a query,
 *   header or cookie parameter's schema, directly or as its lone `allOf` entry (F-3); to a
 *   parameter's own schema, except a path parameter's deprecation and its skip that leaves
 *   typescript out; to `x-stainless-skip: true` on an `allOf` entry of a schema that is no declared
 *   model, which skips the schema it composes (ruling 9-a); and to a request body's own skip (F-5).
 *   A component also used anywhere else (a response root, an array item, a request body, a path
 *   parameter, a union entry the union collapses to) stays not honoured.
 * - M8 task 707 (F30) carries `x-stainless-cli-data-alias` into `IPropertyModel.cliDataAliases`
 *   (D31: carried only; M10's CLI writer reads it).
 */
export const honouredExtensions: readonly IHonouredExtension[] = [
  { name: 'x-stainless-any', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-variantName', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-renameMap', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-const', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-enum-deprecations', scope: HonouredExtensionScope.anywhere },
  { name: 'x-enum-descriptions', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-model', scope: HonouredExtensionScope.componentSchema },
  { name: 'x-stainless-skip', scope: HonouredExtensionScope.targetInclusionPlacement },
  { name: 'x-stainless-model-skip', scope: HonouredExtensionScope.targetInclusionPlacement },
  { name: 'x-stainless-model-only', scope: HonouredExtensionScope.targetInclusionPlacement },
  { name: 'x-stainless-deprecation-message', scope: HonouredExtensionScope.deprecationPlacement },
  {
    name: 'x-stainless-param',
    scope: HonouredExtensionScope.paramName,
    remainingOwner: 'F8 (phase 2)',
  },
  { name: 'x-stainless-soft-required', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-method', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-override-schema', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-empty-object', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-naming', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-nominal', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-pagination-property', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-useDefault', scope: HonouredExtensionScope.anywhere },
  {
    name: 'x-stainless-typescript-use-array-suffix',
    scope: HonouredExtensionScope.undeclaredSchema,
  },
  {
    name: 'x-stainless-go-rename-response-model',
    scope: HonouredExtensionScope.declaredModelSchema,
  },
  { name: 'x-stainless-only', scope: HonouredExtensionScope.bodyMediaType },
  { name: 'x-stainless-snippets', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-examples', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-terraform-configurability', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-collection-type', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-terraform-always-send', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-auth', scope: HonouredExtensionScope.anywhere },
  { name: 'x-stainless-cli-data-alias', scope: HonouredExtensionScope.anywhere },
];
