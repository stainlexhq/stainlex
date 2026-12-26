import type {
  IOpenApiOperation,
  IOpenApiParameter,
  IOpenApiPathItem,
  IOpenApiRequestBody,
  IOpenApiResponse,
  ReferenceResolverService,
  SpecPointerService,
} from '@stainlex/openapi';

import { listJsonEncodedParts } from '../constants/media-type-encoding.constant.js';
import { findSuccessStatus, isJsonMediaType } from '../constants/openapi.constant.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IEndpointBody } from '../interfaces/i-endpoint-body.js';
import type { IEndpointResponse } from '../interfaces/i-endpoint-response.js';
import type { IEndpointResolution } from '../interfaces/i-endpoint-resolution.js';
import type { IEndpointShapeContext } from '../interfaces/i-endpoint-shape-context.js';
import type { IResolvedSpecNode } from '../interfaces/i-resolved-spec-node.js';
import type { MediaTypeChoiceService } from './media-type-choice.service.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';

/** The key of an operation's request body, which is also its pointer segment. */
const requestBodyKey = 'requestBody';

/**
 * Reads the parts of an endpoint a method is built from, its parameters, request body and success
 * response, through any local `$ref` the loader resolved: into `components`, into `paths` or into a
 * nested node (ruling S6, F1). `EndpointShapeReportService` reports the parts the SDK model drops or
 * cannot type.
 */
export class EndpointShapeService {
  /**
   * @param specPointerService - writes and reads the pointer of each part.
   * @param referenceResolverService - follows each `$ref`, and reports one that points at nothing.
   * @param schemaDiagnosticService - reports a `$ref` loop.
   * @param mediaTypeChoiceService - lists each body's media types and chooses the one it travels as
   *   (MB-5).
   */
  constructor(
    private readonly specPointerService: SpecPointerService,
    private readonly referenceResolverService: ReferenceResolverService,
    private readonly schemaDiagnosticService: SchemaDiagnosticService,
    private readonly mediaTypeChoiceService: MediaTypeChoiceService,
  ) {}

  /**
   * Reads one operation's parameters, request body and success response.
   *
   * @param pathItem - the operation's path item, whose parameters it inherits.
   * @param operation - the operation.
   * @param operationSegments - the operation's pointer segments, `['paths', path, verb]`.
   * @param context - the spec a `$ref` is followed in and the collector that receives each `$ref`
   *   that points at nothing (`OAS/ReferenceNotFound`) and each loop (`Schema/DirectlyReferencesSelf`
   *   or `Schema/RecursiveMustBeModel`); a part whose `$ref` cannot be followed is left out. Its
   *   generated targets are those each body's media type must serve (MB-5).
   * @returns the parts, each with the pointer of the node it is.
   */
  resolveParts(
    pathItem: IOpenApiPathItem,
    operation: IOpenApiOperation,
    operationSegments: readonly string[],
    context: IEndpointShapeContext,
  ): Pick<IEndpoint, 'parameters' | 'requestBody' | 'successResponse'> {
    const resolution: IEndpointResolution = { operationSegments, context };
    return {
      parameters: this.mergeParameters(pathItem, operation, resolution),
      requestBody: this.resolveRequestBody(operation, resolution),
      successResponse: this.resolveSuccessResponse(operation, resolution),
    };
  }

  /**
   * Reads responses an operation declares besides its success (M20 task 1573).
   *
   * @param operation - the operation.
   * @param statuses - the keys of the responses to read.
   * @param operationPointer - the operation's JSON pointer.
   * @param context - the spec, and the collector that receives each `$ref` that points at nothing or loops.
   * @returns the responses, in the order of the statuses; one whose `$ref` cannot be followed is left out.
   */
  resolveResponses(
    operation: IOpenApiOperation,
    statuses: readonly string[],
    operationPointer: string,
    context: IEndpointShapeContext,
  ): IEndpointResponse[] {
    const operationSegments = this.specPointerService.parse(operationPointer) ?? [];
    const resolution: IEndpointResolution = { operationSegments, context };
    return statuses.flatMap((status) => {
      const resolved = this.resolveResponse(operation, status, resolution);
      return resolved === null
        ? []
        : [
            {
              description: resolved.node.description,
              body: this.toBody(status, resolved, false, resolution),
            },
          ];
    });
  }

  /**
   * Merges the path item's parameters with the operation's, as OpenAPI specifies: an operation
   * parameter replaces the path item's of the same name and `in`, in place. Each `$ref` is followed
   * first, so a shared parameter merges by its own name (ruling S6); one that cannot be followed
   * is reported and left out. A parameter with no `name` or no `in` replaces nothing,
   * so each is reported on its own.
   */
  private mergeParameters(
    pathItem: IOpenApiPathItem,
    operation: IOpenApiOperation,
    resolution: IEndpointResolution,
  ): Array<IResolvedSpecNode<IOpenApiParameter>> {
    const { operationSegments } = resolution;
    const pathItemSegments = [...operationSegments.slice(0, -1), 'parameters'];
    const merged = this.resolveParameters(pathItem.parameters, pathItemSegments, resolution);
    const operationParameters = this.resolveParameters(
      operation.parameters,
      [...operationSegments, 'parameters'],
      resolution,
    );
    for (const entry of operationParameters) {
      const { name, in: location } = entry.node;
      const index =
        name === undefined || location === undefined
          ? -1
          : merged.findIndex(({ node }) => node.name === name && node.in === location);
      if (index === -1) {
        merged.push(entry);
      } else {
        merged[index] = entry;
      }
    }
    return merged;
  }

  /** Follows each parameter of one list to the parameter itself, in list order. */
  private resolveParameters(
    parameters: readonly IOpenApiParameter[] | undefined,
    listSegments: readonly string[],
    resolution: IEndpointResolution,
  ): Array<IResolvedSpecNode<IOpenApiParameter>> {
    return (parameters ?? []).flatMap((parameter, index) => {
      const resolved = this.followReference(
        {
          node: parameter,
          specPointer: this.specPointerService.format([...listSegments, String(index)]),
        },
        (reference) =>
          this.referenceResolverService.resolveParameter(
            resolution.context.spec,
            reference,
            resolution.context.collector,
          ),
        resolution,
      );
      return resolved === null ? [] : [resolved];
    });
  }

  /** Follows the operation's request body to the body itself. */
  private resolveRequestBody(
    operation: IOpenApiOperation,
    resolution: IEndpointResolution,
  ): IEndpointBody | null {
    const { requestBody } = operation;
    const resolved =
      requestBody === undefined
        ? null
        : this.followReference(
            {
              node: requestBody,
              specPointer: this.specPointerService.format([
                ...resolution.operationSegments,
                requestBodyKey,
              ]),
            },
            (reference) =>
              this.referenceResolverService.resolveRequestBody(
                resolution.context.spec,
                reference,
                resolution.context.collector,
              ),
            resolution,
          );
    return resolved === null
      ? null
      : this.toBody(requestBodyKey, resolved, resolved.node.required === true, resolution);
  }

  /**
   * Follows the operation's success response, the lowest `2xx` status or the `2XX` range in
   * code-unit order, to the response itself.
   */
  private resolveSuccessResponse(
    operation: IOpenApiOperation,
    resolution: IEndpointResolution,
  ): IEndpointBody | null {
    const status = findSuccessStatus(Object.keys(operation.responses ?? {}));
    const resolved =
      status === undefined ? null : this.resolveResponse(operation, status, resolution);
    return resolved === null || status === undefined
      ? null
      : this.toBody(status, resolved, false, resolution);
  }

  /** Follows the response of one status to the response itself. */
  private resolveResponse(
    operation: IOpenApiOperation,
    status: string,
    resolution: IEndpointResolution,
  ): IResolvedSpecNode<IOpenApiResponse> | null {
    const node = operation.responses?.[status];
    if (node === undefined) {
      return null;
    }
    const { operationSegments, context } = resolution;
    return this.followReference(
      {
        node,
        specPointer: this.specPointerService.format([...operationSegments, 'responses', status]),
      },
      (reference) =>
        this.referenceResolverService.resolveResponse(context.spec, reference, context.collector),
      resolution,
    );
  }

  /**
   * Describes a request body or a response, listing its media types and choosing the one it
   * travels as, among those every generated target may use (`MediaTypeChoiceService`, MB-5).
   */
  private toBody(
    key: string,
    resolved: IResolvedSpecNode<IOpenApiRequestBody | IOpenApiResponse>,
    isRequired: boolean,
    resolution: IEndpointResolution,
  ): IEndpointBody {
    const content = resolved.node.content ?? null;
    const mediaTypes = this.mediaTypeChoiceService.listMediaTypes(content);
    const mediaType = this.mediaTypeChoiceService.chooseMediaType(
      mediaTypes,
      resolution.context.generatedTargets,
    );
    const isJson = isJsonMediaType(mediaType);
    const schema = content?.[mediaType]?.schema ?? null;
    return {
      key,
      content,
      mediaTypes,
      mediaType: mediaType === '' ? null : mediaType,
      isJson,
      jsonEncodedParts: listJsonEncodedParts(content, mediaType),
      jsonSchema: isJson ? schema : null,
      schema,
      schemaLocation: this.locateSchema(resolved.specPointer, mediaType),
      isRequired,
      specPointer: resolved.specPointer,
    };
  }

  /** The pointer segments of the schema under one media type of a body. */
  private locateSchema(bodyPointer: string, mediaType: string): string[] {
    return [...(this.specPointerService.parse(bodyPointer) ?? []), 'content', mediaType, 'schema'];
  }

  /**
   * Follows a node's `$ref` chain to the node it ends at.
   *
   * @param start - the node as written, with its own pointer.
   * @param resolve - looks one `$ref` up as this kind of node, reporting one that points at nothing.
   * @param resolution - the spec and the collector, which receives each loop.
   * @returns the node a `$ref` chain ends at with that node's pointer, or the node itself with its
   *   own; `null`, after a finding, when a `$ref` points at nothing or the chain loops.
   */
  private followReference<TNode extends IOpenApiParameter | IOpenApiRequestBody | IOpenApiResponse>(
    start: IResolvedSpecNode<TNode>,
    resolve: (reference: string) => TNode | null,
    resolution: IEndpointResolution,
  ): IResolvedSpecNode<TNode> | null {
    const followedReferences: string[] = [];
    let resolved = start;
    for (let reference = start.node.$ref; reference !== undefined; reference = resolved.node.$ref) {
      if (followedReferences.includes(reference)) {
        const isDirect = reference === followedReferences.at(-1);
        this.schemaDiagnosticService.reportLoop(resolution.context, reference, isDirect);
        return null;
      }
      const target = this.resolveOnce(reference, resolve, resolution);
      if (target === null) {
        return null;
      }
      followedReferences.push(reference);
      resolved = { node: target, specPointer: this.toDecodedPointer(reference) };
    }
    return resolved;
  }

  /**
   * Looks one `$ref` up, reporting it once per build however many operations use it.
   *
   * @returns the node, or `null` when the `$ref` points at nothing or at a node of another kind.
   */
  private resolveOnce<TNode>(
    reference: string,
    resolve: (reference: string) => TNode | null,
    resolution: IEndpointResolution,
  ): TNode | null {
    const { reportedSchemaFindings } = resolution.context;
    const findingKey = `OAS/ReferenceNotFound ${reference}`;
    const target = reportedSchemaFindings.has(findingKey) ? null : resolve(reference);
    if (target === null) {
      reportedSchemaFindings.add(findingKey);
    }
    return target;
  }

  /**
   * Turns a local `$ref` into the JSON pointer of its target: the fragment percent-decoded, as the
   * lookup reads it, so a `$ref` into a templated path (`~1items~1%7Bid%7D`) locates its findings at
   * the key the spec has.
   */
  private toDecodedPointer(reference: string): string {
    const segments = this.specPointerService.parse(decodeURIComponent(reference.slice('#'.length)));
    return this.specPointerService.format(segments ?? []);
  }
}
