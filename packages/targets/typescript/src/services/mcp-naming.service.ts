import type { IClientModel, IClientOptionModel, ISdkModel } from '@stainlex/sdk-model';
import { requirePackageName } from '@stainlex/writer-kit';

import type { ICredentialOption } from '../interfaces/i-credential-option.js';
import type { IMcpServerSetting } from '../interfaces/i-mcp-server-setting.js';
import type { IMcpSettingsHeaders } from '../interfaces/i-mcp-settings-headers.js';
import { mcpServerNameSuffix } from '../constants/mcp-name-suffix.constant.js';
import { mcpSettingsHeaders } from '../constants/mcp-settings-headers.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';

/** What separates the words of an npm package name: its scope's `@` and `/`, and any punctuation. */
const packageNameSeparatorPattern = /[^a-z0-9]+/i;

/** A name of a GitHub repository's server that the MCP Registry takes, by its schema. */
const registryNamePattern = /^(?=.{3,200}$)io\.github\.[a-z0-9-]+\/[a-z0-9._-]+$/iu;

/**
 * Names the generated MCP server wherever a client sees it (F31, M9 task 742).
 *
 * @remarks
 * The names are Stainless's, so an end user's client config keeps working (D191): `@stainless-api/sdk` gives
 * the server `stainless_api_sdk_api` (M9 design appendix E-7).
 */
export class McpNamingService {
  /** The headers in which a caller gives settings over HTTP (M9 task 751). */
  readonly settingsHeaders: IMcpSettingsHeaders = mcpSettingsHeaders;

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
   * Names the MCP bundle that the server's build packs (`scripts/pack-bundle`), after its manifest's name.
   *
   * @param model - the SDK model.
   * @returns the file's name: `stainless_api_sdk_api.mcpb`.
   */
  toBundleFileName(model: ISdkModel): string {
    return `${this.toServerName(requirePackageName(model, typescriptTarget))}.mcpb`;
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
   * Names the server in the official MCP Registry (M9 task 774).
   *
   * @param model - the SDK model.
   * @returns `io.github.<owner>/<repository>` of the production repository, or `null` without one, or when the Registry
   *   takes no such name.
   */
  toRegistryName({ typescriptTarget }: ISdkModel): string | null {
    const name = `io.github.${typescriptTarget?.repositorySlug ?? ''}`;
    return registryNamePattern.test(name) ? name : null;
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
    return [
      ...new Set(
        this.listCredentialOptions(client).map(({ environmentVariable }) => environmentVariable),
      ),
    ];
  }

  /**
   * Lists the client options that supply part of a credential, which the bundle asks for and the README's header
   * table names.
   *
   * @param client - the client model.
   * @returns each such option with the variable it is read from, in client-option order.
   */
  listCredentialOptions(client: IClientModel): readonly ICredentialOption[] {
    return client.options.flatMap((option) =>
      option.credentialRole === null || option.environmentVariable === null
        ? []
        : [{ ...option, environmentVariable: option.environmentVariable }],
    );
  }

  /**
   * Lists what a user is asked for when installing the server: every credential, and whatever else the API
   * client cannot be created without.
   *
   * @param client - the client model.
   * @returns the settings in client-option order, then the base URL when the API states none; each variable once.
   */
  listSettings(client: IClientModel): readonly IMcpServerSetting[] {
    const settings = client.options.flatMap((option): IMcpServerSetting[] => {
      const { name, description, environmentVariable } = option;
      const isCredential = option.credentialRole !== null;
      const isRequired = option.isRequired && option.defaultValue === null;
      return environmentVariable === null || !(isCredential || isRequired)
        ? []
        : [{ name, description, environmentVariable, isCredential, isRequired }];
    });
    const baseUrl: IMcpServerSetting = {
      name: 'base_url',
      description: 'The URL of the API, which has no default.',
      environmentVariable: this.toBaseUrlVariable(client),
      isCredential: false,
      isRequired: true,
    };
    const all = client.environments.length === 0 ? [...settings, baseUrl] : settings;
    return all
      .filter(
        ({ environmentVariable }, index) =>
          all.findIndex((other) => other.environmentVariable === environmentVariable) === index,
      )
      .map((setting) => {
        const sharers = all.filter(
          ({ environmentVariable }) => environmentVariable === setting.environmentVariable,
        );
        return {
          ...setting,
          isCredential: sharers.some(({ isCredential }) => isCredential),
          isRequired: sharers.some(({ isRequired }) => isRequired),
        };
      });
  }

  /**
   * Names the variable the SDK's client reads its base URL from (`ClientClassService`).
   *
   * @param client - the client model, for its environment-variable prefix.
   * @returns the variable, such as `ACME_BASE_URL`.
   */
  toBaseUrlVariable({ environmentVariablePrefix }: IClientModel): string {
    return `${environmentVariablePrefix}_BASE_URL`;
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
