import type { IDiagnosticLocation } from '@stainlex/diagnostics';
import type { IOpenApiSchema } from '@stainlex/openapi';

import type { IDeprecationModel } from './i-deprecation-model.js';

/**
 * A model declared under `resources.<r>.models` or by `x-stainless-model`, with the schema its
 * reference resolved to and the attributes its declaration gives.
 */
export interface IDeclaredModel {
  /** The type name, PascalCase, for example `Account`. */
  name: string;
  /** As `IModelDefinition.nameBeforeClassRename`. */
  nameBeforeClassRename: string | null;
  /**
   * As `IModelDefinition.configKeyPath`: its key under `resources.<r>.models`, or `null` for one an
   * `x-stainless-model` extension or a shared inline schema declares.
   */
  configKeyPath: string | null;
  /** The snake_case name it is declared under, for example `account`. */
  configName: string;
  /** As `IModelDefinition.resourcePath`, for example `['accounts']` or `['$shared']`. */
  resourcePath: readonly string[];
  /** As `IModelDefinition.isStandaloneApi`. */
  isStandaloneApi: boolean;
  /**
   * The canonical schema reference, for example `#/components/schemas/Account`, or `null` for an
   * alias, which has no schema of its own.
   */
  reference: string | null;
  /** The schema at the end of the reference's chain, never a bare `$ref`; `null` for an alias. */
  schema: IOpenApiSchema | null;
  /**
   * An alias's target, as written: `<resource>.<model>`, or through sub-resources
   * `<resource>.<subresource>.<model>` (UNCONFIRMED, T31-a); `null` for a model.
   */
  aliasTarget: string | null;
  /** The `param_model` as written, spelled as `aliasTarget` is, or `null`. */
  paramsModelTarget: string | null;
  /** As `IModelDefinition.deprecation`. */
  deprecation: IDeprecationModel | null;
  /** As `IModelDefinition.excludedTargets`. */
  excludedTargets: readonly string[];
  /** As `IModelDefinition.isForced`. */
  isForced: boolean;
  /** As `IModelDefinition.isParamsForced`. */
  isParamsForced: boolean;
  /**
   * The canonical references of the schemas its `deduplicate` lists, in the order it lists them
   * (`#/components/schemas/LegacyAccount`, or the pointer of an inline copy): each renders as this
   * model wherever it is used, as a `$ref` to the model's own schema does.
   */
  duplicateReferences: readonly string[];
  /** Where it is declared: its config key, or its `x-stainless-model` key in the spec. */
  location: IDiagnosticLocation;
}
