import type { IMcpSettingsHeaders } from '../interfaces/i-mcp-settings-headers.js';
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
  '`execute` runs TypeScript code that calls the API through a ready-made SDK client, so a model can chain several calls in one step. The code runs in a Deno process of its own. npm installs Deno with the server; if that was left out, install Deno yourself or point `DENO_PATH` at its program.';

/** The tools for each method, as the README offers them, and when they are the better choice. */
export const endpointToolsStatement = `### One tool for each API method

With \`--tools=all\` the server also offers one tool for each method, such as \`create_users\`. Choose which with \`--resource\`, \`--operation\` (\`read\` or \`write\`), \`--tag\` and \`--tool\`, or leave some out with \`--no-resource\`, \`--no-operation\`, \`--no-tag\` and \`--no-tool\`, which always win:

\`\`\`sh
--tools=all --operation=read --no-tag=internal
\`\`\`

Over HTTP, a request can narrow the choice further in its query: \`?resource=users&no_operation=write\`.

- **Use it** when an assistant should have a few known methods, when a person approves each call by its name, or when Deno cannot be installed.
- **Keep the default** for anything larger. Each method adds 500 to 2,000 characters to the list of tools, so 1,000 methods with ordinary models make about 1.1 million, while the default tools stay the same size for any API. Some clients refuse more than about a hundred tools in all, and others read the whole list first.

The tools accept the values that the API had when this package was built. When the API gains a value for a field with a fixed list, install a newer version. An answer may have 8 MB. Four calls run at once for each program that \`--max-code-runs\` allows, and further ones wait as code does.`;

/** What the choice of those tools does not do, for a server that also runs code. */
export const endpointToolsLimitStatement =
  'When you use any of these options, `execute` is left out, because code could still call a method that has no tool; to have both, name it: `--tools=all,code`, or `tools=all,code` in a query. To block methods for good, use the permissions below, which hold for all tools.';

/** What a host may say of the bundle's signature. */
export const bundleStatement =
  'It is self-signed: it proves no publisher, and a host or `mcpb verify` may call it not signed.';

/** What the bundle leaves out. */
export const bundleDenoStatement =
  'It does not hold Deno, which the `execute` tool needs: install that too.';

/** The text above the table of headers in the README's remote section. */
export const remoteIntroduction =
  'With `--transport=http` the server answers MCP requests at `/`, for any number of callers at once. It listens on this machine only, unless `--host` names another address:';

/** What a caller's own credentials do, above the table of their headers. */
export const callerCredentialsStatement =
  "A caller can send its own credentials with each request, as `Authorization: Bearer` or `Authorization: Basic` when the API has that scheme, or in the headers below. None of the credentials in the server's environment is used for such a request.";

/** What becomes of a caller without a credential. */
export const unsignedCallerStatement =
  "**A caller that sends none uses the server's**, so set none there when others can reach the server.";

/** The same, for a server that describes where to sign in. */
export const oauthResourceStatement =
  "Every request needs a credential. One without gets the status 401 and the address of `/.well-known/oauth-protected-resource`, where an MCP client learns which authorization server signs its user in. That is why the server does not start over HTTP without `--public-url`; put your own address there. When the address has a path, such as `/mcp`, pass `/.well-known/oauth-protected-resource/mcp` on to the server as well.\n\nThe server does not check a caller's token. It passes it on to the API, which must check it, also that it was issued for this use. When the API refuses the token, the client is asked to sign in again. The Cloudflare Worker that `generate_cloudflare_worker` adds to this package issues tokens of its own instead.";

/** All there is to say of HTTP when the users sign in through the server itself. */
export const authorizationFlowStatement =
  'The users of this API sign in with OAuth, and over HTTP only the Cloudflare Worker of this server does that (`generate_cloudflare_worker` in the configuration it was generated with). The server in this package runs over stdio alone.';

/** Where the Worker is, for a server that has one. */
export const workerStatement = `## Cloudflare Worker

\`cloudflare-worker/\` holds this server as a Cloudflare Worker, for people who should install nothing: they add its address to their assistant and sign in on a page. It has no \`execute\`, and one tool for each API method in its place. The \`README.md\` in that folder has the steps to deploy it. It is in the repository of the SDK, not in the npm package.`;

/** The option that gives the server's address, with an example to put one's own in place of. */
export const examplePublicUrlOption = '--public-url=https://mcp.example.com';

/** How many programs run at once. */
export const codeRunsStatement =
  'Code runs in a program of its own for each call. As many run at once as the machine has processors, 8 at most; `--max-code-runs` sets another number. Further calls wait for ten seconds and are then told that the server is busy. With two or more places, one caller never has them all.';

/** The flags of a server that is not used from this machine alone. */
export const remoteFlagsStatement =
  `When clients reach the server under a name, give its address with \`--public-url\`, such as \`${examplePublicUrlOption}\`: requests for any other name are then refused, except \`localhost\` and IP addresses. The server answers at \`/\` alone, so when the address has a path, the proxy in front must take that path away. ` +
  'Requests from web pages are refused too, unless `--allowed-origins` lists the origin of the page. The server speaks plain HTTP, so put a proxy with HTTPS in front of it. `GET /health` answers `OK`.';

/** What the two settings headers do, given their names. */
export const describeSettingsHeaders = ({
  environment,
  permissions,
}: IMcpSettingsHeaders): string =>
  `Two more headers hold a JSON object each. \`${environment}\` sets environment variables of the API client for one request, but never the address of the API; when the API client puts a variable into the path or the body of its calls, a request that sets one is refused. The server's own values that a caller does not replace, and that are no credentials, stay in use. \`${permissions}\` takes \`allow_http_gets\`, \`allowed_methods\` and \`blocked_methods\`, and can only narrow what the server allows. \`--no-client-header-overrides\` turns both off, and a request that has either is then refused.`;

/** The checklist of a server the public can reach, as the README lists it. */
export const publicDeploymentChecklist: readonly string[] = [
  'Give the server a **scoped API key**, one that can do only what the server is for, never an administrator key.',
  "Leave the credentials out of the **server's environment**, and let each user send their own.",
  'Start it with **`--no-client-header-overrides`**, so a client cannot set values of the API client through headers.',
];

/** What the method permissions do and do not protect, said plainly. */
export const permissionsStatement =
  "The server's permissions (`--code-allowed-methods`, `--code-blocked-methods`, `--code-allow-http-gets`) are checked on every call made through the server, and the server enforces them. They are not a security boundary around your API: anyone who holds the API key can call the API without the server. A **scoped API key is still the strongest control**, so use one.\n\nThe allowed methods are added to the GETs that `--code-allow-http-gets` or this server's own configuration allows. To allow the named methods alone, add `--code-allow-http-gets=false`.";
