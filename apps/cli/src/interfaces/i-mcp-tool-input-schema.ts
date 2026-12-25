import type { IMcpToolPropertySchema } from './i-mcp-tool-property-schema.js';

/**
 * The closed JSON Schema of a tool's input, derived from the command's arguments, its options and the global flags
 * that the access level serves (M11 design v2 §3).
 */
export interface IMcpToolInputSchema {
  /** Always an object. */
  type: 'object';
  /** One property per served argument, option and global flag, named by the argument or the option's attribute. */
  properties: Record<string, IMcpToolPropertySchema>;
  /** The required arguments and mandatory options. */
  required: string[];
  /** Always `false`: an unknown field is refused, never ignored. */
  additionalProperties: false;
}
