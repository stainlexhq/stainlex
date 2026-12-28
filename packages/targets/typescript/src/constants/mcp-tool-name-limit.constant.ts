/**
 * How long the name of an endpoint tool, or of one of its inputs, may be in the generated MCP server (F31, M9 task 770):
 * what the strictest clients take. A longer one is cut, and ends in a hash of the whole name, so that two names that
 * start alike stay apart and one name is cut the same way in every build.
 */
export const mcpToolNameLimit = { length: 64, hashLength: 6 };
