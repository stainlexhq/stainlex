import type { IClientModel, IClientOptionModel } from '@stainlex/sdk-model';

import { mcpBundleExtension, mcpServerNameSuffix } from '../constants/mcp-name-suffix.constant.js';

/** What separates the words of an npm package name: its scope's `@` and `/`, and any punctuation. */
const packageNameSeparatorPattern = /[^a-z0-9]+/i;

/**
 * Names the generated MCP server wherever a client sees it (F31, M9 task 742).
 *
 * @remarks
 * The names are Stainless's, so an end user's client config keeps working (D191): `@stainless-api/sdk` gives
 * the server `stainless_api_sdk_api` (M9 design appendix E-7).
 */
export class McpNamingService {
  /**
   * Names the server, as it introduces itself to a client.
   *
   * @param sdkPackageName - the TypeScript SDK's npm package name.
   * @returns the name's words in snake_case, then `_api`: `stainless_api_sdk_api`.
   */
  toServerName(sdkPackageName: string): string {
    return this.toApiName(sdkPackageName);
  }

  /**
   * Names the server in the README's `claude mcp add` command (E-54).
   *
   * @param mcpPackageName - the MCP server's npm package name.
   * @returns the name's words in snake_case, then `_api`: `runloop_api_client_mcp_api`.
   */
  toClaudeName(mcpPackageName: string): string {
    return this.toApiName(mcpPackageName);
  }

  /**
   * Names the MCP bundle attached to a release (E-37).
   *
   * @param sdkPackageName - the TypeScript SDK's npm package name.
   * @returns the server's name with `.mcpb`.
   */
  toBundleFileName(sdkPackageName: string): string {
    return `${this.toServerName(sdkPackageName)}${mcpBundleExtension}`;
  }

  /**
   * Lists the environment variables the server reads its credentials from.
   *
   * @remarks
   * Not a list of every secret: an option that holds one without a security scheme, such as a webhook signing key,
   * is left out. So the code tool's sandbox gets its environment from a list of what it may see, never by taking
   * these variables away (M9 tasks 748 and 778).
   *
   * @param client - the client model.
   * @returns the variable of each option that supplies part of a credential and has one, in client-option
   *   order, each once.
   */
  listCredentialVariables(client: IClientModel): readonly string[] {
    const variables = client.options.flatMap(({ credentialRole, environmentVariable }) =>
      credentialRole === null || environmentVariable === null ? [] : [environmentVariable],
    );
    return [...new Set(variables)];
  }

  /**
   * Names the HTTP header a client sends one credential option in, for a server reached over HTTP (E-26).
   *
   * @param client - the client model, for its environment-variable prefix.
   * @param option - the credential option.
   * @returns `x-`, the prefix and the option's name, in kebab-case: `x-mux-token-id`.
   * @remarks
   * UNCONFIRMED: that the middle part is the client's prefix. E-26's one example would also fit the organisation's
   * name or the option's own variable, `MUX_TOKEN_ID`.
   */
  toCredentialHeader(client: IClientModel, option: IClientOptionModel): string {
    return ['x', client.environmentVariablePrefix, option.name]
      .join('-')
      .replaceAll('_', '-')
      .toLowerCase();
  }

  /** Joins a package name's words with `_`, in lower case, and adds the suffix. */
  private toApiName(packageName: string): string {
    const words = packageName.split(packageNameSeparatorPattern).filter((word) => word !== '');
    return `${words.join('_').toLowerCase()}${mcpServerNameSuffix}`;
  }
}
