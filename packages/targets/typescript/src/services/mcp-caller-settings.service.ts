import {
  CredentialRole,
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  OptionTransportLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { DiagnosticSeverity, type ITargetWarning } from '@stainlex/writer-kit';

import { mcpNoBearerMessage } from '../constants/mcp-no-bearer-message.constant.js';
import type { IMcpAuthorizationOptions } from '../interfaces/i-mcp-authorization-options.js';
import type { IMcpBasicOptions } from '../interfaces/i-mcp-basic-options.js';
import type { IMcpClientOption } from '../interfaces/i-mcp-client-option.js';
import type { IMcpWarningFinder } from '../interfaces/i-mcp-warning-finder.js';
import { isCredentialOption } from './is-credential-option.function.js';
import type { McpNamingService } from './mcp-naming.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The transports of an option that the code tool's gate cannot put in place of the sandbox's own value. */
const fixedLocations: ReadonlySet<OptionTransportLocation> = new Set([
  OptionTransportLocation.path,
  OptionTransportLocation.body,
]);

/**
 * Decides what a caller of the generated MCP server's HTTP transport can set of the API client (F31, M9 task 751; R44,
 * R74).
 *
 * @remarks
 * Nothing that has a say in where requests go is a caller's to set: the base URL, the options that fill one in
 * (`server_variable`), and the log level. Otherwise a caller could have the operator's credentials sent elsewhere.
 */
export class McpCallerSettingsService implements IMcpWarningFinder {
  /**
   * @param typeScriptNamingService - cases the option names.
   * @param mcpNamingService - names the headers and the base URL's variable.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly mcpNamingService: McpNamingService,
  ) {}

  /**
   * Lists the client's options as the server reads them.
   *
   * @param model - the SDK model.
   * @returns every option, in client-option order.
   */
  listClientOptions(model: ISdkModel): readonly IMcpClientOption[] {
    const { client } = model;
    const credentialVariables = new Set(
      client.options
        .filter((option) => isCredentialOption(option))
        .map(({ environmentVariable }) => environmentVariable),
    );
    return client.options.map((option) => {
      const { environmentVariable, transport, isRequired } = option;
      const isSharedWithCredential =
        environmentVariable !== null && credentialVariables.has(environmentVariable);
      return {
        name: this.toOptionName(option, model),
        variable: environmentVariable,
        callerHeader:
          option.credentialRole === null || option.serverVariable !== null
            ? null
            : this.mcpNamingService.toCredentialHeader(client, option),
        sentHeader: transport?.location === OptionTransportLocation.header ? transport.name : null,
        isCredential: isCredentialOption(option) || isSharedWithCredential,
        isRequired,
        callerVariable: this.judgeVariable(client, option),
      };
    });
  }

  /**
   * Finds the options that an `Authorization` header fills.
   *
   * @param model - the SDK model.
   * @returns the options of the first scheme of each kind whose options the client has.
   */
  findAuthorizationOptions(model: ISdkModel): IMcpAuthorizationOptions {
    const { securitySchemes } = model.client;
    const [bearer = null] = securitySchemes
      .filter(
        ({ kind, tokenUrl }) =>
          kind === SecuritySchemeKind.bearer ||
          (kind === SecuritySchemeKind.oauth2 && tokenUrl === null),
      )
      .flatMap((scheme) => this.findOption(model, scheme, CredentialRole.value) ?? []);
    const [basic = null] = securitySchemes
      .filter(({ kind }) => kind === SecuritySchemeKind.basic)
      .flatMap((scheme): IMcpBasicOptions[] => {
        const username = this.findOption(model, scheme, CredentialRole.username);
        const password = this.findOption(model, scheme, CredentialRole.password);
        return username === null || password === null ? [] : [{ username, password }];
      });
    return { bearer, basic };
  }

  /**
   * Finds a server whose callers are sent to sign in for a token that the API does not take.
   *
   * @param model - the SDK model.
   * @returns one Error, `MCP/OAuthWithoutBearer`, located at `oauth_resource_metadata`; none otherwise.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[] {
    const metadata = model.typescriptTarget?.mcpServer?.oauthResourceMetadata ?? null;
    return metadata === null || this.findAuthorizationOptions(model).bearer !== null
      ? []
      : [
          {
            code: 'MCP/OAuthWithoutBearer',
            severity: DiagnosticSeverity.error,
            specPointer: null,
            configKeyPath: 'targets.typescript.options.mcp_server.oauth_resource_metadata',
            description: mcpNoBearerMessage,
            detail: 'Owner: F31, phase 3 (M9 task 752).',
          },
        ];
  }

  /** Says what a caller's value for an option's variable does. */
  private judgeVariable(
    client: IClientModel,
    option: IClientOptionModel,
  ): IMcpClientOption['callerVariable'] {
    const serverVariables = [
      this.mcpNamingService.toBaseUrlVariable(client),
      `${client.environmentVariablePrefix}_LOG`,
    ];
    const { environmentVariable, securitySchemeName, serverVariable, transport } = option;
    if (
      serverVariable !== null ||
      environmentVariable === null ||
      serverVariables.includes(environmentVariable)
    ) {
      return 'dropped';
    }
    return securitySchemeName === null &&
      transport !== null &&
      fixedLocations.has(transport.location)
      ? 'refused'
      : 'taken';
  }

  /** Finds the option that supplies one part of a scheme's credentials, as the SDK spells it. */
  private findOption(
    model: ISdkModel,
    scheme: ISecuritySchemeModel,
    role: CredentialRole,
  ): string | null {
    const option = model.client.options.find(
      ({ securitySchemeName, credentialRole }) =>
        securitySchemeName === scheme.name && credentialRole === role,
    );
    return option === undefined ? null : this.toOptionName(option, model);
  }

  private toOptionName(option: IClientOptionModel, { casing }: ISdkModel): string {
    return this.typeScriptNamingService.toOptionName(option, casing);
  }
}
