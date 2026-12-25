import {
  type IJsonObject,
  type IReadmeExampleSlotConfig,
  type ReadmeExampleName,
  findReadmeExampleConfig,
  pythonRawStreamingSlot,
  readmeExampleSlotNames,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { listComposedBodyFieldNames } from '../constants/composed-body.constant.js';
import {
  isParameterFilledBySdk,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
} from '../constants/parameter-presence.constant.js';
import {
  isSpreadBody,
  listSpreadBodyFieldNames,
} from '../constants/whole-body-placement.constant.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IReadmeExampleModel } from '../interfaces/i-readme-example-model.js';
import type { IReadmeExampleSource } from '../interfaces/i-readme-example-source.js';
import type { IReadmeExampleScope } from '../interfaces/i-readme-example-scope.js';
import type { IReadmeExampleTarget } from '../interfaces/i-readme-example-target.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { ReadmeExampleFitService } from './readme-example-fit.service.js';
import type { ReadmeReadOnlyService } from './readme-read-only.service.js';
import type { ResponsePropertyService } from './response-property.service.js';

/** Every README example, in the order the SDK model lists them: the slots, then the Python override. */
const readmeExampleNames: readonly ReadmeExampleName[] = [
  ...readmeExampleSlotNames,
  pythonRawStreamingSlot,
];

/** An example request's endpoint: a verb, whitespace, then the path template. */
const endpointPattern = /^(\S+)\s+(\S+)$/;

/**
 * Resolves the config's README example requests, every slot, to the SDK methods they call, so
 * `lint` reports an example that does not fit the SDK, as `build` does (F34, G47-I3).
 *
 * @remarks
 * - A slot other than `default`, and the Python `readme.example_requests.python.raw_streaming_response`
 *   override, is its own keys over `default`'s, key by key: `params` is replaced
 *   whole, not merged (UNCONFIRMED, D38: the config reference says only that a slot inherits
 *   `default`; the override's own leaf keys are UNCONFIRMED too, by analogy with the generic example).
 *   A slot left with no endpoint is `ReadmeExample/EndpointNotConfigured` (Error),
 *   located at the slot.
 * - An endpoint that is not `"<verb> <path>"` of a configured method is
 *   `ReadmeExample/EndpointNotConfigured` (Error), and the README has no example call.
 * - A param the method does not take is `ReadmeExample/UnknownProperty` (Note) and left out of the
 *   call, which still compiles (UNCONFIRMED, D38: what Stainless writes is undocumented).
 * - A positional or required param the example leaves out is `ReadmeExample/MissingParam` (Note),
 *   and the example is left out, because a call without it would not compile (UNCONFIRMED, D38).
 * - The methods are searched depth first through the resources in config order, each resource's
 *   own methods before its sub-resources', then the client's own; of a method and its aliases,
 *   which share the endpoint, the method itself is chosen.
 * - A method a generated target leaves out (`skip`, `only`) is not configured for that target:
 *   `ReadmeExample/EndpointNotConfigured` (Error) naming the target, and the example is left out.
 * - A finding about a key the example does not write (`params`) is located at the example itself.
 * - Whether a slot fits what the README does with it (a `pagination` or `streaming` slot's method,
 *   the `file_uploads` file, a slot key the README needs) is `ReadmeExampleFitService`'s, which
 *   reports every finding.
 */
export class ReadmeExampleService {
  /**
   * @param readmeReadOnlyService - takes the read-only fields out of an example's params.
   * @param readmeExampleFitService - checks each slot fits its README section, and reports every
   *   finding at its config key.
   * @param responsePropertyService - checks each `response_property` against its method's response.
   */
  constructor(
    private readonly readmeReadOnlyService: ReadmeReadOnlyService,
    private readonly readmeExampleFitService: ReadmeExampleFitService,
    private readonly responsePropertyService: ResponsePropertyService,
  ) {}

  /**
   * Resolves every README example slot the config sets.
   *
   * @param source - the methods the examples may call and the models their parameters use.
   * @param context - the config and the collector.
   * @param generatedTargets - the targets generated, each of which must write the method.
   * @returns the examples that fit, `default` first, then the schema's slot order, then the Python
   *   `raw_streaming_response` override.
   */
  resolveReadmeExamples(
    source: IReadmeExampleSource,
    context: IModelDeclarationContext,
    generatedTargets: readonly string[],
  ): IReadmeExampleModel[] {
    const requests = context.config.readme?.example_requests;
    const scope: IReadmeExampleScope = { ...source, context, generatedTargets };
    this.readmeExampleFitService.reportMissingSnippets(requests, scope);
    this.responsePropertyService.reportUnknownDocsProperties(source, context);
    if (requests === undefined) {
      return [];
    }
    return readmeExampleNames.flatMap((slot) => {
      const slotConfig = findReadmeExampleConfig(requests, slot);
      const example =
        slotConfig === undefined
          ? null
          : this.resolveSlot(slot, { ...requests.default, ...slotConfig }, scope);
      return example === null ? [] : [example];
    });
  }

  /**
   * Resolves one slot, written over `default`'s keys, to the method it calls.
   *
   * @param slot - the slot's name.
   * @param request - the slot's keys over `default`'s.
   * @param scope - the methods it may call and where it reports.
   * @returns the example, or `null` when it does not fit the SDK, which is reported.
   */
  private resolveSlot(
    slot: ReadmeExampleName,
    request: IReadmeExampleSlotConfig,
    scope: IReadmeExampleScope,
  ): IReadmeExampleModel | null {
    const { endpoint } = request;
    const target = endpoint === undefined ? null : this.findEndpointTarget(endpoint, scope);
    if (endpoint === undefined || target === null) {
      this.reportUnresolvedEndpoint(slot, endpoint, scope.context);
      return null;
    }
    if (this.reportLeftOutTargets(slot, endpoint, target, scope)) {
      return null;
    }
    const fit = this.readmeExampleFitService;
    fit.reportSlotFit(slot, target, scope);
    const fileParam = fit.resolveFileParam(slot, request, target.method, scope);
    const params = this.dropReadOnlyFields(
      slot,
      this.keepKnownParams(slot, request, target.method, scope),
      target,
      scope,
    );
    // A value the README writes itself counts as given; it is never rendered from here. The
    // resolved file_param replaces the written one, which may name no file parameter.
    const suppliedNames = fit.listSuppliedParams(slot, target.method, fileParam);
    const givenParams: IJsonObject = {
      ...params,
      ...Object.fromEntries(suppliedNames.map((name): [string, null] => [name, null])),
    };
    return this.hasEveryNeededParam(slot, givenParams, target.method, scope.context)
      ? {
          ...this.toExampleModel(slot, request, target, {
            params,
            responseProperty: this.responsePropertyService.resolveResponseProperty(
              slot,
              request,
              target.method,
              scope,
            ),
          }),
          fileParam,
        }
      : null;
  }

  /**
   * Takes the read-only fields of a model used on both sides of the wire out of the example's
   * params, reporting each as `ReadmeExample/UnknownProperty` (Note), because a read-only field
   * is not something a caller sends (the shared request type only makes it optional until Task 110).
   */
  private dropReadOnlyFields(
    slot: ReadmeExampleName,
    params: IJsonObject,
    target: IReadmeExampleTarget,
    scope: IReadmeExampleScope,
  ): IJsonObject {
    const outcome = this.readmeReadOnlyService.stripReadOnlyFields(
      target.method,
      params,
      scope.models,
    );
    for (const { path, modelName } of outcome.dropped) {
      this.readmeExampleFitService.report(
        scope.context,
        'ReadmeExample/UnknownProperty',
        [slot, 'params', ...path],
        {
          severity: DiagnosticSeverity.note,
          message: `The README example passes ${path.join('.')}, which ${modelName} marks read-only, so it is left out of the call: a caller does not send it.`,
          fix: `Remove ${path.join('.')} from the example's params.`,
          target: null,
        },
      );
    }
    return outcome.params;
  }

  /** Builds the example a slot resolves to: the method it calls, the kept params and the slot's own keys. */
  private toExampleModel(
    slot: ReadmeExampleName,
    request: IReadmeExampleSlotConfig,
    target: IReadmeExampleTarget,
    resolved: Pick<IReadmeExampleModel, 'params' | 'responseProperty'>,
  ): IReadmeExampleModel {
    return {
      name: slot,
      resourcePath: target.resourcePath,
      methodName: target.method.name,
      ...resolved,
      assignTo: request.assign_to ?? null,
      fileParam: request.file_param ?? null,
      filePath: request.file_path ?? null,
      exampleProperties: request.example_properties ?? null,
    };
  }

  /** Finds the method an endpoint is bound to: under the resources, then the client's own. */
  private findEndpointTarget(
    endpoint: string,
    scope: IReadmeExampleScope,
  ): IReadmeExampleTarget | null {
    const endpointKey = this.toEndpointKey(endpoint);
    return (
      this.findTarget(endpointKey, scope.resources, []) ??
      this.matchMethod(endpointKey, scope.clientMethods, [])
    );
  }

  /**
   * Reports a slot whose endpoint is missing, because neither it nor `default` writes one, or is
   * bound to no configured method.
   *
   * @param endpoint - the slot's endpoint, or `undefined` when it has none.
   */
  private reportUnresolvedEndpoint(
    slot: ReadmeExampleName,
    endpoint: string | undefined,
    context: IModelDeclarationContext,
  ): void {
    this.readmeExampleFitService.report(
      context,
      'ReadmeExample/EndpointNotConfigured',
      [slot, 'endpoint'],
      {
        severity: DiagnosticSeverity.error,
        message:
          endpoint === undefined
            ? `The README example '${slot}' has no endpoint and inherits none from default, so the README has no example call.`
            : `The README example endpoint '${endpoint}' is not a configured method, so the README has no example call.`,
        fix: "Write it as '<verb> <path>' exactly as a method under resources binds it.",
        target: null,
      },
    );
  }

  /**
   * Writes an example's endpoint as `"<lowercase verb> <path>"`, the spelling a method's verb and
   * path make; a malformed one matches no method.
   */
  private toEndpointKey(endpoint: string): string {
    const [, verb = '', path = ''] = endpointPattern.exec(endpoint.trim()) ?? [];
    return `${verb.toLowerCase()} ${path}`;
  }

  /**
   * Finds the method an endpoint is bound to, depth first through the resources: each resource's
   * own methods before its sub-resources'.
   *
   * @param endpointKey - the endpoint as `"<lowercase verb> <path>"`.
   */
  private findTarget(
    endpointKey: string,
    resources: readonly IResourceModel[],
    parentPath: readonly string[],
  ): IReadmeExampleTarget | null {
    for (const resource of resources) {
      const resourcePath = [...parentPath, resource.name];
      const found =
        this.matchMethod(endpointKey, resource.methods, resourcePath) ??
        this.findTarget(endpointKey, resource.subresources, resourcePath);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  /** Finds the method among siblings bound to an endpoint, the method before its aliases. */
  private matchMethod(
    endpointKey: string,
    methods: readonly IMethodModel[],
    resourcePath: readonly string[],
  ): IReadmeExampleTarget | null {
    const matches = methods.filter(
      ({ httpMethod, path }) => `${httpMethod.toString()} ${path}` === endpointKey,
    );
    const method = matches.find(({ aliasOf }) => aliasOf === null) ?? matches.at(0);
    return method === undefined ? null : { resourcePath, method };
  }

  /**
   * Reports each generated target that leaves the example's method out, for which the endpoint is
   * not a configured method (UNCONFIRMED, D38; ruling M71).
   *
   * @returns whether any does, so the example is left out.
   */
  private reportLeftOutTargets(
    slot: ReadmeExampleName,
    endpoint: string,
    target: IReadmeExampleTarget,
    scope: IReadmeExampleScope,
  ): boolean {
    const callee = [...target.resourcePath, target.method.name].join('.');
    const leftOut = scope.generatedTargets.filter((generated) =>
      target.method.excludedTargets.includes(generated),
    );
    for (const generated of leftOut) {
      this.readmeExampleFitService.report(
        scope.context,
        'ReadmeExample/EndpointNotConfigured',
        [slot, 'endpoint'],
        {
          severity: DiagnosticSeverity.error,
          message: `The README example endpoint '${endpoint}' calls ${callee}, which ${generated} leaves out (skip or only), so its README has no example call.`,
          fix: `Name an endpoint ${generated} writes, or stop leaving ${callee} out of ${generated}.`,
          target: generated,
        },
      );
    }
    return leftOut.length > 0;
  }

  /**
   * Keeps the params the method takes, reporting each other one. A body that spreads into its
   * variants (`IMethodModel.isBodySpread`) is taken as its variants' fields
   * (`listSpreadBodyFieldNames`), not as the body field, which the spread params type has no key for;
   * one that composes declared models takes their fields too (`listComposedBodyFieldNames`).
   */
  private keepKnownParams(
    slot: ReadmeExampleName,
    request: IReadmeExampleSlotConfig,
    method: IMethodModel,
    { context, models }: IReadmeExampleScope,
  ): IJsonObject {
    const known = new Set([
      ...method.parameters
        .filter(
          (parameter) =>
            (isParamsField(parameter) || isPositionalArgument(parameter)) &&
            !isSpreadBody(method, parameter),
        )
        .map(({ wireName }) => wireName),
      ...listSpreadBodyFieldNames(method),
      ...listComposedBodyFieldNames(method, models),
    ]);
    const filled = new Set(
      method.parameters.filter(isParameterFilledBySdk).map(({ wireName }) => wireName),
    );
    const entries = Object.entries(request.params ?? {});
    for (const [name] of entries.filter(([candidate]) => !known.has(candidate))) {
      const isFilled = filled.has(name);
      const reason = isFilled
        ? `which the SDK fills in itself (x-stainless-const) and the caller does not pass`
        : `which is not a parameter of ${method.name}`;
      this.readmeExampleFitService.report(
        context,
        'ReadmeExample/UnknownProperty',
        [slot, 'params', name],
        {
          severity: DiagnosticSeverity.note,
          message: `The README example passes ${name}, ${reason}, so it is left out of the call.`,
          fix: isFilled
            ? `Remove ${name}; the SDK sends it.`
            : `Remove ${name}, or name a parameter of ${method.name}.`,
          target: null,
        },
      );
    }
    return Object.fromEntries(entries.filter(([name]) => known.has(name)));
  }

  /**
   * Whether the example gives every param the signature needs a value, reporting each it does not:
   * each positional argument, and each params field the signature requires, soft-required ones
   * included. A constant the SDK fills in is neither, nor is a body spread into its variants, whose
   * fields the example gives instead (which variant they fit is the example author's to choose).
   */
  private hasEveryNeededParam(
    slot: ReadmeExampleName,
    params: IJsonObject,
    method: IMethodModel,
    context: IModelDeclarationContext,
  ): boolean {
    const missing = method.parameters.filter(
      (parameter) =>
        !isSpreadBody(method, parameter) &&
        (isPositionalArgument(parameter) ||
          (isParamsField(parameter) && isParameterRequiredInSignature(parameter))) &&
        params[parameter.wireName] === undefined,
    );
    for (const { wireName } of missing) {
      this.readmeExampleFitService.report(context, 'ReadmeExample/MissingParam', [slot, 'params'], {
        severity: DiagnosticSeverity.note,
        message: `The README example gives no ${wireName}, which ${method.name} requires, so the README has no example call.`,
        fix: `Add ${wireName} to the example's params.`,
        target: null,
      });
    }
    return missing.length === 0;
  }
}
