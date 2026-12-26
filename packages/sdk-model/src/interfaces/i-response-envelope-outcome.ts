import type { TypeReference } from './i-type-reference.js';

/**
 * The type a method resolves to, decided after envelope unwrapping (F6).
 *
 * @remarks
 * Returned by `ResponseEnvelopeService.buildResponseType` and spread into the method model by the
 * binding, so the fields always agree: an unwrapped property has its type here, and whether
 * the envelope requires it.
 */
export interface IResponseEnvelopeOutcome {
  /** The unwrapped property's type, else the success response's; `null` when it has no JSON body. */
  responseType: TypeReference | null;
  /**
   * The JSON pointer of the envelope's schema, when a property is unwrapped from it; `null` when the response is
   * returned as it is.
   */
  responseEnvelopePointer: string | null;
  /** The envelope property unwrapped, or `null` when the response is returned as it is. */
  responseEnvelopeProperty: string | null;
  /** Whether the envelope lists the unwrapped property under `required`; `false` when none is. */
  isResponseEnvelopePropertyRequired: boolean;
  /**
   * Whether the schema `responseType` is built from, the response's or its unwrapped property's, is a
   * `$ref` to a component schema, which makes it a component root for nested names
   * (`INestedTypeNameModel.isComponentRoot`; H's `SessionContext`,
   * `H types/workspaces/session_get_context_response.py@9be4f056`).
   */
  isResponseSchemaComponent: boolean;
}
