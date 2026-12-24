import {
  type IBrowserConfig,
  type ICustomLicenseConfig,
  type IDefaultRetriesConfig,
  type ITypeScriptOptions,
  nodeTargetSynonyms,
  typescriptTarget,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IOpenApiSecurityScheme } from '@stainlex/openapi';

import { defaultLicenseName } from '../constants/default-license-name.constant.js';
import { parameterLocationByIn } from '../constants/openapi.constant.js';
import {
  millisecondsPerSecond,
  retryDefaults,
  timeoutDefaultMs,
} from '../constants/retry-defaults.constant.js';
import { BrowserState } from '../enums/browser-state.enum.js';
import { PackageManager } from '../enums/package-manager.enum.js';
import { SecuritySchemeKind } from '../enums/security-scheme-kind.enum.js';
import type { IBrowserModel } from '../interfaces/i-browser-model.js';
import type { IClientEditionSwitches } from '../interfaces/i-client-edition-switches.js';
import type { IClientModel } from '../interfaces/i-client-model.js';
import type { IClientModelParts } from '../interfaces/i-client-model-parts.js';
import type { IClientOptionModel } from '../interfaces/i-client-option-model.js';
import type { ILicenseModel } from '../interfaces/i-license-model.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IRetryPolicyModel } from '../interfaces/i-retry-policy-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { ISecuritySchemeModel } from '../interfaces/i-security-scheme-model.js';

/** The kind of each `type: http` scheme the SDK model describes, by its lowercase `scheme`. */
const securitySchemeKindByHttpScheme: ReadonlyMap<string, SecuritySchemeKind> = new Map([
  ['bearer', SecuritySchemeKind.bearer],
  ['basic', SecuritySchemeKind.basic],
  ['digest', SecuritySchemeKind.digest],
]);

/** Runs of characters that cannot appear in an environment variable name. */
const environmentVariableSeparatorPattern = /[^A-Za-z0-9]+/g;

/** The key tokens of the client's own default headers (F10 contract 7). */
const defaultHeadersKeyTokens = ['client_settings', 'default_headers'];

/**
 * The key tokens of the headers sent from a browser-like runtime under a target's block, after the
 * target name (F21, M2c task 117).
 */
const browserHeadersKeyTokens = ['options', 'browser', 'headers'];

/** The top-level key the targets sit under. */
const targetsKey = 'targets';

/** The browser state each `browser.state` value stands for. */
const browserStateByConfig: Readonly<Record<NonNullable<IBrowserConfig['state']>, BrowserState>> = {
  allow: BrowserState.allow,
  disallow: BrowserState.disallow,
  dangerous_allow: BrowserState.dangerousAllow,
};

/** The package manager each `package_manager` value stands for. */
const packageManagerByConfig: Readonly<
  Record<NonNullable<ITypeScriptOptions['package_manager']>, PackageManager>
> = {
  pnpm: PackageManager.pnpm,
  yarn: PackageManager.yarn,
  npm: PackageManager.npm,
};

/** The key tokens of the client's timeout of one attempt (F12 contract 1). */
const defaultTimeoutKeyTokens = ['client_settings', 'default_timeout'];

/**
 * Builds the client model: the client class, its options and the security schemes they supply,
 * environments, retries and timeout (F10, F11, F12).
 *
 * @remarks
 * It reads only the keys it honours: `organization.name`, `client_settings.default_client_name`,
 * `client_settings.default_env_prefix`, `client_settings.default_timeout` and
 * `client_settings.default_retries` (M2a task 28), `client_settings.idempotency.header` (M2a task 29),
 * `client_settings.omit_stainless_headers` (M2a task 32, `false` when unset),
 * `targets.typescript.options.browser` (M2c task 117, `disallow` when unset),
 * with the options and
 * `client_settings.default_headers` built by `ClientOptionModelService`, the timeout parsed by
 * `DurationService` and the environments by `EnvironmentModelService`. Everything else is a default:
 * - the class name is `default_client_name` in PascalCase, `organization.name` when it is unset;
 * - the prefix is `default_env_prefix` in upper snake case, `organization.name` when it is unset. An
 *   option's `read_env` is never prefixed. The prefix is cased by turning each run of other
 *   characters into `_` and upper-casing, so `acmeCloud` gives `ACMECLOUD`; whether Stainless
 *   re-cases an explicit prefix or uses it as written is UNCONFIRMED (F10);
 * - the retry policy and timeout are F12's defaults, each replaced by the config value that is set
 *   (a `Config/InvalidDuration` timeout keeps the default). The delays are written in seconds and
 *   held in milliseconds, rounded to the nearest one.
 *
 * Reading any other key here would contradict the `Config/NotYetHonoured` the report raises for it.
 *
 * Each scheme an option names is described from the spec's `components.securitySchemes`, because a
 * target writer never reads the spec, with its `x-stainless-auth` (the config's winning, F8). A scheme the spec does not define is a `Security/SchemeNotFound`
 * error at the option's `auth.security_scheme` (F11, ruling G44); it, one written as a `$ref`, and
 * one of a kind not modelled get no entry.
 */
export class ClientModelService {
  /**
   * @param parts - the naming, key-path, pointer and security services the client model is built with.
   */
  constructor(private readonly parts: IClientModelParts) {}

  /**
   * Builds the client model of one config.
   *
   * @param context - the validated config, its key order and positions, the spec whose security
   *   schemes the options name, and the collector.
   * @param methods - the methods of `resources.$client`, built with the resource tree (F6).
   * @param writtenMethods - every method of the SDK, in source order: the client's, then each
   *   resource's with its sub-resources', whose security alternatives the options are read against.
   * @param editionSwitches - the edition switches the client model reads: per-endpoint security and
   *   the default package manager.
   * @returns the client model. The retry policy is built fresh, so no two models share it.
   */
  buildClient(
    context: ISdkModelBuildContext,
    methods: readonly IMethodModel[],
    writtenMethods: readonly IMethodModel[],
    editionSwitches: IClientEditionSwitches,
  ): IClientModel {
    const { config } = context;
    const clientSettings = config.client_settings;
    const options = this.parts.clientOptionModelService.buildOptions(context);
    const specSchemes = this.parts.securitySchemeSourceService.resolveSchemes(context);
    const securitySchemes = this.buildSecuritySchemes(options, specSchemes, context);
    this.reportMissingSecuritySchemes(options, specSchemes, context);
    this.parts.securitySchemeSourceService.reportMissingRootSecurity(context);
    this.parts.clientOptionModelService.reportUnsentTransports(options, writtenMethods, context);
    this.parts.securityRoleCheckService.reportInvalidRoles(options, securitySchemes, context);
    this.parts.securitySchemeAuthService.reportDigestSchemes(securitySchemes, context);
    this.parts.securitySchemeAuthService.reportUnappliedConfigAuth(
      options.flatMap(({ securitySchemeName }) => securitySchemeName ?? []),
      context,
    );
    const rootAlternatives =
      this.parts.securitySchemeSourceService.resolveRootSecurity(context) ?? [];
    const alternativeLists = [
      rootAlternatives,
      ...writtenMethods.map((method) => method.securityAlternatives),
    ];
    this.parts.securityRequirementService.reportUnnecessarilyRequired(
      options,
      alternativeLists.flat(),
      context,
    );
    return {
      ...this.resolveClientNames(context),
      ...this.parts.securityRequirementService.resolveTestClientSecurity(
        options,
        rootAlternatives,
        alternativeLists,
      ),
      securitySchemes,
      isPerEndpointSecurity: editionSwitches.isPerEndpointSecurity,
      requiresWebSocketDependencies: config.settings?.require_websocket_dependencies === true,
      license: this.resolveLicense(config.settings?.license),
      fileHeader: config.settings?.file_header ?? null,
      defaultHeaders: this.parts.clientOptionModelService.buildDefaultHeaders(
        defaultHeadersKeyTokens,
        clientSettings?.default_headers,
        context,
      ),
      environments: this.parts.environmentModelService.buildEnvironments(context, options),
      ...this.resolveRetryPolicyAndTimeout(context),
      idempotencyHeader: this.resolveIdempotencyHeader(context),
      isStainlessHeadersOmitted: clientSettings?.omit_stainless_headers === true,
      browser: this.buildBrowser(context),
      packageManager: this.resolvePackageManager(context, editionSwitches.isPnpmDefault),
      isTreeShakable: this.isTreeShakingEnabled(context),
      methods,
    };
  }

  /**
   * Resolves the client's class name and environment variable prefix.
   *
   * @param context - the validated config and its casing.
   * @returns the class name, from `client_settings.default_client_name`, else `organization.name`; and
   *   the environment variable prefix, from `client_settings.default_env_prefix`, else
   *   `organization.name`, upper-cased with each separator run as `_`.
   */
  private resolveClientNames(
    context: ISdkModelBuildContext,
  ): Pick<IClientModel, 'className' | 'environmentVariablePrefix'> {
    const organizationName = context.config.organization.name;
    const clientSettings = context.config.client_settings;
    return {
      className: this.parts.modelNamingService.resolveTypeName(
        clientSettings?.default_client_name ?? organizationName,
        context.casing,
      ),
      environmentVariablePrefix: (clientSettings?.default_env_prefix ?? organizationName)
        .replace(environmentVariableSeparatorPattern, '_')
        .toUpperCase(),
    };
  }

  /**
   * Resolves the client's retry policy and timeout of one attempt (F12 contract 1).
   *
   * @param context - the validated config, its positions and the collector.
   * @returns the retry policy, from `client_settings.default_retries`, and the timeout, from
   *   `client_settings.default_timeout`: F12's default when the key is unset or its value is a
   *   `Config/InvalidDuration`, which `DurationService` reports.
   */
  private resolveRetryPolicyAndTimeout(
    context: ISdkModelBuildContext,
  ): Pick<IClientModel, 'retryPolicy' | 'timeoutMs'> {
    const clientSettings = context.config.client_settings;
    return {
      retryPolicy: this.buildRetryPolicy(clientSettings?.default_retries),
      timeoutMs:
        this.parts.durationService.resolveDurationMs(
          defaultTimeoutKeyTokens,
          clientSettings?.default_timeout,
          context,
        ) ?? timeoutDefaultMs,
    };
  }

  /**
   * Resolves the SDK's licence from `settings.license` (F34).
   *
   * @param license - the config's licence: a built-in name, a custom licence, or `undefined`.
   * @returns the built-in licence by name with no text, the custom licence as written, or
   *   Apache-2.0 when the config sets none.
   */
  private resolveLicense(license: string | ICustomLicenseConfig | undefined): ILicenseModel {
    if (license === undefined) {
      return { name: defaultLicenseName, contents: null, extension: '' };
    }
    return typeof license === 'string'
      ? { name: license, contents: null, extension: '' }
      : { name: license.name, contents: license.contents, extension: license.extension };
  }

  /**
   * Resolves the header a non-GET request sends its idempotency key in (F12 contract 7).
   *
   * @param context - the validated config.
   * @returns `client_settings.idempotency.header`, or `null` when the config sets none.
   */
  private resolveIdempotencyHeader(context: ISdkModelBuildContext): string | null {
    return context.config.client_settings?.idempotency?.header ?? null;
  }

  /**
   * Builds the browser guard from `targets.typescript.options.browser` (F21 acceptance 6, M2c task
   * 117).
   *
   * @param context - the validated config, its key order and the collector.
   * @returns the state, `disallow` when unset (M2-Q26); the message, `null` when unset; and the
   *   headers, built as the default headers are, so a value that is not a string is reported.
   *
   * @remarks
   * The values are read from `targets.typescript`, which a config that writes `targets.node` reaches
   * through the rename config validation makes (task 103). The header order, and the key a finding
   * names, come from the file as written, so they are read under whichever spelling it used.
   */
  private buildBrowser(context: ISdkModelBuildContext): IBrowserModel {
    const browser: IBrowserConfig = context.config.targets?.typescript?.options?.browser ?? {};
    return {
      state: browserStateByConfig[browser.state ?? 'disallow'],
      message: browser.message ?? null,
      headers: this.parts.clientOptionModelService.buildDefaultHeaders(
        [targetsKey, this.resolveSourceTypescriptTarget(context), ...browserHeadersKeyTokens],
        browser.headers,
        context,
      ),
    };
  }

  /**
   * Resolves the package manager of the SDK's repository scripts and CI workflow.
   *
   * @param context - the validated config.
   * @param isPnpmDefault - whether the edition makes pnpm the default (F3).
   * @returns `targets.typescript.options.package_manager` when set, else `pnpm` or `yarn` by edition.
   */
  private resolvePackageManager(
    context: ISdkModelBuildContext,
    isPnpmDefault: boolean,
  ): PackageManager {
    const configured = context.config.targets?.typescript?.options?.package_manager;
    if (configured !== undefined) {
      return packageManagerByConfig[configured];
    }
    return isPnpmDefault ? PackageManager.pnpm : PackageManager.yarn;
  }

  /**
   * Reads `targets.typescript.options.enable_treeshaking`, which a config that writes `targets.node`
   * reaches through the rename config validation makes (task 103).
   *
   * @param context - the validated config.
   * @returns `true` only when the option is `true` (F21, M5c task 507).
   */
  private isTreeShakingEnabled(context: ISdkModelBuildContext): boolean {
    return context.config.targets?.typescript?.options?.enable_treeshaking === true;
  }

  /**
   * Names the TypeScript target as the file spells it: `node` when it writes the deprecated name
   * (task 103's synonym), else `typescript`. Config validation refuses both together, so at most one
   * is in the file.
   *
   * @param context - the config's key order.
   * @returns the target key the file uses, `typescript` when it uses neither.
   */
  private resolveSourceTypescriptTarget(context: ISdkModelBuildContext): string {
    return (
      context.keyOrder
        .listChildNames([targetsKey])
        .find((name) => (nodeTargetSynonyms[name] ?? name) === typescriptTarget) ?? typescriptTarget
    );
  }

  /**
   * Builds the retry policy from `client_settings.default_retries` (F12 contract 1).
   *
   * @param retries - the config's retry policy, or `undefined` when it sets none.
   * @returns a fresh policy: each key the config sets, the delays converted from seconds to
   *   milliseconds, and F12's default for each key it leaves out.
   */
  private buildRetryPolicy(retries: IDefaultRetriesConfig | undefined): IRetryPolicyModel {
    return {
      maxRetries: retries?.max_retries ?? retryDefaults.maxRetries,
      initialDelayMs: this.toMilliseconds(
        retries?.initial_delay_seconds,
        retryDefaults.initialDelayMs,
      ),
      maxDelayMs: this.toMilliseconds(retries?.max_delay_seconds, retryDefaults.maxDelayMs),
    };
  }

  /**
   * Converts a delay the config writes in seconds to milliseconds, rounded to the nearest one, so
   * `0.1` is `100` rather than a float that is not quite it.
   *
   * @param seconds - the delay, or `undefined` when the config leaves it out.
   * @param defaultMs - the default, in milliseconds.
   * @returns the milliseconds.
   */
  private toMilliseconds(seconds: number | undefined, defaultMs: number): number {
    return seconds === undefined ? defaultMs : Math.round(seconds * millisecondsPerSecond);
  }

  /**
   * Raises `Security/SchemeNotFound` for each option whose `auth.security_scheme` names a scheme no
   * valid scheme of the spec or the config carries, at that key, saying whether it is undefined or
   * was skipped as not valid (F11; ruling G44).
   *
   * @param options - the client options, in source order.
   * @param schemes - the valid schemes the spec and the config define.
   * @param context - the spec, the config positions and the collector.
   * @remarks
   * Without it, a misspelt scheme leaves the option sending no credential at all, silently (P1).
   */
  private reportMissingSecuritySchemes(
    options: readonly IClientOptionModel[],
    schemes: ReadonlyMap<string, IOpenApiSecurityScheme>,
    context: ISdkModelBuildContext,
  ): void {
    for (const option of options) {
      const name = option.securitySchemeName;
      if (name === null || schemes.has(name)) {
        continue;
      }
      const keyPath = this.parts.keyPathService.format([
        'client_settings',
        'opts',
        option.name,
        'auth',
        'security_scheme',
      ]);
      const { reason, fix } = this.parts.securitySchemeSourceService.describeMissingScheme(
        name,
        context,
      );
      context.collector.add({
        code: 'Security/SchemeNotFound',
        severity: DiagnosticSeverity.error,
        message: `${keyPath} names the security scheme ${name}, ${reason}.`,
        location: {
          spec: null,
          config: context.configDocument.positions.positionOf(keyPath),
          surface: null,
        },
        target: null,
        fix,
      });
    }
  }

  /**
   * Describes each scheme the options name, once, in the order the options first name it, with the
   * scopes the first root alternative that names it asks for (choosing the first is UNCONFIRMED).
   */
  private buildSecuritySchemes(
    options: readonly IClientOptionModel[],
    schemes: ReadonlyMap<string, IOpenApiSecurityScheme>,
    context: ISdkModelBuildContext,
  ): ISecuritySchemeModel[] {
    const rootRequirements = (
      this.parts.securitySchemeSourceService.resolveRootSecurity(context) ?? []
    ).flat();
    const names = [...new Set(options.flatMap((option) => option.securitySchemeName ?? []))];
    return names.flatMap((name) => {
      const scheme = schemes.get(name);
      const kind = scheme === undefined ? [] : this.toSchemeKind(name, scheme);
      return kind.map((schemeKind) => ({
        ...schemeKind,
        specPointer: this.parts.specPointerService.format(['components', 'securitySchemes', name]),
        rootScopes: rootRequirements.find(({ schemeName }) => schemeName === name)?.scopes ?? [],
        ...this.parts.securitySchemeAuthService.resolveAuth(
          name,
          scheme?.['x-stainless-auth'],
          context,
        ),
      }));
    });
  }

  /**
   * Describes how a scheme attaches its credential, or nothing for a kind not modelled.
   */
  private toSchemeKind(
    name: string,
    scheme: IOpenApiSecurityScheme,
  ): Array<
    Omit<ISecuritySchemeModel, 'authKeyword' | 'isBase64Disabled' | 'specPointer' | 'rootScopes'>
  > {
    const apiKeyLocation = parameterLocationByIn.get(scheme.in ?? '');
    if (scheme.type === 'apiKey' && scheme.name !== undefined && apiKeyLocation !== undefined) {
      return [
        {
          name,
          kind: SecuritySchemeKind.apiKey,
          apiKeyName: scheme.name,
          apiKeyLocation,
          tokenUrl: null,
        },
      ];
    }
    const kind = this.resolveSchemeKind(scheme);
    return kind === undefined
      ? []
      : [
          {
            name,
            kind,
            apiKeyName: null,
            apiKeyLocation: null,
            tokenUrl: this.resolveTokenUrl(scheme),
          },
        ];
  }

  /**
   * Reads an OAuth2 scheme's `clientCredentials` token URL as written, or `null` when the scheme
   * has no such flow: the user then brings their own token (F11).
   */
  private resolveTokenUrl(scheme: IOpenApiSecurityScheme): string | null {
    return scheme.type === 'oauth2' ? (scheme.flows?.clientCredentials?.tokenUrl ?? null) : null;
  }

  /**
   * Says how a non-`apiKey` scheme attaches its credential, or `undefined` for a kind not modelled.
   */
  private resolveSchemeKind(scheme: IOpenApiSecurityScheme): SecuritySchemeKind | undefined {
    if (scheme.type === 'oauth2') {
      return SecuritySchemeKind.oauth2;
    }
    if (scheme.type !== 'http') {
      return undefined;
    }
    return securitySchemeKindByHttpScheme.get((scheme.scheme ?? '').toLowerCase());
  }
}
