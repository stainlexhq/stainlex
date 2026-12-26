import { mcpServerPackageDirectory } from '@stainlex/sdk-model';

import { mcpWorkerKvIdPlaceholder } from '../constants/mcp-worker-project.constant.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpNamingService } from './mcp-naming.service.js';
import type { McpWorkerSettingsService } from './mcp-worker-settings.service.js';
import { toCodeBlock, toCodeSpan, toMarkdownText } from './to-markdown-text.function.js';

/** Where the Worker answers, in examples. */
const exampleAddress = 'https://<name>.<account>.workers.dev';

/**
 * Writes the README of the generated Cloudflare Worker, for someone who has never deployed one (F31, D197, M9 task 759).
 */
export class McpWorkerReadmeService {
  /**
   * @param mcpWorkerSettingsService - decides how a user signs in.
   * @param mcpNamingService - lists what the operator has to set.
   */
  constructor(
    private readonly mcpWorkerSettingsService: McpWorkerSettingsService,
    private readonly mcpNamingService: McpNamingService,
  ) {}

  /**
   * Builds the README.
   *
   * @param request - the server's options and the SDK model.
   * @returns the Markdown.
   */
  buildReadme({ mcpServer, model }: IMcpServerFileRequest): string {
    const api = toMarkdownText(model.client.className);
    const isFlow = this.mcpWorkerSettingsService.findAuthorizationFlow(mcpServer, model) !== null;
    const settings = this.mcpNamingService
      .listSettings(model.client)
      .filter(({ isCredential, isRequired }) => isRequired && !isCredential)
      .map(({ environmentVariable }) => toCodeSpan(environmentVariable));
    const steps = [
      `**Install and compile the SDK**, from the root of this repository. The Worker is bundled from it and from the server beside it.\n\n${toCodeBlock('sh', './scripts/bootstrap\n./scripts/build-all')}`,
      `**Create the storage** for sign-ins. The command asks you to log in to Cloudflare the first time. Put the id it prints into \`wrangler.jsonc\`, in place of \`${mcpWorkerKvIdPlaceholder}\`.\n\n${toCodeBlock('sh', `cd ${mcpServerPackageDirectory}/cloudflare-worker\nnpm install\nnpx wrangler kv namespace create OAUTH_KV`)}`,
      ...(isFlow
        ? [
            `**Register an app** at the authorization server of the API, with the redirect URI \`${exampleAddress}/callback\` (the name is in \`wrangler.jsonc\`). Then give the Worker its id and its secret. Leave the secret out if the app has none.\n\n${toCodeBlock('sh', 'npx wrangler secret put OAUTH_CLIENT_ID\nnpx wrangler secret put OAUTH_CLIENT_SECRET')}`,
          ]
        : []),
      ...(settings.length === 0
        ? []
        : [
            `**Set what the API client needs besides**: ${settings.join(', ')}. Add each under \`vars\` in \`wrangler.jsonc\`.`,
          ]),
      `**Deploy.**\n\n${toCodeBlock('sh', 'npm run deploy')}`,
      `**Add the address to your assistant:** \`${exampleAddress}/mcp\`. It opens a page on which you sign in.`,
    ];
    const signIn = isFlow
      ? `Each user signs in at the authorization server of the ${api} API. The Worker keeps the token it gets there, and refreshes it.`
      : `Each user types their own credentials for the ${api} API on a page of the Worker.`;
    return `${[
      `# ${api} MCP server on Cloudflare Workers`,
      `This Worker serves the ${api} MCP server to people who have nothing installed. It has no \`execute\` tool, because a Worker cannot start the program that code runs in. In its place it has one tool for each method of the API. When you need \`execute\`, run the server in the folder above.`,
      '## Deploy it',
      steps
        .map((step, index) => `${String(index + 1)}. ${step.replaceAll('\n', '\n   ')}`)
        .join('\n'),
      'To try it on your own machine first, run `npm run dev` and use `http://localhost:8787/mcp`.',
      '## How users sign in',
      `${signIn} The assistant gets a token of the Worker's own, which is good for this Worker alone. It never gets the credentials.`,
      '- **What is stored** is in your KV namespace: the token only as a hash, and the credentials encrypted with it. Reading the storage alone does not give them away.',
      '- **A sign-in ends** after 30 days without use, or when the API refuses the credentials. The assistant then asks the user to sign in again.',
      `- **Anyone who finds the address can open the sign-in page.** What they can do then is what their own credentials allow. So put no credential of yours into the Worker's variables.`,
      '## Good to know',
      '- `/mcp` and `/sse` are the same server, over Streamable HTTP. The older transport, HTTP with SSE, is not there.',
      '- A client can ask for fewer tools in the address, as in `/mcp?tools=docs`, `/mcp?operation=read` or `/mcp?resource=users&no_tag=internal`. Some clients refuse more than about a hundred.',
      '- What the tools may call is set where the server is generated, under `code_exec_permissions`.',
      '- The headers that set variables or permissions on the other server are refused here.',
      '- When something fails, `npx wrangler tail` shows the log. Credentials are taken out of it.',
    ].join('\n\n')}\n`;
  }
}
