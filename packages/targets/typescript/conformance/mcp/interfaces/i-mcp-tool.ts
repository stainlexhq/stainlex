import type { JsonValue } from '../../src/interfaces/i-json-value';

/** One tool as the server lists it, as far as a scenario compares it. */
export interface IMcpTool {
  /** The name it is called by. */
  name: string;
  /** The JSON Schema of its arguments. */
  inputSchema: JsonValue;
}
