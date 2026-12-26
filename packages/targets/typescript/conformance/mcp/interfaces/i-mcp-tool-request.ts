import type { IJsonObject } from '../../src/interfaces/i-json-value';

/** One call of a tool. */
export interface IMcpToolRequest {
  /** The tool's name. */
  name: string;
  /** Its arguments. */
  arguments: IJsonObject;
}
