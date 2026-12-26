import type { McpScenarioStepKind } from '../enums/mcp-scenario-step-kind.enum.js';

/**
 * One step an MCP conformance scenario asks of the generated server through the shared stdio client
 * (M9 design 2 §1, S-5; M8 723).
 *
 * @remarks
 * The fields are M9's, landed here so the harness and M9's driver share one type. UNCONFIRMED until
 * M9 762 builds the driver: the argument and expectation encodings below are the minimum S-5 names
 * (`listTools`, `callTool` with a name, arguments, and expected text or error).
 */
export interface IMcpScenarioStep {
  /** Whether the step lists the tools or calls one. */
  kind: McpScenarioStepKind;
  /** The tool a `callTool` step calls; `null` for `listTools`. */
  toolName: string | null;
  /** The tool's arguments as JSON text; `null` for `listTools`. */
  argumentsJson: string | null;
  /** The text the call's result must contain; `null` when it is not checked or an error is expected. */
  expectedText: string | null;
  /** The text the call's error must contain; `null` when no error is expected. */
  expectedError: string | null;
}
