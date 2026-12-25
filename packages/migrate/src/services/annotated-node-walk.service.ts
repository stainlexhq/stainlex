import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { SpecPointerService } from '@stainlex/openapi';

import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IAnnotatedNode } from '../interfaces/i-annotated-node.js';

/** The operation keys of a Path Item, in the order OpenAPI lists them. */
const operationVerbs: readonly string[] = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
];

/**
 * Lists the spec objects a vendor annotation can sit on, once each, in one deterministic walk (M19
 * design §4.2), for `SpecAnnotationConversionService`.
 *
 * @remarks
 * - Order: the document, its servers, then each path in document order with its servers and
 *   parameters, each operation in OpenAPI's verb order with its parameters and servers, then the
 *   component parameters and schemas. Map keys come in the parsed document's order, which is the
 *   file's, so the same spec always gives the same list (P3).
 * - Schemas are the component schemas only. A rule that needs an inline schema adds its kind here
 *   (`AnnotationPlacement` remarks).
 */
export class AnnotatedNodeWalkService {
  /**
   * @param specPointerService - spells each node's JSON pointer.
   */
  public constructor(private readonly specPointerService: SpecPointerService) {}

  /**
   * Walks the spec.
   *
   * @param document - the spec's data.
   * @returns every object an annotation can sit on, in walk order.
   */
  public walk(document: IJsonObject): readonly IAnnotatedNode[] {
    const components = document.components;
    return [
      { placement: AnnotationPlacement.document, pointer: '', node: document, endpoint: null },
      ...this.listItems(document.servers, ['servers'], AnnotationPlacement.server),
      ...this.listPaths(document.paths),
      ...(isJsonObject(components)
        ? [
            ...this.listEntries(
              components.parameters,
              ['components', 'parameters'],
              AnnotationPlacement.parameter,
            ),
            ...this.listEntries(
              components.schemas,
              ['components', 'schemas'],
              AnnotationPlacement.schema,
            ),
          ]
        : []),
    ];
  }

  /** Each path's servers, parameters and operations. */
  private listPaths(paths: JsonValue | undefined): readonly IAnnotatedNode[] {
    if (!isJsonObject(paths)) {
      return [];
    }
    return Object.entries(paths).flatMap(([path, pathItem]) => {
      if (!isJsonObject(pathItem)) {
        return [];
      }
      const segments = ['paths', path];
      return [
        ...this.listItems(pathItem.servers, [...segments, 'servers'], AnnotationPlacement.server),
        ...this.listItems(
          pathItem.parameters,
          [...segments, 'parameters'],
          AnnotationPlacement.parameter,
        ),
        ...operationVerbs.flatMap((verb) =>
          this.listOperation(pathItem[verb], [...segments, verb], `${verb} ${path}`),
        ),
      ];
    });
  }

  /** One operation, then its parameters and servers. */
  private listOperation(
    operation: JsonValue | undefined,
    segments: readonly string[],
    endpoint: string,
  ): readonly IAnnotatedNode[] {
    if (!isJsonObject(operation)) {
      return [];
    }
    return [
      {
        placement: AnnotationPlacement.operation,
        pointer: this.specPointerService.format(segments),
        node: operation,
        endpoint,
      },
      ...this.listItems(
        operation.parameters,
        [...segments, 'parameters'],
        AnnotationPlacement.parameter,
      ),
      ...this.listItems(operation.servers, [...segments, 'servers'], AnnotationPlacement.server),
    ];
  }

  /** The objects of a list, such as `servers`. */
  private listItems(
    items: JsonValue | undefined,
    segments: readonly string[],
    placement: AnnotationPlacement,
  ): readonly IAnnotatedNode[] {
    if (!isJsonArray(items)) {
      return [];
    }
    return items.flatMap((item, index) =>
      isJsonObject(item) ? [this.toNode(item, [...segments, String(index)], placement)] : [],
    );
  }

  /** The objects of a map, such as `components.schemas`. */
  private listEntries(
    entries: JsonValue | undefined,
    segments: readonly string[],
    placement: AnnotationPlacement,
  ): readonly IAnnotatedNode[] {
    if (!isJsonObject(entries)) {
      return [];
    }
    return Object.entries(entries).flatMap(([name, entry]) =>
      isJsonObject(entry) ? [this.toNode(entry, [...segments, name], placement)] : [],
    );
  }

  /** A node that is not an operation. */
  private toNode(
    node: IJsonObject,
    segments: readonly string[],
    placement: AnnotationPlacement,
  ): IAnnotatedNode {
    return { placement, pointer: this.specPointerService.format(segments), node, endpoint: null };
  }
}
