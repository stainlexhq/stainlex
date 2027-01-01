import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IOpenApiServer } from '@stainlex/openapi';

import {
  buildEnvironmentVariableMissingMessage,
  environmentVariableMissingCode,
} from '../constants/environment-variable-missing.constant.js';
import { checkFileInvalidCode } from '../constants/slack-message.constant.js';
import { TemplateTokenKind } from '../enums/template-token-kind.enum.js';
import type { ICheckPreflight } from '../interfaces/i-check-preflight.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IMonitorEnvironmentConfig } from '../interfaces/i-monitor-environment-config.js';
import type { IPreflightScope } from '../interfaces/i-preflight-scope.js';
import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { TemplateParserService } from './template-parser.service.js';
import { TemplateResolverService } from './template-resolver.service.js';

/** A `{variable}` of a server URL. */
const serverVariablePattern = /\{([^}]+)\}/gu;

/** The protocols a check can send to. */
const httpProtocols: readonly string[] = ['http:', 'https:'];

/** Whether a text is an absolute http or https URL. */
function isHttpUrl(text: string): boolean {
  return URL.canParse(text) && httpProtocols.includes(new URL(text).protocol);
}

/** The built-in variable a request's `path` is joined to. */
const baseUrlVariable = 'baseUrl';

/**
 * Decides, before a check runs, whether it can run and with what (F48, design §5 steps 2 and 3): its environment,
 * its base URL, its missing environment variables and its redaction set.
 */
export class CheckPreflightService {
  /**
   * @param diagnostics - builds the located `Monitor/*` diagnostics.
   * @param redaction - builds the check's redaction set.
   * @param templates - finds `{{env.NAME}}` and `{{baseUrl}}` in a text.
   * @param resolver - resolves a step's `url` for the hosts its scripts may reach.
   */
  constructor(
    private readonly diagnostics: CheckFileDiagnosticService,
    private readonly redaction: SecretRedactionService = new SecretRedactionService(),
    private readonly templates: TemplateParserService = new TemplateParserService(),
    private readonly resolver: TemplateResolverService = new TemplateResolverService(),
  ) {}

  /**
   * Checks that a check can run.
   *
   * @remarks
   * Every `{{env.NAME}}` the check uses must be set, except the Slack webhook's, which only notifying reads, and so
   * must every one its environment's `headers` and `variables` use, and its `baseUrl` when the check reads it; each unset or empty one raises
   * `Monitor/EnvironmentVariableMissing` (GitHub passes a secret that does not exist as an empty text). A check that needs the SDK model (a `call` step, a `matchesSchema` assertion
   * or a base URL from the spec) raises `Monitor/ApiModelUnavailable` when the run has none, and a named environment
   * that resolves nowhere raises `Monitor/EnvironmentUnknown`. Each Error skips the check. The redaction set holds every environment value the check or its environment names, and the credential
   * variables of the SDK client when the check has a `call` step. A `{{env.NAME}}` only a script reads is in both:
   * the loader's `environmentNames` include script sources. The allowed hosts are the hosts the check names (design
   * §10): its base URL's, and each request step's `url` that resolves from the built-ins, the environment's and the
   * check's variables and the environment; a `url` that needs an extracted value adds no host.
   *
   * @param check - the loaded check.
   * @param scope - the run's environment, `--environment`, environments file and SDK model.
   * @returns the base URL, the missing names, the redaction set, the allowed hosts and the diagnostics.
   */
  preflight(check: ILoadedCheck, scope: IPreflightScope): ICheckPreflight {
    const environmentConfigNames = this.listEnvironmentConfigNames(check, scope);
    const baseUrlNames = this.listBaseUrlNames(check, scope);
    const missingEnvironmentNames = this.listRequiredNames(check, [
      ...environmentConfigNames,
      ...(this.sendsToBaseUrl(check) ? baseUrlNames : []),
    ]).filter((name) => (scope.environment[name] ?? '') === '');
    const baseUrl = this.resolveBaseUrl(check, scope);
    const diagnostics = [
      ...missingEnvironmentNames.map((name) =>
        this.raise(
          check,
          environmentVariableMissingCode,
          buildEnvironmentVariableMissingMessage(
            check.file.name,
            name,
            baseUrlNames.includes(name) ? this.nameBaseUrlField(check, scope) : null,
          ),
        ),
      ),
      ...this.raiseScopeErrors(check, scope),
      ...this.raiseUnusableBaseUrl(check, scope),
    ];
    return {
      baseUrl,
      missingEnvironmentNames,
      redactionSet: this.redaction.buildRedactionSet(scope.environment, [
        ...check.environmentNames,
        ...environmentConfigNames,
        ...baseUrlNames,
        ...this.listCredentialNames(check, scope.apiModel),
      ]),
      allowedHosts: this.listAllowedHosts(check, scope, baseUrl),
      diagnostics,
    };
  }

  /**
   * Finds the check's environment: `--environment`, else the check's own (design §5 step 3).
   *
   * @param check - the loaded check.
   * @param scope - the run's `--environment` and environments file.
   * @returns the environment's variables and headers; `null` when none is named or the file lacks it.
   */
  resolveEnvironmentConfig(
    check: ILoadedCheck,
    scope: IPreflightScope,
  ): IMonitorEnvironmentConfig | null {
    const name = this.resolveEnvironmentName(check, scope);
    return (name === null ? undefined : scope.environmentsFile?.environments[name]) ?? null;
  }

  /**
   * Whether the run must load the SDK model for this check (design §5 step 2): it has a `call` step or a
   * `matchesSchema` assertion, or it joins a `path` (or reads `{{baseUrl}}`) without an environment base URL, or it
   * names an environment the environments file lacks, which only the model's environments can then resolve.
   *
   * @param check - the loaded check.
   * @param scope - the run's `--environment` and environments file; the model is not read.
   * @returns `true` when the model is needed.
   */
  requiresApiModel(check: ILoadedCheck, scope: IPreflightScope): boolean {
    return this.usesApiModel(check, scope) || this.isEnvironmentUnfiled(check, scope);
  }

  /** Whether the check itself reads the model: a `call`, a `matchesSchema`, or a base URL from the spec. */
  private usesApiModel(check: ILoadedCheck, scope: IPreflightScope): boolean {
    return (
      this.readsApiModel(check) ||
      (this.resolveEnvironmentConfig(check, scope)?.baseUrl === undefined &&
        this.readsBaseUrl(check))
    );
  }

  /** Whether the check names an environment (`--environment` or its own) the environments file lacks. */
  private isEnvironmentUnfiled(check: ILoadedCheck, scope: IPreflightScope): boolean {
    return (
      this.resolveEnvironmentName(check, scope) !== null &&
      this.resolveEnvironmentConfig(check, scope) === null
    );
  }

  /**
   * The Errors the run's scope raises for the check: `Monitor/ApiModelUnavailable` when it reads a model the run has
   * not got, else `Monitor/EnvironmentUnknown` when the environment it names is neither in the environments file nor
   * among the model's environments, so it never falls back to the spec's first server. One root cause, one Error.
   */
  private raiseScopeErrors(check: ILoadedCheck, scope: IPreflightScope): IDiagnostic[] {
    if (scope.apiModel === null && this.usesApiModel(check, scope)) {
      return [
        this.raise(
          check,
          'Monitor/ApiModelUnavailable',
          `Check "${check.file.name}" needs the SDK model (a call step, a matchesSchema assertion or a base URL from the spec), and it could not be built from the spec and config; the check is skipped.`,
        ),
      ];
    }
    const name = this.resolveEnvironmentName(check, scope);
    const isModelEnvironment = (scope.apiModel?.model.client.environments ?? []).some(
      (environment) => environment.name === name,
    );
    if (!this.isEnvironmentUnfiled(check, scope) || isModelEnvironment) {
      return [];
    }
    return [
      this.raise(
        check,
        'Monitor/EnvironmentUnknown',
        `Check "${check.file.name}" names the environment "${name ?? ''}", which is neither in the environments file nor in the SDK model; the check is skipped.`,
      ),
    ];
  }

  /**
   * `Monitor/CheckFileInvalid` when the check sends to its environment's `baseUrl` and that one holds another template
   * than `{{env.NAME}}`, or gives no http address, written out or read from a variable: the request would fail as
   * `Invalid URL`, which names neither the field nor the cause. The message never holds the value, which can be secret.
   */
  private raiseUnusableBaseUrl(check: ILoadedCheck, scope: IPreflightScope): IDiagnostic[] {
    const configured = this.resolveEnvironmentConfig(check, scope)?.baseUrl;
    if (configured === undefined || !this.sendsToBaseUrl(check)) {
      return [];
    }
    const fault = this.describeBaseUrlFault(configured, this.resolveBaseUrl(check, scope));
    if (fault === null) {
      return [];
    }
    const name = this.resolveEnvironmentName(check, scope) ?? '';
    return [
      this.raise(
        check,
        checkFileInvalidCode,
        `Check "${check.file.name}" uses the environment "${name}", and ${this.nameBaseUrlField(check, scope)} in environments.yml ${fault}; the check is skipped.`,
      ),
    ];
  }

  /** What is wrong with a `baseUrl` as written and as resolved; `null` when it is fine or its variable is missing. */
  private describeBaseUrlFault(configured: string, resolved: string | null): string | null {
    const otherTemplates = this.templates
      .parse(configured)
      .filter(({ kind }) => kind === TemplateTokenKind.variable)
      .map(({ text }) => `{{${text}}}`);
    if (otherTemplates.length > 0) {
      return `holds ${otherTemplates.join(', ')}: a baseUrl takes {{env.NAME}} and no other template. Write the URL out, or read it from an environment variable`;
    }
    return resolved === null || isHttpUrl(resolved) ? null : 'gives no absolute http or https URL';
  }

  /** Whether a step sends to the base URL: a request that reads it, or a `call`. */
  private sendsToBaseUrl(check: ILoadedCheck): boolean {
    return this.readsBaseUrl(check) || check.steps.some(({ config }) => config.call !== undefined);
  }

  /** The path of the check's environment's `baseUrl` in `environments.yml`. */
  private nameBaseUrlField(check: ILoadedCheck, scope: IPreflightScope): string {
    return `environments.${this.resolveEnvironmentName(check, scope) ?? ''}.baseUrl`;
  }

  /** Every `{{env.NAME}}` of the check's environment's `baseUrl`. */
  private listBaseUrlNames(check: ILoadedCheck, scope: IPreflightScope): readonly string[] {
    return this.listEnvironmentNames(this.resolveEnvironmentConfig(check, scope)?.baseUrl ?? '');
  }

  /** Whether a step calls an SDK method or validates a response against the spec. */
  private readsApiModel(check: ILoadedCheck): boolean {
    return check.steps.some(
      ({ config }) =>
        config.call !== undefined ||
        (config.assert ?? []).some((assertion) => assertion.matchesSchema === true),
    );
  }

  /**
   * Whether a request step joins a `path` to `{{baseUrl}}` or names `{{baseUrl}}` in its URL: the check reads the
   * spec's first server in any environment that gives no base URL. `monitor bundle` reads it too.
   *
   * @param check - the loaded check.
   * @returns `true` when a request reads the base URL.
   */
  readsBaseUrl(check: ILoadedCheck): boolean {
    return check.steps.some(({ config: { request } }) => {
      if (request === undefined) {
        return false;
      }
      return (
        request.path !== undefined ||
        this.templates
          .parse(request.url ?? '')
          .some(({ kind, text }) => kind === TemplateTokenKind.variable && text === baseUrlVariable)
      );
    });
  }

  /** The names a check needs set: its own, less the Slack webhook's, and its environment's; sorted, once each. */
  private listRequiredNames(
    check: ILoadedCheck,
    environmentConfigNames: readonly string[],
  ): readonly string[] {
    const webhookNames = this.listEnvironmentNames(check.file.slack?.webhook ?? '');
    const checkNames = check.environmentNames.filter((name) => !webhookNames.includes(name));
    return [...new Set([...checkNames, ...environmentConfigNames])].sort();
  }

  /** Every `{{env.NAME}}` of the check's environment's `headers` and `variables` values. */
  private listEnvironmentConfigNames(
    check: ILoadedCheck,
    scope: IPreflightScope,
  ): readonly string[] {
    const config = this.resolveEnvironmentConfig(check, scope);
    return [
      ...Object.values(config?.headers ?? {}),
      ...Object.values(config?.variables ?? {}),
    ].flatMap((text) => this.listEnvironmentNames(text));
  }

  /** The hosts of the base URL and of every request `url` that resolves before the run; sorted, once each. */
  private listAllowedHosts(
    check: ILoadedCheck,
    scope: IPreflightScope,
    baseUrl: string | null,
  ): readonly string[] {
    const variableScope: IVariableScope = {
      builtIns: baseUrl === null ? {} : { baseUrl },
      environmentVariables: this.resolveEnvironmentConfig(check, scope)?.variables ?? {},
      checkVariables: check.file.variables ?? {},
      extracted: {},
      environment: scope.environment,
    };
    const urls = check.steps.flatMap(({ config: { request } }) => {
      const resolved = this.resolver.resolve(request?.url ?? '', variableScope);
      return resolved.unresolvedNames.length === 0 ? [resolved.text] : [];
    });
    const hosts = [baseUrl ?? '', ...urls]
      .filter((url) => URL.canParse(url))
      .map((url) => new URL(url).host)
      .filter((host) => host !== '');
    return [...new Set(hosts)].sort();
  }

  /**
   * The environment's base URL with its `{{env.NAME}}` reads resolved (`null` when one has no value or it holds another
   * template, so nothing is sent to an address as written), else the SDK model's environment of that name, else the spec's first server; a spec
   * URL that is not absolute (`servers: [{ url: /v1 }]`) is unresolved, so a `path` step fails instead of sending.
   */
  private resolveBaseUrl(check: ILoadedCheck, scope: IPreflightScope): string | null {
    const configured = this.resolveEnvironmentConfig(check, scope)?.baseUrl;
    if (configured !== undefined) {
      const resolved = this.resolver.resolve(configured, {
        builtIns: {},
        environmentVariables: {},
        checkVariables: {},
        extracted: {},
        environment: scope.environment,
      });
      return resolved.unresolvedNames.length === 0 ? resolved.text : null;
    }
    const specUrl = this.resolveSpecBaseUrl(check, scope);
    return specUrl !== null && URL.canParse(specUrl) ? specUrl : null;
  }

  /** The SDK model's environment of the check's name, else the spec's first server; `null` with no model. */
  private resolveSpecBaseUrl(check: ILoadedCheck, scope: IPreflightScope): string | null {
    if (scope.apiModel === null) {
      return null;
    }
    const name = this.resolveEnvironmentName(check, scope);
    const named = scope.apiModel.model.client.environments.find(
      (environment) => environment.name === name,
    );
    const server = scope.apiModel.spec.document.servers?.[0];
    return named?.baseUrl ?? (server === undefined ? null : this.expandServerUrl(server));
  }

  /** A server URL with each `{variable}` replaced by its default; an undeclared one stays as written. */
  private expandServerUrl(server: IOpenApiServer): string {
    return server.url.replace(
      serverVariablePattern,
      (token: string, name: string) => server.variables?.[name]?.default ?? token,
    );
  }

  /** `--environment`, else the check's `environment`, else none. */
  private resolveEnvironmentName(check: ILoadedCheck, scope: IPreflightScope): string | null {
    return scope.environmentName ?? check.file.environment ?? null;
  }

  /** The environment variables of the SDK client's credential options, when the check has a `call` step. */
  private listCredentialNames(
    check: ILoadedCheck,
    apiModel: IMonitorApiModel | null,
  ): readonly string[] {
    if (apiModel === null || !check.steps.some(({ config }) => config.call !== undefined)) {
      return [];
    }
    return apiModel.model.client.options
      .filter((option) => option.securitySchemeName !== null)
      .flatMap((option) =>
        option.environmentVariable === null ? [] : [option.environmentVariable],
      );
  }

  /** Every `{{env.NAME}}` of one text. */
  private listEnvironmentNames(text: string): readonly string[] {
    return this.templates
      .parse(text)
      .filter(({ kind }) => kind === TemplateTokenKind.environment)
      .map(({ text: name }) => name);
  }

  /** An Error located at the top of the check file. */
  private raise(check: ILoadedCheck, code: string, message: string): IDiagnostic {
    return this.diagnostics.build(
      code,
      DiagnosticSeverity.error,
      message,
      this.diagnostics.locate(check.path, check.positions, []),
    );
  }
}
