/** The script the MCP server's test step runs, in the check workspace. */
export const mcpCheckScriptName = 'list-mcp-tools.cjs';

/** The folder of the check workspace that holds the copy of the MCP server's package. */
export const mcpCheckPackageFolder = 'mcp-server';

/**
 * Starts the compiled server as an MCP client does, over stdio, and asks for its tools (F31, M9 task 765).
 *
 * @remarks
 * It is stainlex's check and is not part of the SDK. The generated package has no tests of its own. The server starts
 * without a credential and sends no request, so the script needs neither. What the server logs goes to stderr, which
 * the check's diagnostic shows.
 */
export const mcpCheckScript = `const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

async function main() {
  const client = new Client({ name: 'stainlex-build', version: '0.0.0' });
  const args = ['${mcpCheckPackageFolder}/dist/index.js'];
  await client.connect(new StdioClientTransport({ command: process.execPath, args }));
  const { tools } = await client.listTools();
  await client.close();
  if (tools.length === 0) {
    throw new Error('The MCP server started and offers no tool.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
`;
