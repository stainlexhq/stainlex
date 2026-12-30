import type { IObjectTypeReference } from '@stainlex/sdk-model';

/**
 * A method's own response type (`ResponseTypeService.toMethodResponse`): the JSON object it answers
 * with that no config model declares, written as a struct, or the JSON map it answers with, written
 * as a named map type (task 1332), and the type's name, `<Prefix><Method>Response`.
 */
export interface IGoMethodResponse {
  /** The type's Go name, for example `HealthCheckResponse` or `StoreInventoryResponse`. */
  name: string;
  /** The object the method answers with: a struct's properties, or a map's `additionalProperties`. */
  type: IObjectTypeReference;
  /**
   * The Go map type a map response is declared as, `map[string]int64` (WG:store.go:52@21c4647e),
   * or `null` for a struct.
   */
  mapType: string | null;
  /**
   * The declared model the object's `allOf` composes, which the struct embeds last, as the file spells
   * its Go type (`shared.ResponseWrapper`, O:agency.go:49-53@f279718), or `null`.
   */
  embeddedTypeName: string | null;
}
