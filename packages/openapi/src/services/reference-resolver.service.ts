import type { JsonValue } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnosticLocation,
} from '@stainlex/diagnostics';
import type { Ajv, ValidateFunction } from 'ajv';

import {
  extensibleNodeKeys,
  literalValueKeys,
  namedNodeKeys,
} from '../constants/reference-scan-keys.constant.js';
import type { IOpenApiParameter } from '../interfaces/i-openapi-parameter.js';
import type { IOpenApiRequestBody } from '../interfaces/i-openapi-request-body.js';
import type { IOpenApiResponse } from '../interfaces/i-openapi-response.js';
import type { IOpenApiSchema } from '../interfaces/i-openapi-schema.js';
import type { IOpenApiSecurityScheme } from '../interfaces/i-openapi-security-scheme.js';
import type { ISpecDocument } from '../interfaces/i-spec-document.js';
import {
  openApiParameterObjectSchema,
  openApiRequestBodyObjectSchema,
  openApiResponseObjectSchema,
  openApiSecuritySchemeObjectSchema,
  openApiSchemaObjectSchema,
} from '../schemas/openapi-document.schema.js';
import type { SpecDiagnosticService } from './spec-diagnostic.service.js';
import type { SpecPointerService } from './spec-pointer.service.js';

/**
 * Tells whether a keyword's value is the author's data, in which a `$ref` is no reference.
 *
 * @param key - the keyword.
 * @param value - its value.
 * @returns `true` for {@link literalValueKeys}, an extension, and a 3.1 schema's list of examples.
 */
function isLiteralValue(key: string, value: unknown): boolean {
  return (
    literalValueKeys.has(key) ||
    key.startsWith('x-') ||
    (key === 'examples' && Array.isArray(value))
  );
}

/**
 * Tells whether to look for references below a node: an object or a list, but not a schema with its
 * own `$id`, because a `#/…` reference below it starts at that schema, not at the spec.
 */
function isSearched(node: unknown): node is object {
  return (
    typeof node === 'object' && node !== null && !('$id' in node && typeof node.$id === 'string')
  );
}

/** Keeps the `$ref` of a link and leaves out the rest, which holds the data the link sends. */
function pickLinkReference(link: unknown): unknown {
  return typeof link === 'object' && link !== null && '$ref' in link ? { $ref: link.$ref } : null;
}

/**
 * Picks the part of a node's child that can hold references.
 *
 * @param mapKey - the key the node is the value of, when its own keys are names; else `null`.
 * @param key - the child's key.
 * @param child - the child.
 * @returns the child, the `$ref` alone of a link, or `null` for the author's data.
 */
function pickSearchedPart(mapKey: string | null, key: string, child: unknown): unknown {
  if (mapKey === null) {
    return isLiteralValue(key, child) ? null : child;
  }
  if (mapKey === 'links') {
    return pickLinkReference(child);
  }
  return extensibleNodeKeys.has(mapKey) && key.startsWith('x-') ? null : child;
}

/**
 * Resolves a `$ref` inside the spec, and reports one it cannot resolve.
 *
 * @remarks
 * Relative file and remote (`http(s)://`) references are bundled into the spec when it loads, so
 * the ones left are those the load could not follow and has already reported, as
 * `OAS/ReferenceNotFound` or `Schema/ExternalReference`; they are not reported again (D35).
 */
export class ReferenceResolverService {
  /** The not-found messages already reported to each run's collector. */
  private readonly reportedMessagesByRun = new WeakMap<DiagnosticCollector, Set<string>>();

  private readonly validateSchema: ValidateFunction<IOpenApiSchema>;
  private readonly validateParameter: ValidateFunction<IOpenApiParameter>;
  private readonly validateRequestBody: ValidateFunction<IOpenApiRequestBody>;
  private readonly validateResponse: ValidateFunction<IOpenApiResponse>;
  private readonly validateSecurityScheme: ValidateFunction<IOpenApiSecurityScheme>;

  /**
   * @param ajv - the shared Ajv instance. It must allow union types.
   * @param specPointerService - parses JSON pointers and locates nodes.
   * @param specDiagnosticService - records the findings.
   */
  constructor(
    ajv: Ajv,
    private readonly specPointerService: SpecPointerService,
    private readonly specDiagnosticService: SpecDiagnosticService,
  ) {
    this.validateSchema = ajv.compile<IOpenApiSchema>(openApiSchemaObjectSchema);
    this.validateParameter = ajv.compile<IOpenApiParameter>(openApiParameterObjectSchema);
    this.validateRequestBody = ajv.compile<IOpenApiRequestBody>(openApiRequestBodyObjectSchema);
    this.validateResponse = ajv.compile<IOpenApiResponse>(openApiResponseObjectSchema);
    this.validateSecurityScheme = ajv.compile<IOpenApiSecurityScheme>(
      openApiSecuritySchemeObjectSchema,
    );
  }

  /**
   * Looks a reference up in the spec.
   *
   * @param spec - the spec the reference appears in.
   * @param reference - the `$ref` value, for example `#/components/schemas/Account`.
   * @param collector - receives `OAS/ReferenceNotFound` when the reference does not resolve.
   * @returns the schema the reference points at, or `null` when it points at nothing, at something
   *   that is not a schema, or at another document. A file or remote reference left in the spec
   *   is `null` with no finding, because loading reported it at its `$ref`.
   * @remarks
   * One hop only. A schema that refers to itself (`Node.next` is a `Node`) resolves to the schema
   * and its own `$ref` stays a string, so a cycle is a graph edge and the lookup never recurses
   * (F1). The finding is placed at the first `$ref` in the spec whose value is `reference`, because
   * the reference alone does not say which use it came from, and in the file that `$ref` was read
   * from.
   */
  resolve(
    spec: ISpecDocument,
    reference: string,
    collector: DiagnosticCollector,
  ): IOpenApiSchema | null {
    return this.resolveAs(spec, reference, this.validateSchema, collector);
  }

  /**
   * Looks a reference up in the spec as a parameter: the target may be anywhere in the spec, for
   * example `#/paths/~1a/get/parameters/0` (F1).
   *
   * @param spec - the spec the reference appears in.
   * @param reference - the `$ref` value.
   * @param collector - receives `OAS/ReferenceNotFound` when the reference does not resolve.
   * @returns the parameter the reference points at, or `null` as `resolve` explains. One hop only.
   */
  resolveParameter(
    spec: ISpecDocument,
    reference: string,
    collector: DiagnosticCollector,
  ): IOpenApiParameter | null {
    return this.resolveAs(spec, reference, this.validateParameter, collector);
  }

  /**
   * Looks a reference up in the spec as a request body, wherever in the spec it points (F1).
   *
   * @param spec - the spec the reference appears in.
   * @param reference - the `$ref` value.
   * @param collector - receives `OAS/ReferenceNotFound` when the reference does not resolve.
   * @returns the request body the reference points at, or `null` as `resolve` explains.
   */
  resolveRequestBody(
    spec: ISpecDocument,
    reference: string,
    collector: DiagnosticCollector,
  ): IOpenApiRequestBody | null {
    return this.resolveAs(spec, reference, this.validateRequestBody, collector);
  }

  /**
   * Looks a reference up in the spec as a response, wherever in the spec it points (F1).
   *
   * @param spec - the spec the reference appears in.
   * @param reference - the `$ref` value.
   * @param collector - receives `OAS/ReferenceNotFound` when the reference does not resolve.
   * @returns the response the reference points at, or `null` as `resolve` explains.
   */
  resolveResponse(
    spec: ISpecDocument,
    reference: string,
    collector: DiagnosticCollector,
  ): IOpenApiResponse | null {
    return this.resolveAs(spec, reference, this.validateResponse, collector);
  }

  /**
   * Reports every reference inside the spec that points at nothing and that no lookup has reported:
   * nothing generated reads it, so it is a Warning and the build carries on (D240).
   *
   * @param spec - the loaded spec.
   * @param collector - holds what the lookups reported, and receives one `OAS/ReferenceNotFound`
   *   Warning per broken reference, at the first `$ref` that has it.
   * @returns the references reported here, as the spec writes them, for the mock spec to leave out. One
   *   a lookup has reported is not among them, because something generated reads it.
   * @remarks
   * Run it after the SDK model is built, when every reference a method uses has been looked up.
   * Only a JSON pointer (`#/…`) is checked. An example, a default, an enum, a constant, an `x-`
   * extension and what a link sends hold data, so a `$ref` inside one is not a reference. Nothing
   * below a schema with its own `$id` is checked.
   */
  reportUnusedBrokenReferences(
    spec: ISpecDocument,
    collector: DiagnosticCollector,
  ): readonly string[] {
    const unusedReferences: string[] = [];
    const references: Array<[string, string]> = [];
    this.collectReferences(spec.bundledDocument, '', null, references);
    // Reversed, so a reference written several times keeps its first pointer.
    for (const [reference, jsonPointer] of new Map(references.reverse())) {
      const segments = reference.startsWith('#/') ? this.parseFragment(reference.slice(1)) : null;
      if (segments !== null && this.walk(spec.bundledDocument, segments) === null) {
        const isNewlyReported = this.reportNotFound(
          collector,
          this.specPointerService.locateNode(spec.positions, jsonPointer),
          reference,
          DiagnosticSeverity.warning,
        );
        unusedReferences.push(...(isNewlyReported ? [reference] : []));
      }
    }
    return unusedReferences;
  }

  /**
   * Collects every reference below a node with the pointer of its `$ref`, in document order.
   *
   * @param node - the node to search.
   * @param jsonPointer - its pointer.
   * @param mapKey - the key the node is the value of, when the node's own keys are names the author
   *   chose; `null` when they are keywords.
   * @param references - receives each reference and its pointer.
   */
  private collectReferences(
    node: unknown,
    jsonPointer: string,
    mapKey: string | null,
    references: Array<[string, string]>,
  ): void {
    if (!isSearched(node)) {
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      const childPointer = this.specPointerService.childOf(jsonPointer, key);
      if (key === '$ref' && typeof child === 'string') {
        references.push([child, childPointer]);
      } else {
        const childMapKey = mapKey === null && namedNodeKeys.has(key) ? key : null;
        const searchedPart = pickSearchedPart(mapKey, key, child);
        this.collectReferences(searchedPart, childPointer, childMapKey, references);
      }
    }
  }

  /**
   * Records a reference that does not resolve, once per run however many `$ref`s have it.
   *
   * @returns whether this call recorded it; `false` when an earlier one had.
   */
  private reportNotFound(
    collector: DiagnosticCollector,
    location: IDiagnosticLocation,
    reference: string,
    severity: DiagnosticSeverity.error | DiagnosticSeverity.warning,
  ): boolean {
    const message = `The reference '${reference}' points at nothing, or at the wrong kind of node, in this spec.`;
    const reportedMessages = this.reportedMessagesByRun.get(collector) ?? new Set<string>();
    this.reportedMessagesByRun.set(collector, reportedMessages);
    if (reportedMessages.has(message)) {
      return false;
    }
    reportedMessages.add(message);
    this.specDiagnosticService.reportReferenceNotFound(collector, location, message, severity);
    return true;
  }

  /**
   * Looks a reference up as the node `validate` accepts, and reports it when it points at nothing
   * or at a node of another kind.
   */
  private resolveAs<TNode>(
    spec: ISpecDocument,
    reference: string,
    validate: ValidateFunction<TNode>,
    collector: DiagnosticCollector,
  ): TNode | null {
    if (!reference.startsWith('#')) {
      return null;
    }
    const target = this.lookUpAs(spec, reference, validate);
    if (target === null) {
      this.reportNotFound(
        collector,
        this.specPointerService.locateNode(spec.positions, this.locateReference(spec, reference)),
        reference,
        DiagnosticSeverity.error,
      );
    }
    return target;
  }

  /**
   * Reads a value as a schema object, checked as a reference target is: the check an
   * `x-stainless-override-schema` value must pass before it replaces a schema (F8).
   *
   * @param value - the value, untrusted.
   * @returns the value, typed, when it is a schema object whose nested schemas are well formed;
   *   otherwise `null`.
   */
  toSchema(value: JsonValue): IOpenApiSchema | null {
    return this.validateSchema(value) ? value : null;
  }

  /**
   * Looks a reference up in the spec without reporting anything: for a second read of a reference
   * that `resolve` has already reported, or will, when it dangles.
   *
   * @param spec - the spec the reference appears in.
   * @param reference - the `$ref` value, for example `#/components/schemas/Account`.
   * @returns the schema the reference points at, or `null` when it points at nothing, at something
   *   that is not a schema, or at another document. One hop only, as `resolve`.
   */
  lookUp(spec: ISpecDocument, reference: string): IOpenApiSchema | null {
    return this.lookUpAs(spec, reference, this.validateSchema);
  }

  /**
   * Looks a reference up in the spec as a security scheme without reporting anything: the caller
   * reports a scheme it cannot use (F11).
   *
   * @param spec - the spec the reference appears in.
   * @param reference - the `$ref` value, for example `#/components/securitySchemes/Bearer`.
   * @returns the scheme the reference points at, which may itself be a bare `$ref` (a hop in a
   *   chain), or `null` when it points at nothing, at the wrong kind of node, or at another
   *   document. One hop only, as `resolve`.
   */
  lookUpSecurityScheme(spec: ISpecDocument, reference: string): IOpenApiSecurityScheme | null {
    return this.lookUpAs(spec, reference, this.validateSecurityScheme);
  }

  /**
   * Looks a local reference up as the node `validate` accepts, reporting nothing.
   */
  private lookUpAs<TNode>(
    spec: ISpecDocument,
    reference: string,
    validate: ValidateFunction<TNode>,
  ): TNode | null {
    if (!reference.startsWith('#')) {
      return null;
    }
    const segments = this.parseFragment(reference.slice(1));
    if (segments === null) {
      return null;
    }
    const target = this.walk(spec.document, segments);
    return validate(target) ? target : null;
  }

  /**
   * Percent-decodes a URI fragment and splits it as a JSON pointer.
   */
  private parseFragment(fragment: string): readonly string[] | null {
    try {
      return this.specPointerService.parse(decodeURIComponent(fragment));
    } catch {
      return null;
    }
  }

  /**
   * Follows segments from a node. Only a node's own keys are followed, so a segment such as
   * `constructor` or `__proto__` finds nothing.
   */
  private walk(root: unknown, segments: readonly string[]): unknown {
    let node = root;
    for (const segment of segments) {
      if (typeof node !== 'object' || node === null || !Object.hasOwn(node, segment)) {
        return null;
      }
      node = Reflect.get(node, segment);
    }
    return node;
  }

  /**
   * Finds the pointer of the first `$ref` key whose value is the reference, or the root's.
   */
  private locateReference(spec: ISpecDocument, reference: string): string {
    const segments = this.findReferenceSegments(spec.document, reference, []);
    return segments === null ? '' : this.specPointerService.format(segments);
  }

  private findReferenceSegments(
    node: unknown,
    reference: string,
    segments: readonly string[],
  ): readonly string[] | null {
    if (typeof node !== 'object' || node === null) {
      return null;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === '$ref' && child === reference) {
        return [...segments, key];
      }
      const found = this.findReferenceSegments(child, reference, [...segments, key]);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }
}
