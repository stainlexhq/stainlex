import { McpReadmeSectionKind } from '../enums/mcp-readme-section-kind.enum.js';

/** The sections of the MCP package's README, in order. A slot whose task is not written yet adds no text. */
export const mcpReadmeSectionPlan: readonly McpReadmeSectionKind[] = [
  McpReadmeSectionKind.install,
  McpReadmeSectionKind.tools,
  McpReadmeSectionKind.remote,
  McpReadmeSectionKind.docker,
  McpReadmeSectionKind.cloudflareWorker,
  McpReadmeSectionKind.publicDeployment,
  McpReadmeSectionKind.permissions,
  McpReadmeSectionKind.license,
];

/** The documentation search tool's line in the README. */
export const docsToolDescription =
  "`search_docs` searches this API's documentation and returns the methods and guides that fit a task, with their signatures and examples.";

/** The code tool's line in the README. */
export const codeToolDescription =
  '`execute` runs TypeScript code that calls the API through a ready-made SDK client, so a model can chain several calls in one step. The code runs in a Deno sandbox. npm installs Deno with the server; if that was left out, install Deno yourself or point `DENO_PATH` at its program.';

/** What a host may say of the bundle's signature. */
export const bundleStatement =
  'It is self-signed: it proves no publisher, and a host or `mcpb verify` may call it not signed.';

/** What the bundle leaves out. */
export const bundleDenoStatement =
  'It does not hold Deno, which the `execute` tool needs: install that too.';

/** The text above the table of headers in the README's remote section. */
export const remoteIntroduction =
  "Start the server with `--transport=http`, and a client can reach it over the network. A client may send each credential in a header instead of the server's environment:";

/** The checklist of a server the public can reach, as the README lists it. */
export const publicDeploymentChecklist: readonly string[] = [
  'Give the server a **scoped API key**, one that can do only what the server is for, never an administrator key.',
  'Put **OAuth** in front of it, so each user brings their own credential and none is shared.',
  "Start it with **`--no-client-header-overrides`**, so a client cannot set the server's environment values or its permissions through headers.",
];

/** What the method permissions do and do not protect, said plainly. */
export const permissionsStatement =
  "The server's permissions (`--code-allowed-methods`, `--code-blocked-methods`, `--code-allow-http-gets`) are checked on every call made through the server, and the server enforces them. They are not a security boundary around your API: anyone who holds the API key can call the API without the server. A **scoped API key is still the strongest control**, so use one.\n\nThe allowed methods are added to the GETs that `--code-allow-http-gets` or this server's own configuration allows. To allow the named methods alone, add `--code-allow-http-gets=false`.";
