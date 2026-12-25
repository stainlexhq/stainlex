import {
  CredentialRole,
  type IClientModel,
  type IClientOptionModel,
  mcpServerPackageDirectory,
  OptionTransportLocation,
  ParameterLocation,
} from '@stainlex/sdk-model';
import { type IOutputFile, requirePackageName } from '@stainlex/writer-kit';

import { mcpDenoVersions } from '../constants/mcp-deno-version.constant.js';
import { mcpSandboxLimits } from '../constants/mcp-sandbox-limits.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The parts of a name that say an option is a credential, whatever else the config says of it. */
const credentialNamePattern = /key|token|secret|passw|credential|auth|signature|private/iu;

/** The credentials that are names rather than secrets, so that hiding them in an answer would spoil its data. */
const openRoles: ReadonlySet<CredentialRole | null> = new Set([
  CredentialRole.username,
  CredentialRole.clientId,
]);

/**
 * Writes `src/code-settings.ts`: what the config and the SDK decide of the generated MCP server's code tool (F31, M9
 * task 747; D192, D195).
 *
 * @remarks
 * The code tool, its runner, its gate and the program in the sandbox, which read it, are templates.
 *
 * - **Credentials.** The sandbox gets a stand-in for each option listed here, and the values of the others. An option is
 *   a credential when it belongs to a security scheme, when its name says so, or when nothing says what it is for
 *   (neither sent with requests nor part of the base URL): a webhook secret is such a one. The gate takes the headers
 *   and query parameters that carry them from the server's own client alone.
 * - **Limits and Deno.** `mcpSandboxLimits` and `mcpDenoVersions`.
 */
export class McpCodeToolFileService implements IMcpServerFileBuilder {
  /**
   * @param typeScriptNamingService - cases the option names.
   */
  constructor(private readonly typeScriptNamingService: TypeScriptNamingService) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { client, casing } = model;
    const credentials = client.options.filter((option) => this.isCredential(option));
    const credentialOptions = credentials.map((option) => ({
      name: this.typeScriptNamingService.toOptionName(option, casing),
      isSecret: !openRoles.has(option.credentialRole),
    }));
    const content = `/** The npm package of the SDK, which the sandbox may read. */
export const sdkPackageName = ${JSON.stringify(requirePackageName(model, typescriptTarget))};

/** One client option that holds a credential. */
export interface CredentialOption {
  /** Its name, as the client's constructor takes it. */
  name: string;
  /** Whether its value is hidden in what the API answers. A user name is not, as it may be ordinary data. */
  isSecret: boolean;
}

/** The client options the sandbox gets a stand-in for, never their value. */
export const credentialOptions: readonly CredentialOption[] = ${JSON.stringify(credentialOptions)};

/** The headers that carry a credential, besides \`Authorization\` and \`Cookie\`. */
export const credentialHeaders: readonly string[] = ${JSON.stringify(
      this.listCarriers(client, credentials, ParameterLocation.header),
    )};

/** The query parameters that carry a credential. */
export const credentialQueryNames: readonly string[] = ${JSON.stringify(
      this.listCarriers(client, credentials, ParameterLocation.query),
    )};

/** The environment variables the sandbox gets with their values, because none holds a credential. */
export const openVariables: readonly string[] = ${JSON.stringify(this.listOpenVariables(client))};

/** The variable that sets how much the client logs. The sandbox may read it and finds it unset. */
export const logVariable = ${JSON.stringify(`${client.environmentVariablePrefix}_LOG`)};

/** What one run of submitted code may use. */
export const sandboxLimits = ${JSON.stringify(mcpSandboxLimits, null, 2)};

/** The oldest Deno the sandbox is safe on. */
export const minimumDenoVersion = ${JSON.stringify(mcpDenoVersions.minimum)};
`;
    return Promise.resolve([
      { path: `${mcpServerPackageDirectory}/src/code-settings.ts`, content },
    ]);
  }

  /** Whether an option may hold a credential. When in doubt it does. */
  private isCredential(option: IClientOptionModel): boolean {
    const { name, environmentVariable, securitySchemeName, serverVariable, transport } = option;
    return (
      securitySchemeName !== null ||
      (transport === null && serverVariable === null) ||
      [name, environmentVariable ?? '', transport?.name ?? ''].some((text) =>
        credentialNamePattern.test(text),
      )
    );
  }

  /** Lists the names under which credentials are sent in one place, each once. */
  private listCarriers(
    { securitySchemes }: IClientModel,
    credentials: readonly IClientOptionModel[],
    location: ParameterLocation.header | ParameterLocation.query,
  ): string[] {
    const transportLocation = OptionTransportLocation[location];
    return [
      ...new Set([
        ...securitySchemes.flatMap(({ apiKeyLocation, apiKeyName }) =>
          apiKeyLocation === location ? (apiKeyName ?? []) : [],
        ),
        ...credentials.flatMap(({ transport }) =>
          transport?.location === transportLocation ? transport.name : [],
        ),
      ]),
    ];
  }

  /** Lists the variables of the options that are no credential, except those a credential shares. */
  private listOpenVariables({ options }: IClientModel): string[] {
    const credentialVariables = options
      .filter((option) => this.isCredential(option))
      .map(({ environmentVariable }) => environmentVariable);
    const variables = options.flatMap(({ environmentVariable }) => environmentVariable ?? []);
    return [...new Set(variables)].filter((variable) => !credentialVariables.includes(variable));
  }
}
