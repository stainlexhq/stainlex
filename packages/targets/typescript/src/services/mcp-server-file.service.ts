import { type IClientModel, type ISdkModel, mcpServerPackageDirectory } from '@stainlex/sdk-model';
import { type IOutputFile, requirePackageName } from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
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
 */
export class McpServerFileService implements IMcpServerFileBuilder {
  /**
   * @param typeScriptNamingService - cases the option names.
   * @param mcpNamingService - lists the variables that hold a credential.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly mcpNamingService: McpNamingService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ mcpServer, model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { client } = model;
    const packageName = JSON.stringify(requirePackageName(model, typescriptTarget));
    const tools = [
      ...(mcpServer.isCodeToolEnabled ? ['code'] : []),
      ...(mcpServer.isDocsToolEnabled ? ['docs'] : []),
    ];
    const headers = client.isStainlessHeadersOmitted ? {} : mcpHeaders;
    const content = `import type { ToolKind } from './options';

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
`;
    return Promise.resolve([
      { path: `${mcpServerPackageDirectory}/src/server-settings.ts`, content },
    ]);
  }

  /** Lists every option's variable, then the base URL's, each once. */
  private listVariables(client: IClientModel): string[] {
    const variables = client.options.flatMap(
      ({ environmentVariable }) => environmentVariable ?? [],
    );
    return [...new Set([...variables, this.toBaseUrlVariable(client)])];
  }

  /** Lists the variables of the options that must resolve to a value, and the base URL's when no environment has one. */
  private listRequiredVariables(client: IClientModel): string[] {
    const variables = client.options.flatMap(({ environmentVariable, isRequired, defaultValue }) =>
      isRequired && defaultValue === null ? (environmentVariable ?? []) : [],
    );
    const isBaseUrlRequired = client.environments.length === 0;
    return [
      ...new Set([...variables, ...(isBaseUrlRequired ? [this.toBaseUrlVariable(client)] : [])]),
    ];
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

  /** Names the variable the SDK's client reads its base URL from (`ClientClassService`). */
  private toBaseUrlVariable({ environmentVariablePrefix }: IClientModel): string {
    return `${environmentVariablePrefix}_BASE_URL`;
  }
}
