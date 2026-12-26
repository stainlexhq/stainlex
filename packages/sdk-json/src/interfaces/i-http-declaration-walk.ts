import type { IDocumentedSchemas, IModelDefinition } from '@stainlex/sdk-model';
import type { ISdkJsonTypeDeclaration } from '@stainlex/writer-kit';

/**
 * What one run of `HttpDeclarationWriter` carries (F45, M20 task 1572).
 */
export interface IHttpDeclarationWalk {
  /** The path of each model SDKJSON holds, by its type name. */
  modelPaths: ReadonlyMap<string, string>;
  /** Every declared model, by its type name. */
  definitions: ReadonlyMap<string, IModelDefinition>;
  /** The schemas only the documentation shows: error bodies and envelopes, and what they refer to. */
  documentedSchemas: IDocumentedSchemas;
  /** Every type, field and value declared so far, by path, in the order declared. */
  types: Map<string, ISdkJsonTypeDeclaration>;
  /** Each declaration typed by a model or a schema declared once, with the path whose children it shares. */
  sharedChildren: Map<string, string>;
}
