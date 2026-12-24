import type { KeyPathService } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnosticLocation,
} from '@stainlex/diagnostics';
import type { ISpecDocument, SpecPointerService } from '@stainlex/openapi';

import { bodilessHttpMethods } from '../constants/openapi.constant.js';
import { HttpMethod } from '../enums/http-method.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IResourceTree } from '../interfaces/i-resource-tree.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { IEndpointShapeContext } from '../interfaces/i-endpoint-shape-context.js';
import type { EndpointShapeService } from './endpoint-shape.service.js';

/** An endpoint as the config writes it: a lowercase HTTP verb, one space, then the path (F6). */
const endpointPattern = new RegExp(`^(?:${Object.values(HttpMethod).join('|')}) (\\S+)$`);

/**
 * Accounts for every spec endpoint: each is bound to a method, deliberately excluded through
 * `unspecified_endpoints`, or reported as not configured (F6, endpoint accounting).
 *
 * @remarks
 * `Endpoint/NotSpecified` overlaps `Endpoint/IsIgnored` in the catalogue; stainlex raises
 * `IsIgnored` and reserves `NotSpecified` (F6). An `unspecified_endpoints` entry that is not a spec
 * endpoint is reported as a method's endpoint would be, `Endpoint/NotFound` among them (UNCONFIRMED,
 * D38).
 */
export class EndpointAccountingService {
  /**
   * @param specPointerService - writes the pointer that locates each unbound operation.
   * @param keyPathService - writes the key path that locates each `unspecified_endpoints` entry.
   * @param endpointShapeService - follows each endpoint's parameters, request body and success
   *   response through their `$ref`s (ruling S6).
   */
  constructor(
    private readonly specPointerService: SpecPointerService,
    private readonly keyPathService: KeyPathService,
    private readonly endpointShapeService: EndpointShapeService,
  ) {}

  /**
   * Writes an endpoint as the config shorthand names it.
   *
   * @param httpMethod - the endpoint's HTTP method.
   * @param path - the endpoint's path template.
   * @returns `"<verb> <path>"`, for example `get /accounts/{account_id}`: the one spelling of an
   *   endpoint key, shared by the spec's endpoints and the methods bound to them.
   */
  toEndpointKey(httpMethod: HttpMethod, path: string): string {
    return `${httpMethod} ${path}`;
  }

  /**
   * Lists every endpoint of a spec.
   *
   * @param spec - the loaded spec.
   * @param collector - receives `OAS/ReferenceNotFound` for each `$ref` of a parameter, request body
   *   or response that points at nothing, and each `$ref` loop among them.
   * @param generatedTargets - the enabled targets that have a writer, which each body's media type
   *   must serve when one does (MB-5).
   * @returns the endpoints, by path in the spec's order and then by method in `HttpMethod` order.
   *   Path keys always begin `/`, so they are never integer-like and the object keeps their order.
   *   A `GET` or `HEAD` endpoint has no request body (`bodilessHttpMethods`), whatever its operation
   *   declares; `EndpointShapeReportService` reports one it ignores (T14).
   */
  listEndpoints(
    spec: ISpecDocument,
    collector: DiagnosticCollector,
    generatedTargets: readonly string[],
  ): IEndpoint[] {
    const context: IEndpointShapeContext = {
      spec,
      collector,
      reportedSchemaFindings: new Set<string>(),
      generatedTargets,
    };
    return Object.entries(spec.document.paths ?? {}).flatMap(([path, pathItem]) =>
      Object.values(HttpMethod).flatMap((httpMethod) => {
        const operation = pathItem[httpMethod];
        if (operation === undefined) {
          return [];
        }
        const segments = ['paths', path, httpMethod];
        const parts = this.endpointShapeService.resolveParts(
          pathItem,
          operation,
          segments,
          context,
        );
        return [
          {
            httpMethod,
            path,
            key: this.toEndpointKey(httpMethod, path),
            pathItem,
            operation,
            specPointer: this.specPointerService.format(segments),
            ...parts,
            requestBody: bodilessHttpMethods.includes(httpMethod) ? null : parts.requestBody,
          },
        ];
      }),
    );
  }

  /**
   * Looks a method's endpoint up among the spec's endpoints, reporting one that cannot be bound.
   *
   * @param endpointText - the method's shorthand, or its object form's `endpoint`.
   * @param location - where a finding is located: the method's key.
   * @param endpointsByKey - every spec endpoint, by its `"<verb> <path>"`.
   * @param collector - receives the finding when the endpoint cannot be bound.
   * @returns the endpoint, or `null` with one finding: `Endpoint/NotHttp` (Error) when the text is not
   *   a lowercase verb, a space and a path; `Method/PathNotValid` (Warning) when the path does not
   *   begin `/`; `Endpoint/NotFound` (Error) when the spec has no such endpoint. In every case the
   *   method is left out.
   */
  resolveEndpoint(
    endpointText: string,
    location: IDiagnosticLocation,
    endpointsByKey: ReadonlyMap<string, IEndpoint>,
    collector: DiagnosticCollector,
  ): IEndpoint | null {
    const path = endpointPattern.exec(endpointText)?.[1];
    const endpoint = endpointsByKey.get(endpointText);
    if (endpoint !== undefined) {
      return endpoint;
    }
    const finding = { location, target: null, fix: null };
    if (path === undefined) {
      collector.add({
        ...finding,
        code: 'Endpoint/NotHttp',
        severity: DiagnosticSeverity.error,
        message: `${endpointText} is not an endpoint: a method is written '<verb> <path>', with a lowercase verb and a path beginning '/'.`,
      });
    } else if (!path.startsWith('/')) {
      collector.add({
        ...finding,
        code: 'Method/PathNotValid',
        severity: DiagnosticSeverity.warning,
        message: `The path of ${endpointText} does not begin '/', so the method is skipped.`,
      });
    } else {
      collector.add({
        ...finding,
        code: 'Endpoint/NotFound',
        severity: DiagnosticSeverity.error,
        message: `${endpointText} is not an endpoint in the spec.`,
      });
    }
    return null;
  }

  /**
   * Reports every `unspecified_endpoints` entry: `Endpoint/IsIgnored` for an endpoint no method is
   * bound to, `Endpoint/BothSpecifiedAndUnspecified` for one a method is bound to (it is still
   * generated), and the method-endpoint findings for an entry that is not a spec endpoint. An
   * entry repeating an excluded endpoint is not reported again.
   *
   * @param context - the build context: the config's entries and the spec's endpoints.
   * @param boundEndpointKeys - the `"<verb> <path>"` of each endpoint a method is bound to.
   * @returns the keys of the endpoints deliberately excluded, which are not reported as not
   *   configured. A lookup only, never iterated (P3).
   */
  reportUnspecified(
    context: ISdkModelBuildContext,
    boundEndpointKeys: ReadonlySet<string>,
  ): Set<string> {
    const excludedKeys = new Set<string>();
    (context.config.unspecified_endpoints ?? []).forEach((entry, index) => {
      const entryTokens = [
        'unspecified_endpoints',
        this.keyPathService.toToken(String(index), true),
      ];
      const configLocation = this.keyPathService.locateConfigKey(
        context.configDocument,
        entryTokens,
      );
      const endpoint = this.resolveEndpoint(
        entry,
        configLocation,
        context.endpointsByKey,
        context.collector,
      );
      if (endpoint === null || excludedKeys.has(endpoint.key)) {
        return;
      }
      const location = {
        ...this.locateEndpoint(context.spec, endpoint),
        config: configLocation.config,
      };
      if (boundEndpointKeys.has(endpoint.key)) {
        context.collector.add({
          code: 'Endpoint/BothSpecifiedAndUnspecified',
          severity: DiagnosticSeverity.error,
          message: `${endpoint.key} is bound to a method and also listed in unspecified_endpoints; it is still generated.`,
          location,
          target: null,
          fix: 'Remove the endpoint from unspecified_endpoints, or remove its method.',
        });
        return;
      }
      excludedKeys.add(endpoint.key);
      context.collector.add({
        code: 'Endpoint/IsIgnored',
        severity: DiagnosticSeverity.note,
        message: `${endpoint.key} is listed in unspecified_endpoints, so no code is generated for it.`,
        location,
        target: null,
        fix: null,
      });
    });
    return excludedKeys;
  }

  /**
   * Reports every endpoint no method is bound to, and counts the rest.
   *
   * @param spec - the spec the endpoints came from, for the findings' positions.
   * @param endpoints - every endpoint of the spec, as `listEndpoints` lists them, less those
   *   `reportUnspecified` excluded.
   * @param boundEndpointKeys - the `"<verb> <path>"` of each endpoint a method is bound to.
   * @param collector - receives one `Endpoint/NotConfigured` note per unbound endpoint.
   * @returns how many endpoints are bound, for `configured_endpoints` in `.stats.yml`.
   */
  reportNotConfigured(
    spec: ISpecDocument,
    endpoints: readonly IEndpoint[],
    boundEndpointKeys: ReadonlySet<string>,
    collector: DiagnosticCollector,
  ): number {
    let configuredEndpointCount = 0;
    for (const endpoint of endpoints) {
      if (boundEndpointKeys.has(endpoint.key)) {
        configuredEndpointCount += 1;
        continue;
      }
      collector.add({
        code: 'Endpoint/NotConfigured',
        severity: DiagnosticSeverity.note,
        message: `${endpoint.key} is not bound to any method in the config, so no code is generated for it.`,
        location: this.locateEndpoint(spec, endpoint),
        target: null,
        fix: null,
      });
    }
    return configuredEndpointCount;
  }

  /**
   * Locates an endpoint in the spec and, when a transform wrote it, in the config too (F5).
   *
   * @param spec - the loaded spec.
   * @param endpoint - the endpoint.
   * @returns both halves of the location; either is `null` when it does not apply.
   */
  private locateEndpoint(spec: ISpecDocument, endpoint: IEndpoint): IDiagnosticLocation {
    const jsonPointer = this.specPointerService.format([
      'paths',
      endpoint.path,
      endpoint.httpMethod,
    ]);
    return {
      spec: spec.positions.positionOf(jsonPointer),
      config: spec.positions.configOriginOf(jsonPointer),
      surface: null,
    };
  }

  /**
   * Collects the `"<verb> <path>"` of every endpoint a method is bound to: the client's and every
   * resource's, at any depth. An alias adds its target's endpoint again, which the set keeps once.
   *
   * @param tree - the resource tree and the client's methods.
   * @returns the endpoint keys.
   */
  collectBoundEndpointKeys(tree: IResourceTree): Set<string> {
    return this.collectMethodEndpointKeys(tree.resources, tree.clientMethods);
  }

  /** Collects the endpoint keys of some methods and of the resources beside them, at any depth. */
  private collectMethodEndpointKeys(
    resources: readonly IResourceModel[],
    methods: readonly IMethodModel[],
  ): Set<string> {
    const keys = new Set<string>();
    for (const method of methods) {
      keys.add(this.toEndpointKey(method.httpMethod, method.path));
    }
    for (const resource of resources) {
      for (const key of this.collectMethodEndpointKeys(resource.subresources, resource.methods)) {
        keys.add(key);
      }
    }
    return keys;
  }
}
