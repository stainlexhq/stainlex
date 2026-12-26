import type { IJsonObject, JsonValue } from '../../src/interfaces/i-json-value';

/** One tool as the server lists it, as far as a scenario compares it. */
export interface IMcpTool {
  /** The name it is called by. */
  name: string;
  /** What it does, for the model. */
  description?: string;
  /** What a client may show of it, such as `readOnlyHint`. */
  annotations?: IJsonObject;
  /** The JSON Schema of its arguments. */
  inputSchema: JsonValue;
}
