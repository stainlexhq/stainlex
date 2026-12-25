import type { IMethodConfig, KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { webSocketMethodType } from '../constants/method-type.constant.js';
import { clientResourceName } from '../constants/reserved-resource-names.constant.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import type { IKeyFinding } from '../interfaces/i-key-finding.js';
import type { IClientModel } from '../interfaces/i-client-model.js';
import type { IMethodDeclaration } from '../interfaces/i-method-declaration.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IResourceScope } from '../interfaces/i-resource-scope.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { IWebSocketMethodModel } from '../interfaces/i-web-socket-method-model.js';
import type { MethodConfigReadService } from './method-config-read.service.js';
import type { SecuritySchemeSourceService } from './security-scheme-source.service.js';
import type { WebSocketEventService } from './web-socket-event.service.js';

/**
 * The `http` and `alias` keys, which can never apply to a websocket method (D49): `streaming` among
 * them, since only an `http` method streams SSE or JSON Lines (F14, M2b task 71); and
 * `skip_test_reason`, since stainlex writes no endpoint test for a websocket method (F35, OD-52).
 * Whether Stainless tests one is UNCONFIRMED; if it does, `Config/NotYetHonoured` is the code.
 */
const httpOnlyKeys: ReadonlyArray<keyof IMethodConfig> = [
  'endpoint',
  'to',
  'paginated',
  'positional_params',
  'unwrap_response',
  'body_param_name',
  'streaming',
  'skip_test_reason',
];

/** The shared method keys a websocket method does not honour yet. */
const unhonouredKeys: ReadonlyArray<keyof IMethodConfig> = ['deprecated', 'document'];

/**
 * Maps a resource's `websocket` method (F14 WebSocket contract 1), and checks the requirement of the
 * WebSocket dependencies (contract 5, MB-6) against the methods.
 *
 * @remarks
 * - A resource has at most one: each later one, in declaration order, is
 *   `WebSocket/MultipleMethodsOnResource` (Error) and left out.
 * - `$client` has no socket, so a websocket method there is `Config/NotYetHonoured` (Error) and left
 *   out. Whether Stainless allows one is UNCONFIRMED (D38).
 * - `path` is required: a missing one is `Config/SchemaViolation` (Error, UNCONFIRMED, D38) and the
 *   method is left out. The schema URIs are `WebSocketEventService`'s.
 * - A method left out still has its `skip` and `only` checked.
 * - `description` and `summary` are read (MB-13). The `http` keys can never apply
 *   (`Config/KeyNotApplicable`, D49), nor can another variant's keys
 *   (`MethodConfigReadService.reportForeignVariantKeys`); `deprecated` and `document` are not
 *   honoured on a websocket method yet (`Config/NotYetHonoured`). `event_name_separator` is never
 *   read (MB-7): the unhonoured-key report covers it.
 * - A built websocket method counts as a bound endpoint for `NoHTTPMethodFound` (OD-17).
 * - `settings.require_websocket_dependencies: true` with no websocket method anywhere in the tree is
 *   `WebSocket/DependenciesRequiredButNoEndpoints` (Warning).
 */
export class WebSocketMethodService {
  /**
   * @param keyPathService - writes and locates each method's key path.
   * @param methodConfigReadService - reads each method's excluded targets and reports ignored keys.
   * @param webSocketEventService - resolves, checks and types each schema URI.
   * @param securitySchemeSourceService - resolves the root security list each method is sent under.
   */
  constructor(
    private readonly keyPathService: KeyPathService,
    private readonly methodConfigReadService: MethodConfigReadService,
    private readonly webSocketEventService: WebSocketEventService,
    private readonly securitySchemeSourceService: SecuritySchemeSourceService,
  ) {}

  /**
   * Maps the websocket method of one resource.
   *
   * @param scope - the resource.
   * @param declarations - every method the resource declares, in declaration order.
   * @param context - the build context.
   * @returns the first websocket method, or `null` when there is none or it is left out.
   */
  mapWebSocketMethod(
    scope: IResourceScope,
    declarations: readonly IMethodDeclaration[],
    context: ISdkModelBuildContext,
  ): IWebSocketMethodModel | null {
    const methods = declarations.filter(
      ({ declaration }) => declaration.type === webSocketMethodType,
    );
    const [first] = methods;
    const isClient = scope.keyTokens.at(-1) === clientResourceName;
    for (const method of methods.filter((candidate) => isClient || candidate !== first)) {
      this.methodConfigReadService.readAttributes(
        scope,
        method.declaration,
        method.location,
        context,
      );
      if (isClient) {
        this.reportRefusal(
          method,
          {
            code: 'Config/NotYetHonoured',
            problem: 'sits on $client, which has no WebSocket connection yet',
            detail: 'Owner: F14.',
          },
          context,
        );
      } else {
        this.reportRefusal(
          method,
          {
            code: 'WebSocket/MultipleMethodsOnResource',
            problem: `is a second websocket method of the resource, after ${first?.name ?? ''}`,
          },
          context,
        );
      }
    }
    return first === undefined || isClient ? null : this.buildMethod(scope, first, context);
  }

  /**
   * Warns when `settings.require_websocket_dependencies` requires the WebSocket dependencies but no
   * resource has a websocket method.
   *
   * @param client - the client, which says whether they are required.
   * @param resources - the resource tree.
   * @param context - the build context.
   */
  reportUnusedDependencies(
    client: IClientModel,
    resources: readonly IResourceModel[],
    context: ISdkModelBuildContext,
  ): void {
    if (client.requiresWebSocketDependencies && !this.hasWebSocketMethod(resources)) {
      const location = this.keyPathService.locateConfigKey(context.configDocument, [
        'settings',
        'require_websocket_dependencies',
      ]);
      context.collector.add({
        code: 'WebSocket/DependenciesRequiredButNoEndpoints',
        severity: DiagnosticSeverity.warning,
        message:
          'settings.require_websocket_dependencies is true, but no resource has a websocket method.',
        location,
        target: null,
        fix: 'Remove require_websocket_dependencies, or add a websocket method.',
      });
    }
  }

  /**
   * Whether a resource of the tree, at any depth, has a websocket method that was built.
   *
   * @param resources - the resource tree.
   * @returns `true` when one has; a method left out does not count.
   */
  hasWebSocketMethod(resources: readonly IResourceModel[]): boolean {
    return resources.some(
      ({ webSocketMethod, subresources }) =>
        webSocketMethod !== null || this.hasWebSocketMethod(subresources),
    );
  }

  /**
   * Builds one websocket method, reporting the keys it ignores.
   *
   * @returns the method, or `null` when its path is missing or a schema URI is refused.
   */
  private buildMethod(
    scope: IResourceScope,
    method: IMethodDeclaration,
    context: ISdkModelBuildContext,
  ): IWebSocketMethodModel | null {
    const { declaration, location } = method;
    const methodTokens = [...scope.keyTokens, 'methods', method.name];
    this.reportIgnoredKeys(methodTokens, declaration, context);
    const { cli, excludedTargets } = this.methodConfigReadService.readAttributes(
      scope,
      declaration,
      location,
      context,
    );
    const clientEvent = this.webSocketEventService.buildEvent(
      {
        methodTokens,
        key: 'client_event_schema_uri',
        value: declaration.client_event_schema_uri,
        direction: SchemaDirection.request,
      },
      context,
    );
    const serverEvent = this.webSocketEventService.buildEvent(
      {
        methodTokens,
        key: 'server_event_schema_uri',
        value: declaration.server_event_schema_uri,
        direction: SchemaDirection.response,
      },
      context,
    );
    const query = this.webSocketEventService.buildQuery(
      methodTokens,
      declaration.query_params_schema_uri,
      context,
    );
    const path = this.requirePath(method, context);
    if (path === null || clientEvent === null || serverEvent === null || query === undefined) {
      return null;
    }
    return {
      name: method.name,
      path,
      clientEvent: clientEvent.type,
      serverEvent: serverEvent.type,
      clientDiscriminator: clientEvent.discriminator,
      serverDiscriminator: serverEvent.discriminator,
      query,
      description: declaration.description ?? null,
      summary: declaration.summary ?? null,
      excludedTargets,
      cli,
      configKeyPath: this.keyPathService.format(methodTokens),
      securityAlternatives: this.securitySchemeSourceService.resolveRootSecurity(context) ?? [],
    };
  }

  /**
   * Reads a websocket method's required `path`, refusing a method without one.
   *
   * @returns the path, or `null` with `Config/SchemaViolation` (Error, UNCONFIRMED, D38).
   */
  private requirePath(method: IMethodDeclaration, context: ISdkModelBuildContext): string | null {
    const { path } = method.declaration;
    if (path === undefined) {
      this.reportRefusal(
        method,
        { code: 'Config/SchemaViolation', problem: 'has no path, which it requires' },
        context,
      );
      return null;
    }
    return path;
  }

  /**
   * Reports the keys a websocket method cannot apply: the `http` and `alias` keys and another
   * variant's keys can never apply (`Config/KeyNotApplicable`, D49), and `deprecated` and `document`
   * are not honoured on it yet (`Config/NotYetHonoured`).
   */
  private reportIgnoredKeys(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    context: ISdkModelBuildContext,
  ): void {
    const { methodConfigReadService } = this;
    for (const key of httpOnlyKeys) {
      methodConfigReadService.reportIgnoredKey(
        [...methodTokens, key],
        declaration[key] === undefined
          ? null
          : {
              code: 'Config/KeyNotApplicable',
              problem: `${key} does not apply to a websocket method`,
            },
        context,
      );
    }
    for (const key of unhonouredKeys) {
      methodConfigReadService.reportIgnoredKey(
        [...methodTokens, key],
        declaration[key] === undefined
          ? null
          : {
              code: 'Config/NotYetHonoured',
              problem: `${key} is not honoured on a websocket method yet`,
            },
        context,
      );
    }
    methodConfigReadService.reportForeignVariantKeys(
      methodTokens,
      declaration,
      webSocketMethodType,
      context,
    );
  }

  /**
   * Reports a websocket method that is left out, as an Error located at its declaration.
   *
   * @param method - the method.
   * @param code - the finding's code.
   * @param problem - why it is left out, worded to follow the method's key path.
   * @param context - the build context.
   */
  private reportRefusal(
    method: IMethodDeclaration,
    finding: IKeyFinding,
    context: ISdkModelBuildContext,
  ): void {
    context.collector.add({
      code: finding.code,
      severity: DiagnosticSeverity.error,
      message: `${method.location.config?.keyPath ?? method.name} ${finding.problem}, so it is not generated.`,
      location: method.location,
      target: null,
      fix: null,
      ...(finding.detail === undefined ? {} : { detail: finding.detail }),
    });
  }
}
