import type { IMethodModel } from '@stainlex/sdk-model';

/** An SDK method that the generated MCP server offers as a tool, and where the SDK has it (F31, M9 task 770). */
export interface IMcpToolMethod {
  /** The method. */
  method: IMethodModel;
  /** The config names of its resources, from the top; empty for a method of the client. */
  resourceNames: readonly string[];
  /** The client properties that lead to it. */
  propertyPath: readonly string[];
}
