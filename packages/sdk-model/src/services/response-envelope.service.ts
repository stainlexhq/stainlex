import type { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';
import type { IOpenApiSchema, OpenApiSchemaNode, SpecPointerService } from '@stainlex/openapi';

import { toQuietSchemaContext } from '../constants/quiet-schema-context.constant.js';
import { isObjectSchema } from '../constants/schema-shape.constant.js';
import { HttpMethod } from '../enums/http-method.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IEnvelopePart } from '../interfaces/i-envelope-part.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import type { IMethodBindingSource } from '../interfaces/i-method-binding-source.js';
import type { IResponseEnvelopeOutcome } from '../interfaces/i-response-envelope-outcome.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { TypeReferenceService } from './type-reference.service.js';

/** A response returned as it is, before its type is set. */
const responseAsItIs: IResponseEnvelopeOutcome = {
  responseType: null,
  responseEnvelopeType: null,
  responseEnvelopeProperty: null,
  isResponseEnvelopePropertyRequired: false,
  isResponseSchemaComponent: false,
};

/**
 * The type of a JSON success response with no schema: `unknown`, which
 * `EndpointShapeReportService.reportSpecShapes` reports as `Schema/TypeMissing` (P12).
 */
const untypedJsonResponse: IResponseEnvelopeOutcome = {
  ...responseAsItIs,
  responseType: {
    kind: TypeReferenceKind.primitive,
    primitive: PrimitiveKind.unknown,
    format: null,
    constraints: null,
    isNullable: false,
    isRecursionCut: false,
  },
};

/**
 * Types a method's success response, unwrapping its envelope where the config asks (F6).
 *
 * @remarks
 * - A method's `unwrap_response` names the property to return, or `false` keeps the envelope.
 *   Otherwise `settings.unwrap_response_fields` lists the properties unwrapped automatically, and
 *   only from an envelope that has no other property unless
 *   `settings.unwrap_multiproperty_response_fields` is `true`. A repeated entry is read once.
 * - `unwrap_response: true`, which the schema admits but the reference does not document, is
 *   `Config/NotYetHonoured`, and the settings apply as if it were absent.
 * - Only an explicit `unwrap_response` raises `Response/TypeNotObjectForEnvelope` (no JSON object
 *   response, including none at all or a nullable one) and `Method/MissingEnvelopeUnwrap`. The
 *   SDK-wide list leaves such responses alone without a finding, since it is written for the
 *   responses that are envelopes; it raises `Method/AmbiguousEnvelopeUnwrap` when several
 *   properties of an eligible envelope match (UNCONFIRMED, D38).
 * - An envelope is any schema the type builder types as an object. Its properties are its own and
 *   those of its inline or undeclared `allOf` entries, one level deep; a declared model it composes
 *   is not read. An optional envelope property is unwrapped all the same, and recorded as optional
 *   (UNCONFIRMED, D38).
 * - The unwrapped property's type is built as the root of the method's response, so it takes the
 *   method's inferred response name, or is the model it references.
 */
export class ResponseEnvelopeService {
  /**
   * @param typeReferenceService - resolves and classifies the envelope and types the response.
   * @param keyPathService - writes the key paths that locate the findings.
   * @param specPointerService - reads the pointer of an envelope part written as a `$ref`.
   */
  constructor(
    private readonly typeReferenceService: TypeReferenceService,
    private readonly keyPathService: KeyPathService,
    private readonly specPointerService: SpecPointerService,
  ) {}

  /**
   * Types a method's JSON success response, or its envelope property's.
   *
   * @param source - the method's key tokens and declaration.
   * @param endpoint - the endpoint it calls, whose success response is typed.
   * @param context - the build context, whose collector receives the envelope findings.
   * @returns the type the method resolves to, the property unwrapped and whether it is required. A
   *   JSON success response with no schema is `unknown`, but no type on a `DELETE` (erratum 40-R2,
   *   Cloudflare's DELETEs; every other verb stays `unknown`, UNCONFIRMED); no JSON success response
   *   is no type.
   */
  buildResponseType(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IResponseEnvelopeOutcome {
    const { successResponse } = endpoint;
    const schema = successResponse?.jsonSchema ?? null;
    if (successResponse === null || schema === null) {
      this.reportNotObject(source, context);
      const isTyped = successResponse?.isJson === true && endpoint.httpMethod !== HttpMethod.delete;
      return isTyped ? untypedJsonResponse : responseAsItIs;
    }
    return this.buildSchemaResponseType(source, schema, successResponse.schemaLocation, context);
  }

  /**
   * Types a JSON success response that has a schema, or its envelope property's.
   *
   * @param source - the method's key tokens and declaration.
   * @param schema - the response's schema.
   * @param location - the schema's pointer segments.
   * @param context - the build context, whose collector receives the envelope findings.
   */
  private buildSchemaResponseType(
    source: IMethodBindingSource,
    schema: IOpenApiSchema,
    location: readonly string[],
    context: ISdkModelBuildContext,
  ): IResponseEnvelopeOutcome {
    const responseContext = { ...context, direction: SchemaDirection.response };
    const parts = this.listEnvelopeParts(schema, location, context);
    const property = this.selectEnvelopeProperty(source, parts, context);
    const owner = property === null ? undefined : this.findPropertyOwner(parts, property);
    if (property === null || owner === undefined) {
      return {
        ...responseAsItIs,
        responseType: this.typeReferenceService.buildTypeReference(
          schema,
          responseContext,
          location,
        ),
        isResponseSchemaComponent: schema.$ref !== undefined,
      };
    }
    const propertySchema = owner.schema.properties?.[property];
    return {
      responseType: this.typeReferenceService.buildTypeReference(propertySchema, responseContext, [
        ...owner.location,
        'properties',
        property,
      ]),
      isResponseSchemaComponent:
        typeof propertySchema === 'object' && propertySchema.$ref !== undefined,
      responseEnvelopeType: this.typeReferenceService.buildTypeReference(
        schema,
        toQuietSchemaContext(responseContext),
        location,
      ),
      responseEnvelopeProperty: property,
      isResponseEnvelopePropertyRequired: parts.some(
        (part) => part.schema.required?.includes(property) === true,
      ),
    };
  }

  /**
   * Lists the object schemas whose properties the envelope has: its inline or undeclared `allOf`
   * entries, in order, then the envelope itself, the order the type builder merges them in.
   *
   * @returns the parts, or none when the response is not a non-nullable object.
   */
  private listEnvelopeParts(
    schema: IOpenApiSchema,
    location: readonly string[],
    context: ISdkModelBuildContext,
  ): IEnvelopePart[] {
    const envelope = this.typeReferenceService.resolveSchema(schema, context);
    const isNullable = schema.nullable === true || envelope?.nullable === true;
    if (envelope === null || isNullable || !isObjectSchema(envelope)) {
      return [];
    }
    const envelopeLocation = this.locateSchema(schema, location);
    const entries = (envelope.allOf ?? []).flatMap((entry, index) =>
      this.toEnvelopePart(entry, [...envelopeLocation, 'allOf', String(index)], context),
    );
    return [...entries, { schema: envelope, location: envelopeLocation }];
  }

  /**
   * Reads one `allOf` entry as an envelope part: an inline or undeclared object entry is one, a
   * declared model (composed, not merged) or a boolean schema is none.
   */
  private toEnvelopePart(
    entry: OpenApiSchemaNode,
    location: readonly string[],
    context: ISdkModelBuildContext,
  ): IEnvelopePart[] {
    if (typeof entry === 'boolean' || context.modelNamesByReference.has(entry.$ref ?? '')) {
      return [];
    }
    const resolved = this.typeReferenceService.resolveSchema(entry, context);
    return resolved === null
      ? []
      : [{ schema: resolved, location: this.locateSchema(entry, location) }];
  }

  /** Finds the part that defines a property; the envelope's own definition wins, as in a merge. */
  private findPropertyOwner(
    parts: readonly IEnvelopePart[],
    property: string,
  ): IEnvelopePart | undefined {
    return parts.findLast((part) => Object.hasOwn(part.schema.properties ?? {}, property));
  }

  /** Lists the envelope's property names, each once, in merge order. */
  private listPropertyNames(parts: readonly IEnvelopePart[]): string[] {
    return [...new Set(parts.flatMap((part) => Object.keys(part.schema.properties ?? {})))];
  }

  /**
   * Picks the envelope property to unwrap, reporting why there is none where the config asked.
   *
   * @returns the property's name, or `null` to keep the response as it is.
   */
  private selectEnvelopeProperty(
    source: IMethodBindingSource,
    parts: readonly IEnvelopePart[],
    context: ISdkModelBuildContext,
  ): string | null {
    const unwrap = source.declaration.unwrap_response;
    if (unwrap === false) {
      return null;
    }
    if (typeof unwrap === 'string') {
      return this.selectNamedProperty(source, unwrap, parts, context);
    }
    if (unwrap === true) {
      this.reportUnwrapTrue(source, context);
    }
    return this.selectListedProperty(source, this.listPropertyNames(parts), context);
  }

  /**
   * Picks the property `settings.unwrap_response_fields` lists, from an envelope that has no other
   * property unless `settings.unwrap_multiproperty_response_fields` is `true`.
   *
   * @returns the property, or `null`, with `Method/AmbiguousEnvelopeUnwrap` when several properties
   *   of an eligible envelope match.
   */
  private selectListedProperty(
    source: IMethodBindingSource,
    propertyNames: readonly string[],
    context: ISdkModelBuildContext,
  ): string | null {
    const settings = context.config.settings;
    const isUnwrappedBesideOthers = settings?.unwrap_multiproperty_response_fields === true;
    if (propertyNames.length !== 1 && !isUnwrappedBesideOthers) {
      return null;
    }
    const listedFields = new Set(settings?.unwrap_response_fields ?? []);
    const matching = [...listedFields].filter((name) => propertyNames.includes(name));
    if (matching.length > 1) {
      this.reportAmbiguousEnvelope(source, matching, context);
      return null;
    }
    return matching[0] ?? null;
  }

  /**
   * Reports an envelope with several properties `settings.unwrap_response_fields` lists.
   *
   * @param source - the method.
   * @param matching - the properties, in the setting's order.
   * @param context - the build context.
   */
  private reportAmbiguousEnvelope(
    source: IMethodBindingSource,
    matching: readonly string[],
    context: ISdkModelBuildContext,
  ): void {
    context.collector.add({
      code: 'Method/AmbiguousEnvelopeUnwrap',
      severity: DiagnosticSeverity.warning,
      message: `The response has several properties listed in settings.unwrap_response_fields (${matching.join(', ')}), so it is not unwrapped.`,
      location: this.locate(source, [], context),
      target: null,
      fix: 'Set unwrap_response on the method to the property to return.',
    });
  }

  /**
   * Checks the property a method's `unwrap_response` names.
   *
   * @returns the property, or `null` with `Response/TypeNotObjectForEnvelope` or
   *   `Method/MissingEnvelopeUnwrap`.
   */
  private selectNamedProperty(
    source: IMethodBindingSource,
    property: string,
    parts: readonly IEnvelopePart[],
    context: ISdkModelBuildContext,
  ): string | null {
    if (parts.length === 0) {
      this.reportNotObject(source, context);
      return null;
    }
    if (this.findPropertyOwner(parts, property) !== undefined) {
      return property;
    }
    context.collector.add({
      code: 'Method/MissingEnvelopeUnwrap',
      severity: DiagnosticSeverity.warning,
      message: `unwrap_response names '${property}', which the response does not have, so it is not unwrapped.`,
      location: this.locate(source, ['unwrap_response'], context),
      target: null,
      fix: 'Name a property of the response, or remove unwrap_response.',
    });
    return null;
  }

  /**
   * Reports `unwrap_response: true`, which the reference does not document, as not honoured rather
   * than ignored silently (P1).
   */
  private reportUnwrapTrue(source: IMethodBindingSource, context: ISdkModelBuildContext): void {
    const keyPath =
      source.annotationPointer === null
        ? this.keyPathService.format([...source.methodTokens, 'unwrap_response'])
        : 'x-stainless-method.unwrap_response';
    context.collector.add({
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
      message: `${keyPath} is ignored: unwrap_response is a property name or false, so true does not apply.`,
      location: this.locate(source, ['unwrap_response'], context),
      target: null,
      fix: 'Set unwrap_response to the property to return, or remove it.',
    });
  }

  /**
   * Reports a method whose `unwrap_response` names a property of a response that is not a JSON
   * object; nothing for a method without one.
   */
  private reportNotObject(source: IMethodBindingSource, context: ISdkModelBuildContext): void {
    if (typeof source.declaration.unwrap_response !== 'string') {
      return;
    }
    context.collector.add({
      code: 'Response/TypeNotObjectForEnvelope',
      severity: DiagnosticSeverity.error,
      message:
        'unwrap_response is set, but the success response is not a JSON object, so it is not unwrapped.',
      location: this.locate(source, ['unwrap_response'], context),
      target: null,
      fix: 'Remove unwrap_response, or set it to false.',
    });
  }

  /**
   * Locates a method, or one of its keys: in the config, or under the `x-stainless-method` that
   * declares the method (F8).
   */
  private locate(
    source: IMethodBindingSource,
    keyNames: readonly string[],
    context: ISdkModelBuildContext,
  ): IDiagnosticLocation {
    if (source.annotationPointer !== null) {
      return this.specPointerService.locateNode(
        context.spec.positions,
        [source.annotationPointer, ...keyNames].join('/'),
      );
    }
    return this.keyPathService.locateConfigKey(context.configDocument, [
      ...source.methodTokens,
      ...keyNames,
    ]);
  }

  /**
   * The pointer segments of a schema: those of the schema a local `$ref` names, so its properties'
   * findings are located where they are written; else where it sits.
   *
   * @remarks
   * The first hop of a reference chain is used: a chain of bare references locates the property's
   * findings at the first target, which is a bare reference itself.
   */
  private locateSchema(schema: IOpenApiSchema, location: readonly string[]): readonly string[] {
    const reference = schema.$ref;
    return reference?.startsWith('#') === true
      ? (this.specPointerService.parse(reference.slice(1)) ?? location)
      : location;
  }
}
