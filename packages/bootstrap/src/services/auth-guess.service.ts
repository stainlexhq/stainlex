import {
  type EditionService,
  type IClientOptionAuthConfig,
  type IClientOptionConfig,
  type IResolvedEditions,
  topLevelEditionScope,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IOpenApiDocument, IOpenApiSecurityScheme, IOpenApiServer } from '@stainlex/openapi';
import { toPropertySnakeName } from '@stainlex/sdk-model';

import { TopLevelEditionMissingException } from '../exceptions/top-level-edition-missing.exception.js';
import type { IAuthGuess } from '../interfaces/i-auth-guess.js';
import type { IAuthGuessInput } from '../interfaces/i-auth-guess-input.js';
import type { IOptionNameContext } from '../interfaces/i-option-name-context.js';
import type { SpecWalkService } from './spec-walk.service.js';

/** One of the roles `client_settings.opts.<name>.auth.role` accepts. */
type CredentialRole = NonNullable<IClientOptionAuthConfig['role']>;

/** The `<ORG>` and option-name word separator in an environment variable name. */
const envSeparator = '_';

/** What an environment name is when a server has no usable `description` (F9). */
const undescribedEnvironmentPrefix = 'environment_';

/** A `{var}` of a server URL template, its name captured (the pattern F10's URL check uses). */
const serverVariablePattern = /\{([^{}]+)\}/g;

/**
 * Guesses the client options, environments and editions of a first config (F9 "Auth and client
 * options", "Environments", "Editions").
 *
 * @remarks
 * Deterministic and offline (P3). Several details are stainlex's own choices, not Stainless
 * behaviour, and each is labelled "stainlex-own" where it is made.
 */
export class AuthGuessService {
  /**
   * @param editionService - names the newest verified edition of each scope, so no edition list is
   *   copied.
   * @param specWalkService - orders names by code point.
   */
  constructor(
    private readonly editionService: EditionService,
    private readonly specWalkService: SpecWalkService,
  ) {}

  /**
   * Proposes the auth options, the environments and the editions for a spec.
   *
   * @param document - the loaded spec.
   * @param input - the `--org` value and the enabled targets.
   * @returns the guess. Two runs over the same spec and input give the same result.
   */
  public guess(document: IOpenApiDocument, input: IAuthGuessInput): IAuthGuess {
    const servers = document.servers ?? [];
    const orgPrefix = this.toUpperSnake(input.org ?? document.info.title);
    const schemeNames = Object.keys(document.components?.securitySchemes ?? {});
    const nameContext: IOptionNameContext = { input, schemeNames };
    const clientOptions = this.guessCredentialOptions(document, orgPrefix, nameContext);
    this.addServerVariableOptions(clientOptions, servers, orgPrefix, nameContext);
    const environments = this.guessEnvironments(servers);
    return {
      clientOptions,
      environments,
      relativeEnvironments: this.noteRelativeServers(servers, environments, input),
      editions: this.guessEditions(input.targets),
      targets: input.targets,
    };
  }

  /**
   * One option per credential of each security scheme, with `auth.security_scheme` and `read_env`.
   *
   * @remarks
   * F9 fixes the roles: Basic gets `username` and `password`, OAuth2 client credentials gets
   * `client_id` and `client_secret`, and `read_env` is `<ORG>_<NAME>`. Stainlex-own: every other
   * scheme (bearer, API key, the other OAuth2 flows, OpenID Connect, a `$ref` entry) gets one
   * `value` option, because F11 has the user pass a token for the flows that generate nothing; the
   * option is named after its scheme, with `_<role>` appended for a credential pair; schemes go in
   * code-point order of their names; an option name a shipped target's client already uses (a member
   * of the client, a name its constructor takes, a scheme's helper) gets `_value`, and one an earlier
   * option took gets `_2`, `_3`.
   * `<ORG>` may start with a digit when the title does (`3D API` gives `3D_API_KEY`), and an empty
   * `--org` leaves the prefix off.
   */
  private guessCredentialOptions(
    document: IOpenApiDocument,
    orgPrefix: string,
    nameContext: IOptionNameContext,
  ): Map<string, IClientOptionConfig> {
    const schemes = Object.entries(document.components?.securitySchemes ?? {}).sort(
      ([left], [right]) => this.specWalkService.compareByCodePoint(left, right),
    );
    const options = new Map<string, IClientOptionConfig>();
    for (const [schemeName, scheme] of schemes) {
      for (const role of this.listRoles(scheme)) {
        const baseName = this.toCredentialBaseName(schemeName, role);
        const optionName = this.claimOptionName(options, baseName, nameContext);
        options.set(optionName, {
          type: 'string',
          read_env: this.toReadEnv(orgPrefix, optionName),
          auth: { security_scheme: schemeName, role },
        });
      }
    }
    return options;
  }

  /** The credential roles a scheme needs, in the order F11 lists them. */
  private listRoles(scheme: IOpenApiSecurityScheme): CredentialRole[] {
    if (scheme.type === 'http' && scheme.scheme?.toLowerCase() === 'basic') {
      return ['username', 'password'];
    }
    if (scheme.type === 'oauth2' && scheme.flows?.clientCredentials !== undefined) {
      return ['client_id', 'client_secret'];
    }
    return ['value'];
  }

  /** The option name a scheme's role starts from, before any `_2` is added. */
  private toCredentialBaseName(schemeName: string, role: CredentialRole): string {
    const schemeWords = toPropertySnakeName(schemeName);
    return role === 'value' ? schemeWords : `${schemeWords}_${role}`;
  }

  /**
   * Picks the option name: `baseName`, or `<baseName>_value` when a target's client already uses
   * `baseName`, then `_2`, `_3` until no earlier option has it and every target accepts it.
   */
  private claimOptionName(
    options: ReadonlyMap<string, IClientOptionConfig>,
    baseName: string,
    { input, schemeNames }: IOptionNameContext,
  ): string {
    const isFree = (name: string): boolean =>
      !options.has(name) && input.isClientOptionNameFree(name, schemeNames);
    const stem = input.isClientOptionNameFree(baseName, schemeNames)
      ? baseName
      : `${baseName}_value`;
    let candidate = stem;
    for (let number = 2; !isFree(candidate); number += 1) {
      candidate = `${stem}_${number}`;
    }
    return candidate;
  }

  /**
   * Adds one `server_variable` option for each `{var}` of the servers' URLs, so a templated URL has
   * every placeholder filled and the fresh config has no `Environment/InvalidURL` (F10).
   *
   * @remarks
   * Stainlex-own: variables are met in server order and the first server's definition of a variable
   * wins; the option is named after the variable; its `default` and `description` come from the
   * server's `variables` entry, so a variable without an entry gives a required option; the entry's
   * `enum` is not written, because F10 has no key for it.
   */
  private addServerVariableOptions(
    options: Map<string, IClientOptionConfig>,
    servers: readonly IOpenApiServer[],
    orgPrefix: string,
    nameContext: IOptionNameContext,
  ): void {
    const seenVariables = new Set<string>();
    for (const server of servers) {
      for (const [, variableName] of server.url.matchAll(serverVariablePattern)) {
        if (variableName === undefined || seenVariables.has(variableName)) {
          continue;
        }
        seenVariables.add(variableName);
        const definition = server.variables?.[variableName];
        const optionName = this.claimOptionName(
          options,
          toPropertySnakeName(variableName),
          nameContext,
        );
        options.set(optionName, {
          type: 'string',
          read_env: this.toReadEnv(orgPrefix, optionName),
          server_variable: variableName,
          ...(definition === undefined
            ? {}
            : { default: definition.default, description: definition.description }),
        });
      }
    }
  }

  /**
   * One environment per server, the first being the default because F10 takes the first entry.
   *
   * @remarks
   * Stainlex-own: the name is the `description` written as snake_case words, `environment_<n>` (the
   * server's 1-based position) when it has none, and a name an earlier server took gets `_<n>`
   * appended. A URL is kept as written, `{variable}` templates included, which
   * `addServerVariableOptions` fills.
   */
  private guessEnvironments(servers: readonly IOpenApiServer[]): Map<string, string> {
    const environments = new Map<string, string>();
    servers.forEach((server, index) => {
      const position = index + 1;
      const described = toPropertySnakeName(server.description ?? '');
      const name = described === '' ? `${undescribedEnvironmentPrefix}${position}` : described;
      environments.set(environments.has(name) ? `${name}_${position}` : name, server.url);
    });
    return environments;
  }

  /**
   * Raises one `Init/RelativeServerUrl` Note per server whose URL is relative, such as `/api/v3`.
   *
   * @remarks
   * Stainlex-own (M18 task 1363): a spec read from a file has no base to resolve a relative server
   * against, so the URL is kept as written and the user is asked to make it absolute; lint then
   * reports `Environment/InvalidURL` until they do. A URL starting `//` is protocol-relative, which
   * F10's check already Notes, and a `{var}` is replaced by `x` before the URL is parsed, as F10 does.
   *
   * @returns the names of the environments holding those URLs.
   */
  private noteRelativeServers(
    servers: readonly IOpenApiServer[],
    environments: ReadonlyMap<string, string>,
    input: IAuthGuessInput,
  ): ReadonlySet<string> {
    const relativeEnvironments = new Set<string>();
    [...environments.keys()].forEach((name, index) => {
      const url = servers[index]?.url ?? '';
      if (url.startsWith('//') || URL.canParse(url.replace(serverVariablePattern, 'x'))) {
        return;
      }
      relativeEnvironments.add(name);
      input.collector.add({
        code: 'Init/RelativeServerUrl',
        severity: DiagnosticSeverity.note,
        message: `servers[${String(index)}].url is ${url}, which is relative, so environments.${name} keeps it as written.`,
        location: {
          spec: input.positions.positionOf(`/servers/${String(index)}/url`),
          config: null,
          surface: null,
        },
        target: null,
        fix: `Make environments.${name} an absolute URL, such as https://api.example.com.`,
      });
    });
    return relativeEnvironments;
  }

  /**
   * The newest verified top-level edition and the newest verified edition of each enabled target
   * (F9).
   *
   * @remarks
   * A target the edition registry has no verified row for is left out, as `EditionService.resolve`
   * leaves out a target it has no row for.
   */
  private guessEditions(targets: readonly string[]): IResolvedEditions {
    const topLevel = this.editionService.newestVerifiedEdition(topLevelEditionScope);
    if (topLevel === null) {
      throw new TopLevelEditionMissingException();
    }
    return {
      topLevel,
      byTarget: targets.flatMap((target) => {
        const edition = this.editionService.newestVerifiedEdition(target);
        return edition === null ? [] : [{ target, edition }];
      }),
    };
  }

  /** `<ORG>_<NAME>`, with `<ORG>` left off when it is empty. */
  private toReadEnv(orgPrefix: string, optionName: string): string {
    return [orgPrefix, optionName.toUpperCase()].filter((word) => word !== '').join(envSeparator);
  }

  /** Upper-cases a name as snake words: non-alphanumeric runs become one `_`. */
  private toUpperSnake(name: string): string {
    return toPropertySnakeName(name).toUpperCase();
  }
}
