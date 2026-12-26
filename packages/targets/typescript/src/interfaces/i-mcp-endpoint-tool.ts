import type { IMcpJsonSchema } from './i-mcp-json-schema.js';

/** The hints of an MCP tool, each left out when it does not hold. A client shows them; they grant nothing. */
export interface IMcpToolAnnotations {
  /** It sends a GET. */
  readOnlyHint?: true;
  /** It sends a DELETE. */
  destructiveHint?: true;
  /** It sends a PUT. */
  idempotentHint?: true;
}

/** One tool of the generated MCP server's `endpoint-tools.json`: its `EndpointTool` (`endpoint-tools.ts`, F31). */
export interface IMcpEndpointTool {
  /** Its name: the config's `mcp.tool_name`, else the method's and its resources'. */
  name: string;
  /** The dotted name of the SDK method it calls, as `methods.ts` has it. */
  method: string;
  /** The dotted config name of the method's resource, or `$client`. */
  resource: string;
  /** Whether it only reads. */
  operation: 'read' | 'write';
  /** `mcp.tags` of the method and of the resources above it. */
  tags: readonly string[];
  /** What it does. */
  description: string;
  /** Its hints. */
  annotations: IMcpToolAnnotations;
  /** What it takes, which refers to the models of the same file. */
  inputSchema: IMcpJsonSchema;
  /** The inputs that are positional arguments of the method, in order. */
  positional: readonly string[];
  /** Whether the method has a params argument. */
  hasParams: boolean;
  /** The params field of each input that is named otherwise. */
  renamed: Readonly<Record<string, string>>;
  /** The input whose fields are params fields themselves (`IMethodModel.isBodySpread`), or `null`. */
  spread: string | null;
  /** The paths in the input that hold a file, `*` for each item of a list or a map. */
  files: ReadonlyArray<readonly string[]>;
}
