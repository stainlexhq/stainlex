import { mcpServerPackageDirectory } from '@stainlex/sdk-model';

import { mcpWorkerKvIdPlaceholder } from '../constants/mcp-worker-project.constant.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpNamingService } from './mcp-naming.service.js';
import type { McpWorkerSettingsService } from './mcp-worker-settings.service.js';
import { toCodeBlock, toCodeSpan, toMarkdownText } from './to-markdown-text.function.js';

/** How to delete what a Worker that Stainless generated stored in a Durable Object, in a `wrangler.jsonc`. */
const deletionExample = `"migrations": [
  { "tag": "v1", "new_sqlite_classes": ["MyMCP"] },
  { "tag": "v2", "deleted_classes": ["MyMCP"] }
]`;

/**
 * What to know when this Worker takes the place of one that Stainless generated. The rules are Cloudflare's
 * (https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/, read on
 * 2026-12-26).
 */
const replacementSteps = `1. **Keep the address.** Put the old \`name\`, \`routes\` and \`vars\` into \`wrangler.jsonc\`. With the name that is there now, you get a second Worker at a new address.
2. **Delete the old Durable Object, only if you keep the old name.** This Worker has none. Copy the old \`migrations\` list, and add an entry with a new \`tag\` and the class in \`deleted_classes\`, such as this one. Leave the old \`durable_objects\` binding out. **It deletes its data for good,** so deploy this Worker under its own name first and try it.

   ${toCodeBlock('json', deletionExample).replaceAll('\n', '\n   ')}
3. **Create new storage,** as above. Users have to sign in once more. A sign-in that the old Worker stored is not read: it is ended, and the user is asked again.
4. **Tell your users** that each API method has a tool of its own here, in place of \`execute\`, and that \`/sse\` takes Streamable HTTP alone.`;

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
      `**Keep your \`wrangler.jsonc\`.** Building the SDK again writes the file anew, without your id, \`vars\` and routes. Build with \`--integrate\`, which keeps your edits, or put them back before you deploy.`,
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
      '- **Old sign-ins stay for a while.** Someone who signs in again gets a new entry, and the old one, still encrypted, is deleted 30 days after its last use.',
      '- **A sign-in ends** after 30 days without use, or when the API refuses the credentials. The assistant then asks the user to sign in again. An API that answers 401 for a single method that a user may not call has the same effect: that call ends the sign-in. It should answer 403 there.',
      ...(isFlow
        ? [
            "- **If the API's authorization server takes each refresh token only once,** two renewals at the same moment in different places of Cloudflare's network can still end a sign-in, and the user signs in again.",
          ]
        : []),
      `- **Anyone who finds the address can open the sign-in page.** What they can do then is what their own credentials allow. So put no credential of yours into the Worker's variables.`,
      '## Replace a Worker that Stainless generated',
      replacementSteps,
      '## Good to know',
      ...this.listNotes(isFlow),
    ].join('\n\n')}\n`;
  }

  /** Lists what is good to know once the Worker runs. */
  private listNotes(isFlow: boolean): readonly string[] {
    return [
      '- `/mcp` and `/sse` are the same server, over Streamable HTTP. The older transport, HTTP with SSE, is not there.',
      '- A client can ask for fewer tools in the address, as in `/mcp?tools=docs`, `/mcp?operation=read` or `/mcp?resource=users&no_tag=internal`. Some clients refuse more than about a hundred.',
      '- What the tools may call is set where the server is generated, under `code_exec_permissions`.',
      '- The headers that set variables or permissions on the other server are refused here.',
      '- When something fails, `npx wrangler tail` shows the log. Credentials are taken out of it.',
      ...(isFlow
        ? [
            "- When users cannot sign in, look at `OAUTH_CLIENT_SECRET` first: it may be missing or wrong. The log has a line with the status and the error of the API's authorization server. `invalid_client` means the id or the secret, and `invalid_grant` often a redirect URI that is not registered.",
          ]
        : []),
    ];
  }
}
