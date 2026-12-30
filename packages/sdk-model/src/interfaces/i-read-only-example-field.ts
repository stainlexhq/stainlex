/**
 * A field a README example sets inside an object that the request type does not take: the API marks it
 * read-only in a model used on both sides of the wire, or the object declares no such field.
 */
export interface IReadOnlyExampleField {
  /** The wire names from the params field down to the field. */
  path: readonly string[];
  /** The name of the model that declares the field read-only, or `null` for a field nothing declares. */
  modelName: string | null;
}
