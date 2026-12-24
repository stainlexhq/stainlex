/** What `orderSchemaFields` reads of a field: a property's or a parameter's wire name and presence. */
export interface ISchemaField {
  /** The name on the wire, the sort key. */
  readonly wireName: string;
  /** Whether the field is required, which puts it in the first group. */
  readonly isRequired: boolean;
}
