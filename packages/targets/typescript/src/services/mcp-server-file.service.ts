import {
  type IClientModel,
  type IMcpServerModel,
  type ISdkModel,
  mcpServerPackageDirectory,
} from '@stainlex/sdk-model';
import {
  DiagnosticSeverity,
  type IOutputFile,
  type ITargetWarning,
  requirePackageName,
} from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { IMcpWarningFinder } from '../interfaces/i-mcp-warning-finder.js';
import type { McpCallerSettingsService } from './mcp-caller-settings.service.js';
import type { McpNamingService } from './mcp-naming.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** Tells the API that a request came through the MCP server. */
const mcpHeaders = { 'X-Stainless-MCP': 'true' };

/**
 * Writes `src/server-settings.ts`: what the config and the SDK decide of the generated MCP server's entry (F31, M9
 * task 745).
 *
 * @remarks
 * `src/server.ts`, `src/api-client.ts` and `src/index.ts`, which read it, are templates: they are the same for every SDK.
 *
 * - **Tools.** `enable_code_tool` and `enable_docs_tool`. The server's flags narrow the list and never add to it.
 * - **Instructions.** `instructions`, which `src/instructions.ts` adds to its own text (M9 task 746).
 * - **Client.** The SDK's class, re-exported as `ApiClient`, so that no class name can clash with one the server
 *   uses. It reads its own environment variables; they are listed for the server's messages, and the required ones so
 *   that a missing one is named before the class refuses in terms of its constructor.
 * - **Callers.** What a caller of the HTTP transport can set of that client, and in which headers (M9 task 751).
 * - **OAuth.** `oauth_resource_metadata`, and whether `oauth_authorization_flow` is set (M9 task 752).
 */
export class McpServerFileService implements IMcpServerFileBuilder, IMcpWarningFinder {
  /**
   * @param typeScriptNamingService - cases the option names.
   * @param mcpNamingService - lists the variables that hold a credential, and those the server needs.
   * @param mcpCallerSettingsService - decides what an HTTP caller can set.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly mcpNamingService: McpNamingService,
    private readonly mcpCallerSettingsService: McpCallerSettingsService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ mcpServer, model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { client } = model;
    const packageName = JSON.stringify(requirePackageName(model, typescriptTarget));
    const tools = this.listTools(mcpServer);
    const headers = client.isStainlessHeadersOmitted ? {} : mcpHeaders;
    const content = `import type { AuthorizationOptions, ClientOption } from './caller';
import type { SettingsHeaders } from './http-refusal';
import type { OAuthSettings } from './oauth-resource';
import type { ToolKind } from './tool-selection';

export { ${client.className} as ApiClient } from ${packageName};

/** The tools the server was generated with. */
export const generatedTools: readonly ToolKind[] = ${JSON.stringify(tools)};

/** What the server calls the API when it tells a model about it. */
export const apiName = ${JSON.stringify(client.className)};

/** What it tells the model besides. */
export const configuredInstructions: string | undefined = ${
      mcpServer.instructions === null ? 'undefined' : JSON.stringify(mcpServer.instructions)
    };

/** The headers the API client adds to every request. */
export const clientHeaders: Record<string, string> = ${JSON.stringify(headers)};

/** The environment variables the API client reads its options from. */
export const clientVariables: readonly string[] = ${JSON.stringify(this.listVariables(client))};

/** Those of them it cannot be created without. */
export const requiredVariables: readonly string[] = ${JSON.stringify(this.listRequiredVariables(client))};

/** The options it cannot be created without that no environment variable gives. */
export const unsuppliedOptions: readonly string[] = ${JSON.stringify(this.listUnsuppliedOptions(model))};

/** What the API's credentials are called, for the log to take their values out. */
export const credentialNames: readonly string[] = ${JSON.stringify(this.listCredentialNames(model))};

/** The options of the API client, and what an HTTP caller can do with each. */
export const clientOptions: readonly ClientOption[] = ${JSON.stringify(this.mcpCallerSettingsService.listClientOptions(model))};

/** The options an HTTP caller's \`Authorization\` header fills. */
export const authorizationOptions: AuthorizationOptions = ${JSON.stringify(this.mcpCallerSettingsService.findAuthorizationOptions(model))};

/** The headers in which an HTTP caller gives settings. */
export const settingsHeaders: SettingsHeaders = ${JSON.stringify(this.mcpNamingService.settingsHeaders)};

/** Where an HTTP caller signs in, when the server describes that. */
export const oauthSettings: OAuthSettings | null = ${JSON.stringify(mcpServer.oauthResourceMetadata)};

/** Whether users sign in through the server itself, which only the Cloudflare Worker does. */
export const isAuthorizationFlowConfigured: boolean = ${String(mcpServer.oauthAuthorizationFlow !== null)};
`;
    return Promise.resolve([
      { path: `${mcpServerPackageDirectory}/src/server-settings.ts`, content },
    ]);
  }

  /**
   * Finds a server whose config turns off both of its default tools (F31 acceptance 3). It would offer something only
   * when started with `--tools=all`, for the endpoint tools.
   *
   * @param model - the SDK model.
   * @returns one Error, `MCP/NoToolsEnabled`, located at `mcp_server`; none otherwise.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[] {
    const mcpServer = model.typescriptTarget?.mcpServer ?? null;
    return mcpServer === null || this.listTools(mcpServer).length > 0
      ? []
      : [
          {
            code: 'MCP/NoToolsEnabled',
            severity: DiagnosticSeverity.error,
            specPointer: null,
            configKeyPath: 'targets.typescript.options.mcp_server',
            description:
              'Both tools of the MCP server are off, so it would offer neither of its default tools. Set `enable_code_tool` or `enable_docs_tool` to `true`, or remove `mcp_server`.',
            detail: 'Owner: F31, phase 3 (M9 task 763).',
          },
        ];
  }

  /** Lists the tools the config leaves on, in the order the server lists them. */
  private listTools({ isCodeToolEnabled, isDocsToolEnabled }: IMcpServerModel): string[] {
    return [...(isCodeToolEnabled ? ['code'] : []), ...(isDocsToolEnabled ? ['docs'] : [])];
  }

  /** Lists every option's variable, then the base URL's, each once. */
  private listVariables(client: IClientModel): string[] {
    const variables = client.options.flatMap(
      ({ environmentVariable }) => environmentVariable ?? [],
    );
    return [...new Set([...variables, this.mcpNamingService.toBaseUrlVariable(client)])];
  }

  /** Lists the variables of the options that must resolve to a value, and the base URL's when no environment has one. */
  private listRequiredVariables(client: IClientModel): string[] {
    return this.mcpNamingService
      .listSettings(client)
      .filter(({ isRequired }) => isRequired)
      .map(({ environmentVariable }) => environmentVariable);
  }

  /** Lists the options that must resolve to a value and have neither a variable nor a default, as the SDK spells them. */
  private listUnsuppliedOptions({ client, casing }: ISdkModel): string[] {
    return client.options
      .filter(
        ({ environmentVariable, isRequired, defaultValue }) =>
          isRequired && defaultValue === null && environmentVariable === null,
      )
      .map((option) => this.typeScriptNamingService.toOptionName(option, casing));
  }

  /** Lists each credential option's name and variable, then the name each API key is sent under. */
  private listCredentialNames({ client, casing }: ISdkModel): string[] {
    const optionNames = client.options
      .filter(({ credentialRole }) => credentialRole !== null)
      .map((option) => this.typeScriptNamingService.toOptionName(option, casing));
    return [
      ...new Set([
        ...optionNames,
        ...this.mcpNamingService.listCredentialVariables(client),
        ...client.securitySchemes.flatMap(({ apiKeyName }) => apiKeyName ?? []),
      ]),
    ];
  }
}
