/**
 * A number of the input spec that a JavaScript number cannot hold, such as `9223372036854775807`,
 * so that the published copies keep the digits the user wrote (F32).
 */
export interface IOpenApiExactNumberModel {
  /** The nearest JavaScript number, which is what the loaded documents hold. */
  value: number;
  /** The number as the spec writes it. */
  text: string;
}
