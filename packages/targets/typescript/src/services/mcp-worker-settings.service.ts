import type { IMcpServerModel, ISdkModel } from '@stainlex/sdk-model';
import { DiagnosticSeverity, type ITargetWarning } from '@stainlex/writer-kit';

import { openCredentialRoles } from '../constants/open-credential-roles.constant.js';
import type { IMcpClientProperty } from '../interfaces/i-mcp-client-property.js';
import type { IMcpWarningFinder } from '../interfaces/i-mcp-warning-finder.js';
import type { IMcpWorkerAuthorizationFlow } from '../interfaces/i-mcp-worker-authorization-flow.js';
import type { McpCallerSettingsService } from './mcp-caller-settings.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** An endpoint that a secret can be sent to. */
const secureUrlPattern = /^https:\/\/[^\s/?#]+/iu;

/**
 * Decides how a user signs in to the generated Cloudflare Worker (F31, D196, M9 task 759).
 *
 * @remarks
 * Without `oauth_authorization_flow` the user types the API's credentials on the Worker's page. With it, the user signs in
 * at the API's authorization server, and the token becomes the client's bearer option. Neither can say where requests go
 * (R74): an option that is part of the base URL is never a field.
 */
export class McpWorkerSettingsService implements IMcpWarningFinder {
  /**
   * @param typeScriptNamingService - cases the option names.
   * @param mcpCallerSettingsService - decides which options are a caller's to give, and which takes a bearer token.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly mcpCallerSettingsService: McpCallerSettingsService,
  ) {}

  /**
   * Lists the fields of the page on which a user signs in.
   *
   * @param model - the SDK model.
   * @returns one field for each option that supplies part of a credential, in client-option order.
   */
  listClientProperties(model: ISdkModel): readonly IMcpClientProperty[] {
    const { client, casing } = model;
    return client.options
      .filter(
        ({ credentialRole, serverVariable }) => credentialRole !== null && serverVariable === null,
      )
      .map((option) => {
        const words = option.name.replaceAll('_', ' ');
        return {
          key: this.typeScriptNamingService.toOptionName(option, casing),
          label: `${words.charAt(0).toUpperCase()}${words.slice(1)}`,
          description: option.description,
          type: openCredentialRoles.has(option.credentialRole) ? 'string' : 'password',
          isRequired: option.isRequired && option.defaultValue === null,
        };
      });
  }

  /**
   * Finds the sign-in at the API's authorization server.
   *
   * @param mcpServer - the server's options.
   * @param model - the SDK model.
   * @returns the flow, or `null` when the config has none, or not all of it (`listWarnings` reports that).
   */
  findAuthorizationFlow(
    { oauthAuthorizationFlow }: IMcpServerModel,
    model: ISdkModel,
  ): IMcpWorkerAuthorizationFlow | null {
    const { authorizationUrl = null, tokenUrl = null, scopes = [] } = oauthAuthorizationFlow ?? {};
    const option = this.findFlowOption(model);
    return this.isSecure(authorizationUrl) && this.isSecure(tokenUrl) && option !== null
      ? { authorizationUrl, tokenUrl, scopes, option }
      : null;
  }

  /**
   * Finds an `oauth_authorization_flow` with which nobody could sign in.
   *
   * @param model - the SDK model.
   * @returns one Error or Warning, `MCP/OAuthFlowUnusable`, located at the key; none otherwise.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[] {
    const mcpServer = model.typescriptTarget?.mcpServer ?? null;
    if (mcpServer === null) {
      return [];
    }
    if (mcpServer.oauthAuthorizationFlow === null) {
      return [];
    }
    if (!mcpServer.isCloudflareWorkerGenerated) {
      return [
        this.createWarning(
          DiagnosticSeverity.warning,
          'Only the Cloudflare Worker of the MCP server signs users in with oauth_authorization_flow, and it is not generated. The server then runs over stdio alone. Add generate_cloudflare_worker: true, or take oauth_authorization_flow out.',
        ),
      ];
    }
    return this.findAuthorizationFlow(mcpServer, model) === null
      ? [this.createWarning(DiagnosticSeverity.error, this.describeUnusableFlow(model))]
      : [];
  }

  /** Finds the option that the token of a flow fills, when the client needs no other credential. */
  private findFlowOption(model: ISdkModel): string | null {
    const { bearer } = this.mcpCallerSettingsService.findAuthorizationOptions(model);
    return bearer !== null && this.listOtherCredentials(model, bearer).length === 0 ? bearer : null;
  }

  /** Says why the flow of a generated Worker cannot work, and what to do. */
  private describeUnusableFlow(model: ISdkModel): string {
    const remedy =
      'or take oauth_authorization_flow out: the Worker then asks for the credentials of the API.';
    const { bearer } = this.mcpCallerSettingsService.findAuthorizationOptions(model);
    if (bearer === null) {
      return `With oauth_authorization_flow a user signs in for a bearer token, but no security scheme of this API takes one from a caller. Add an HTTP bearer scheme, ${remedy}`;
    }
    const others = this.listOtherCredentials(model, bearer);
    return others.length > 0
      ? `With oauth_authorization_flow a user signs in for a bearer token alone, but the client also needs ${others.join(' and ')}, so every call would fail. Make that optional or give it a default, ${remedy}`
      : `oauth_authorization_flow needs both authorization_url and token_url, each an https URL. Add them, ${remedy}`;
  }

  /** Lists the credentials, as the config names them, that a client needs besides the token of the flow. */
  private listOtherCredentials({ client, casing }: ISdkModel, bearer: string): readonly string[] {
    return client.options
      .filter(
        (option) =>
          option.credentialRole !== null &&
          option.serverVariable === null &&
          option.isRequired &&
          option.defaultValue === null &&
          this.typeScriptNamingService.toOptionName(option, casing) !== bearer,
      )
      .map(({ name }) => name);
  }

  private isSecure(url: string | null): url is string {
    return url !== null && secureUrlPattern.test(url);
  }

  private createWarning(severity: DiagnosticSeverity, description: string): ITargetWarning {
    return {
      code: 'MCP/OAuthFlowUnusable',
      severity,
      specPointer: null,
      configKeyPath: 'targets.typescript.options.mcp_server.oauth_authorization_flow',
      description,
      detail: 'Owner: F31, phase 3 (M9 task 759).',
    };
  }
}
