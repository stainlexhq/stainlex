import type { IModelDefinition } from '@stainlex/sdk-model';

import type { TypePosition } from '../enums/type-position.enum.js';

/**
 * What writing a type depends on besides the type: where it is written, and the declared models,
 * which say what a model's params model is and what an interface can extend.
 *
 * @remarks
 * Built once per SDK model by `TypePositionService.buildScope`, because the writers are stateless
 * and the models are the SDK model's.
 */
export interface ITypeScope {
  /** Where the type is written. */
  position: TypePosition;
  /**
   * Whether the type is written once for both sides of the wire: a declared model used on one side
   * only, or a shared type. A property marked `readOnly` or `writeOnly` is written optional in it
   * (F19; M2-Q40, D79), where a request or response type leaves the other side's properties out and
   * keeps its own required. A declared model used on both sides is written in a response scope and,
   * as its Param form, in a request scope instead (TS-2; M2-Q40 as changed by OD-6).
   */
  isSharedType: boolean;
  /** Every declared model of the SDK model, by name. */
  definitions: ReadonlyMap<string, IModelDefinition>;
  /**
   * The reserved global type names an SDK model declares a model of (a model named `Record` hides
   * the built-in `Record` in the file that declares or imports it), so the writer names the
   * built-in as `globalThis.<name>` (D46, ruling R11).
   */
  shadowedGlobalNames: ReadonlySet<string>;
  /**
   * The module namespace of each model named like a written resource class, which the file declaring
   * that class cannot import by name, so the writer names it `<namespace>.<name>` in every file:
   * `Shared.<name>` (F21; U-54) or `<Resource>API.<name>` (H-M7 7), as `mapModelNamespaces` decides.
   * Empty unless the writer recorded the written resources for these models
   * (`TypePositionService.recordResourceLocations`).
   */
  modelNamespaces: ReadonlyMap<string, string>;
}
