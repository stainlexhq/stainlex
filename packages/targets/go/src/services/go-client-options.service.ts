import {
  type IClientModel,
  type IClientOptionModel,
  type IEnvironmentModel,
} from '@stainlex/sdk-model';

import {
  hasSecuritySelection,
  isTokenScheme,
  isWrittenEnvironment,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { GoCredentialOptionService } from './go-credential-option.service.js';
import type { GoNamingService } from './go-naming.service.js';

/**
 * Writes the `client-options` slot of `option/requestoption.go`: one function per environment and
 * one per client option, in the v2 shape of the reference SDK (H, hypeman-go v0.21.0, `8dd4897`).
 * The same code writes the v1 slot (K:option/requestoption.go:269-274@4b86a0d), so every rule below
 * applies to both surfaces.
 *
 * @remarks
 * - An environment's function sets the default base URL (H:option/requestoption.go:262-266@8dd4897).
 *   A config with several environments gets one function each, in config order, the first being the
 *   default `DefaultClientOptions` selects (L:option/requestoption.go:262-274@008aeaf,
 *   L:client.go:63@008aeaf). An environment whose URL holds a `{variable}` is not written, as no pin
 *   shows how the variable is filled (`GoBehaviourWarningService` warns of it); the first one is
 *   refused by `GoUnwritableShapeFinder`.
 * - A credential option does what its scheme says (`GoCredentialOptionService`). An option with no
 *   security scheme only stores its value, as a `PreRequestOptionFunc`
 *   (L:option/requestoption.go:284-291@008aeaf). The cause of the wrapper is UNCONFIRMED: it may be
 *   that the option has no scheme (L's `webhook_secret`; lithic-python's `auth_headers` sends only
 *   `api_key`, lithic-python _client.py:450-452), or that the option is read outside a request
 *   (L webhook.go:51 reads its options through `PreRequestOptions`; O's `WithAPIKey`, a query-key
 *   scheme, is also a `PreRequestOptionFunc`, O:option/requestoption.go:269-281@f279718).
 */
export class GoClientOptionsService {
  /**
   * @param goNamingService - names the options' fields and functions.
   * @param goCredentialOptionService - writes what a credential option sends.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly goCredentialOptionService: GoCredentialOptionService,
  ) {}

  /**
   * Writes every environment's function, then every option's.
   *
   * @param context - the SDK.
   * @returns the functions, blank-line separated, with no final newline: a slot's text replaces one
   *   whole line.
   */
  buildOptionFunctions(context: IGoSdkContext): string {
    const { client } = context.model;
    const blocks = [
      ...client.environments
        .filter(isWrittenEnvironment)
        .map((environment) => this.buildEnvironmentFunction(environment, context)),
      ...client.options.map((option) => this.buildOptionFunction(option, context)),
    ];
    return blocks.map((block) => block.join('\n')).join('\n\n');
  }

  /**
   * Types the `RequestConfig` field of each client option.
   *
   * @param client - the client model.
   * @returns the Go types, in option order.
   */
  listConfigFieldTypes(client: IClientModel): string[] {
    return client.options.map((option) =>
      this.goCredentialOptionService.toConfigFieldType(option, client),
    );
  }

  /**
   * Names the optional runtime files the SDK needs (`runtime/optional/`): `option/oauth.go` and
   * `internal/requestconfig/finalerror.go`, which ends a call whose token request failed, when a
   * scheme fetches an OAuth2 client-credentials token; `internal/requestconfig/idempotency.go`
   * when the client has an idempotency header; `internal/requestconfig/security.go` under
   * per-endpoint security; `internal/requestconfig/defaulttimeout.go` when requests have a default timeout.
   *
   * @param context - the SDK.
   * @returns the files' paths in the SDK.
   */
  listOptionalFilePaths(context: IGoSdkContext): string[] {
    const { client, goTarget } = context.model;
    return [
      ...(client.securitySchemes.some(isTokenScheme)
        ? ['option/oauth.go', 'internal/requestconfig/finalerror.go']
        : []),
      ...(client.idempotencyHeader === null ? [] : ['internal/requestconfig/idempotency.go']),
      ...(hasSecuritySelection(client) ? ['internal/requestconfig/security.go'] : []),
      ...(goTarget?.defaultRequestTimeout === true
        ? ['internal/requestconfig/defaulttimeout.go']
        : []),
    ];
  }

  /**
   * The slot texts of the optional files.
   *
   * @param context - the SDK.
   * @returns `idempotency-header`: the constant naming the idempotency header, or an empty text;
   *   `security-schemes`: the table `WithSecurity` selects from; `oauth-scopes`: the scopes a
   *   token is asked for, the request's selected alternative's under per-endpoint security;
   *   `default-request-timeout`: the constant holding the client's timeout (F12).
   */
  buildOptionalSlots(context: IGoSdkContext): ReadonlyMap<string, string> {
    const { client } = context.model;
    const header = client.idempotencyHeader;
    const rows = client.securitySchemes.flatMap(
      (scheme) => this.goCredentialOptionService.buildSecuritySchemeRow(scheme, context) ?? [],
    );
    return new Map([
      [
        'idempotency-header',
        header === null ? '' : `const idempotencyHeader = ${toGoStringLiteral(header)}`,
      ],
      ['security-schemes', ['var securitySchemes = []securityScheme{', ...rows, '}'].join('\n')],
      ['oauth-scopes', this.buildOAuthScopes(client)],
      [
        'default-request-timeout',
        `const defaultRequestTimeout = ${String(client.timeoutMs)} * time.Millisecond`,
      ],
    ]);
  }

  /**
   * The `retry-decision` slot of `send`: whether a failed attempt is retried. With a token manager,
   * a `FinalError` from its middleware ends the call first and returns the error it wraps, so a
   * failed token request, which had retries of its own, is not retried by the call too, on any
   * page (F11 contract 6). `errors.As` finds it under a user middleware that wraps it. Without one
   * the line is H's own (H:internal/requestconfig/requestconfig.go send loop, `8dd4897`), so the
   * file does not move. The slot replaces only the `if` opener: its text must end with that open
   * `{`, whose body and closing brace stay in the template.
   *
   * @param context - the SDK.
   * @returns the slot's text.
   */
  buildRetryDecision(context: IGoSdkContext): string {
    const decision = '\t\tif retryCount >= cfg.MaxRetries || !shouldRetry(cfg.Request, res) {';
    if (!context.model.client.securitySchemes.some(isTokenScheme)) {
      return decision;
    }
    return [
      '\t\tvar final *FinalError',
      '\t\tif errors.As(err, &final) {',
      '\t\t\treturn sendResult{err: final.Err, cancel: cancel}',
      '\t\t}',
      decision,
    ].join('\n');
  }

  /**
   * The `retry-wait` slot of `send`: the `select` opener of the wait before a retry, whose cases stay in
   * the template. With a default request timeout the wait ends with the caller's context, not with the
   * attempt's: a `Retry-After` of a minute would outlast the 60 s default (F12 contract 6, F20
   * acceptance 4). Without one the line is H's own, whose wait a caller's `WithRequestTimeout` cuts short.
   *
   * @param context - the SDK.
   * @returns the slot's text.
   */
  buildRetryWait(context: IGoSdkContext): string {
    return [
      ...(context.model.goTarget?.defaultRequestTimeout === true
        ? [
            '\t\t// The timeout limits an attempt, not the wait for the next one.',
            '\t\tctx = cfg.Request.Context()',
          ]
        : []),
      '\t\tselect {',
    ].join('\n');
  }

  /**
   * The `retry-imports` slot of `requestconfig.go`'s standard-library imports: H's own
   * `encoding/json`, and `errors` beside it when `buildRetryDecision` matches a `FinalError`.
   *
   * @param context - the SDK.
   * @returns the slot's text.
   */
  buildRetryImports(context: IGoSdkContext): string {
    return context.model.client.securitySchemes.some(isTokenScheme)
      ? '\t"encoding/json"\n\t"errors"'
      : '\t"encoding/json"';
  }

  /**
   * The `oauth-scopes` slot of the token middleware: the scopes a token is asked for. Under
   * per-endpoint security they are the selected alternative's, and a request that selected an
   * alternative without the scheme is sent no token; otherwise the root list's.
   */
  private buildOAuthScopes(client: IClientModel): string {
    const tokenScheme = client.securitySchemes.find(isTokenScheme);
    if (!hasSecuritySelection(client) || tokenScheme === undefined) {
      return '\t\tscopes := rootScopes';
    }
    return [
      `\t\tscopes, isSent := requestconfig.SchemeScopes(config, ${toGoStringLiteral(tokenScheme.name)}, rootScopes)`,
      '\t\tif !isSent {',
      '\t\t\treturn next(req)',
      '\t\t}',
    ].join('\n');
  }

  /**
   * The `request-defaults` slot of `NewRequestConfig`: the call that gives a request its idempotency
   * key (F12 contract 7), built into every request, the OAuth token request included, so the key
   * stays private. Empty without an idempotency header.
   *
   * @param context - the SDK.
   * @returns the slot's text.
   */
  buildRequestDefaults(context: IGoSdkContext): string {
    return context.model.client.idempotencyHeader === null
      ? ''
      : '\tif err := setIdempotencyKey(req); err != nil {\n\t\treturn nil, err\n\t}\n';
  }

  /** One environment's `WithEnvironment<Name>` function (H:option/requestoption.go:262-266@8dd4897). */
  private buildEnvironmentFunction(
    environment: IEnvironmentModel,
    context: IGoSdkContext,
  ): string[] {
    const functionName = this.goNamingService.toEnvironmentFunctionName(
      environment,
      context.namingContext,
    );
    const baseUrl = environment.baseUrl.endsWith('/')
      ? environment.baseUrl
      : `${environment.baseUrl}/`;
    return [
      `// ${functionName} returns a RequestOption that sets the current`,
      `// environment to be the ${toGoStringLiteral(environment.name)} environment. An environment specifies which base URL`,
      '// to use by default.',
      `func ${functionName}() RequestOption {`,
      `\treturn requestconfig.WithDefaultBaseURL(${toGoStringLiteral(baseUrl)})`,
      '}',
    ];
  }

  /** One client option's `With<Option>` function. */
  private buildOptionFunction(option: IClientOptionModel, context: IGoSdkContext): string[] {
    const { client } = context.model;
    const functionName = this.goNamingService.toOptionFunctionName(option, context.namingContext);
    const prelude = this.goCredentialOptionService.buildOptionPrelude(option, client);
    const wrapper = this.goCredentialOptionService.toWrapperName(option, client);
    return [
      `// ${functionName} returns a RequestOption that sets the client setting ${toGoStringLiteral(option.name)}.`,
      `func ${functionName}(value string) RequestOption {`,
      ...(prelude === null ? [] : [prelude]),
      `	return requestconfig.${wrapper}(func(r *requestconfig.RequestConfig) error {`,
      ...this.goCredentialOptionService.buildOptionBody(option, context),
      '	})',
      '}',
    ];
  }
}
