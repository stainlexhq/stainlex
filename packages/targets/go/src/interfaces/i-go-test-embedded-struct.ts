/** One composed model's params form a generated Go call sets in the params struct (M8 task 735). */
export interface IGoTestEmbeddedStruct {
  /** The embedded field's name, for example `BaseParam`. */
  name: string;
  /** Its qualified type, for example `acme.BaseParam`. */
  typeName: string;
  /** Its fields as gofmt aligns them, each its key with the colon and its value with the comma. */
  fieldRows: ReadonlyArray<readonly string[]>;
}
