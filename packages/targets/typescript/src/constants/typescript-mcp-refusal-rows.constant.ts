import { type IUnwritableShapeRow, ShapeEvidence, UnwritableShapeKind } from '@stainlex/writer-kit';

/** The kinds of shape that stop the generated MCP server and not the SDK. */
type McpShapeKind =
  | UnwritableShapeKind.mcpToolNameCollision
  | UnwritableShapeKind.mcpCredentialWithoutEnvironmentVariable
  | UnwritableShapeKind.mcpDockerImageWithoutName
  | UnwritableShapeKind.mcpDockerReleaseEnvironment;

/**
 * The refusal rows of the MCP server the `typescript` target's `mcp_server` option adds (F31, M9 task 760), raised
 * only when the option is set (`McpShapeFinderService`). All are mistakes in the config, so no SDK is evidence.
 */
export const typeScriptMcpRefusalRows: Readonly<Record<McpShapeKind, IUnwritableShapeRow>> = {
  [UnwritableShapeKind.mcpToolNameCollision]: {
    kind: UnwritableShapeKind.mcpToolNameCollision,
    userPhrase: 'another method already has its tool name',
    reason: 'two exposed methods with one MCP tool name',
    owner: 'F31 (phase 3)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.mcpCredentialWithoutEnvironmentVariable]: {
    kind: UnwritableShapeKind.mcpCredentialWithoutEnvironmentVariable,
    userPhrase: 'no environment variable can fill a credential',
    reason: 'a credential option with no environment variable',
    owner: 'F31 (phase 3)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.mcpDockerImageWithoutName]: {
    kind: UnwritableShapeKind.mcpDockerImageWithoutName,
    userPhrase: 'its Docker image has no name that a registry takes',
    reason: 'a Docker image without a name that a registry takes',
    owner: 'F31 (phase 3)',
    evidence: ShapeEvidence.notApplicable,
  },
  [UnwritableShapeKind.mcpDockerReleaseEnvironment]: {
    kind: UnwritableShapeKind.mcpDockerReleaseEnvironment,
    userPhrase:
      'it is released in another GitHub environment than npm, and the release doctor checks both logins in one',
    reason: 'a Docker image released in another environment than npm with a token',
    owner: 'F31 (phase 3)',
    evidence: ShapeEvidence.notApplicable,
  },
};
