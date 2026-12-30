/** Any value plain JSON can hold, as a call of the API sends it. */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | IJsonObject;

/** A JSON object. Which keys it has is the caller's word, so a missing one is `undefined`. */
export interface IJsonObject {
  readonly [key: string]: JsonValue | undefined;
}
