import { UnwritableShapeKind } from '@stainlex/writer-kit';

/** The refusals that leave out the Docker image of an MCP server, and not the server (F31, R93, R94). */
export const mcpDockerRefusalKinds: ReadonlySet<UnwritableShapeKind> = new Set([
  UnwritableShapeKind.mcpDockerImageWithoutName,
  UnwritableShapeKind.mcpDockerReleaseEnvironment,
]);
