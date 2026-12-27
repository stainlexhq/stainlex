/**
 * The repository variable and the secret that a generated SDK's workflow logs in to the registry of its MCP server's
 * image with, whatever the registry: the names Stainless documents (F39,
 * `wiki/03-stainless-reference/targets/mcp.md`), which an adopted repository has already.
 */
export const dockerCredentialNames = { username: 'DOCKERHUB_USERNAME', token: 'DOCKERHUB_TOKEN' };
