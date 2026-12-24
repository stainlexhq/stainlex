import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IOpenApiSchema, OpenApiSchemaNode } from '@stainlex/openapi';

import { isNullSchema } from '../constants/null-schema.constant.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IKeyFinding } from '../interfaces/i-key-finding.js';
import type { IResolvedSchemaUri } from '../interfaces/i-resolved-schema-uri.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { IWebSocketEvent } from '../interfaces/i-web-socket-event.js';
import type { IWebSocketEventParts } from '../interfaces/i-web-socket-event-parts.js';
import type { IWebSocketSchemaSource } from '../interfaces/i-web-socket-schema-source.js';

/**
 * Resolves, checks and types the schema URIs of a `websocket` method (F14 WebSocket contract 1).
 *
 * @remarks
 * - A URI is read as `openapi_uri` is (`ModelReferenceService.resolveSchemaUri`): a reference, a
 *   bare schema name or a JSONPath. One that names no schema of the spec is `Reference/NotFound`
 *   (Error); a missing required one is `Config/SchemaViolation` (Error), as a missing `path` is; a
 *   JMESPath query is `Config/NotYetHonoured` (Error). Each leaves the method out. Which code
 *   Stainless raises for a missing URI is UNCONFIRMED (D38).
 * - An event schema must be a discriminated union, judged on the spec schema itself, so an event
 *   union declared as a model is still read as a union: no `oneOf` or `anyOf` is
 *   `WebSocket/EventSchemaIsNotAUnion` (Error), and no `discriminator.propertyName`
 *   `WebSocket/EventSchemaIsNotADiscriminatedUnion` (Error); each leaves the method out.
 * - A variant without the property, in its own properties or an `allOf` entry's, is
 *   `WebSocket/EventMissingDiscriminator` (Warning), in place of the generic
 *   `Schema/DiscriminatedUnionVariantMissingProperty`; one whose property is neither a `const` nor a
 *   one-value `enum` is `WebSocket/EventDiscriminatorNotAnEnum` (Warning). Each is skipped. A union
 *   none of whose variants is kept is `WebSocket/EventSchemaIsNotADiscriminatedUnion` (Error,
 *   UNCONFIRMED, D38), so no event type is ever empty.
 * - The event type is the union typed in place from the schema, so its variants are always listed.
 */
export class WebSocketEventService {
  /**
   * @param parts - the key-path, model-reference, type-reference, schema-diagnostic and pointer
   *   services.
   */
  constructor(private readonly parts: IWebSocketEventParts) {}

  /**
   * Builds one side's events from its schema URI.
   *
   * @param source - the URI, its key and the side of the wire.
   * @param context - the build context.
   * @returns the union less its skipped variants, with its discriminator; `null` with an Error when
   *   the URI is missing or names no discriminated union.
   */
  buildEvent(
    source: IWebSocketSchemaSource,
    context: ISdkModelBuildContext,
  ): IWebSocketEvent | null {
    const resolved = this.resolveSchema(source, context);
    if (resolved === null) {
      return null;
    }
    const discriminator = this.requireDiscriminator(resolved.schema, source, context);
    if (discriminator === null) {
      return null;
    }
    const isKept = this.checkVariants(resolved, discriminator, context);
    if (!isKept.includes(true)) {
      this.reportMethodFinding(
        source,
        {
          code: 'WebSocket/EventSchemaIsNotADiscriminatedUnion',
          problem: `names a union none of whose events has a one-value ${discriminator}`,
        },
        context,
      );
      return null;
    }
    const type = this.buildType(resolved, source, context);
    return {
      type:
        type.kind === TypeReferenceKind.union
          ? { ...type, variants: type.variants.filter((_variant, index) => isKept[index] === true) }
          : type,
      discriminator,
    };
  }

  /**
   * Reads an event union's discriminator, reporting a schema that is no union or has none.
   *
   * @returns the `discriminator.propertyName`, or `null` with an Error.
   */
  private requireDiscriminator(
    schema: IOpenApiSchema,
    source: IWebSocketSchemaSource,
    context: ISdkModelBuildContext,
  ): string | null {
    const discriminator = schema.discriminator?.propertyName;
    if ((schema.oneOf ?? schema.anyOf) === undefined) {
      this.reportMethodFinding(
        source,
        { code: 'WebSocket/EventSchemaIsNotAUnion', problem: 'is not a union' },
        context,
      );
      return null;
    }
    if (discriminator === undefined) {
      this.reportMethodFinding(
        source,
        {
          code: 'WebSocket/EventSchemaIsNotADiscriminatedUnion',
          problem: 'is a union with no discriminator',
        },
        context,
      );
      return null;
    }
    return discriminator;
  }

  /**
   * Checks each non-null variant of an event union, at the pointer the union's type lists it at.
   *
   * @returns whether each is kept, in the order the union's type lists its variants.
   */
  private checkVariants(
    { schema, jsonPointer }: IResolvedSchemaUri,
    discriminator: string,
    context: ISdkModelBuildContext,
  ): boolean[] {
    const pointers = this.parts.unionModelService.listVariantPointers(schema, jsonPointer);
    const variants = (schema.oneOf ?? schema.anyOf ?? []).filter((entry) => !isNullSchema(entry));
    return variants.map((entry, index) =>
      this.checkVariant(entry, discriminator, pointers[index] ?? jsonPointer, context),
    );
  }

  /**
   * Builds the handshake query's type from `query_params_schema_uri`, typed as a request.
   *
   * @param methodTokens - the method's key tokens.
   * @param value - the URI, which may be unset.
   * @param context - the build context.
   * @returns the type, `null` when the URI is unset, or `undefined` with an Error when it names no
   *   schema, which leaves the method out.
   */
  buildQuery(
    methodTokens: readonly string[],
    value: string | undefined,
    context: ISdkModelBuildContext,
  ): TypeReference | null | undefined {
    if (value === undefined) {
      return null;
    }
    const source = {
      methodTokens,
      key: 'query_params_schema_uri',
      value,
      direction: SchemaDirection.request,
    };
    const resolved = this.resolveSchema(source, context);
    return resolved === null ? undefined : this.buildType(resolved, source, context);
  }

  /** Types a resolved schema in place, for the side of the wire its source names. */
  private buildType(
    { schema, jsonPointer }: IResolvedSchemaUri,
    { direction }: IWebSocketSchemaSource,
    context: ISdkModelBuildContext,
  ): TypeReference {
    return this.parts.typeReferenceService.buildTypeReference(
      schema,
      { ...context, direction },
      this.parts.specPointerService.parse(jsonPointer) ?? [],
    );
  }

  /**
   * Finds the schema a URI names, reporting a missing URI, a JMESPath query and a URI that names no
   * schema.
   *
   * @returns the schema and the reference's pointer, or `null` with one Error.
   */
  private resolveSchema(
    source: IWebSocketSchemaSource,
    context: ISdkModelBuildContext,
  ): IResolvedSchemaUri | null {
    const { value } = source;
    if (value === undefined) {
      this.reportMethodFinding(
        source,
        { code: 'Config/SchemaViolation', problem: `has no ${source.key}, which it requires` },
        context,
      );
      return null;
    }
    const resolution = this.parts.modelReferenceService.resolveSchemaUri(value, context);
    if (resolution.isQuery) {
      this.reportMethodFinding(
        source,
        {
          code: 'Config/NotYetHonoured',
          problem: `is the JMESPath query ${value}, which is not honoured yet`,
          detail: 'Owner: F14.',
        },
        context,
      );
      return null;
    }
    const { reference } = resolution;
    const resolved = reference === null ? null : this.findReferencedSchema(reference, context);
    if (resolved === null) {
      const problem = resolution.problem ?? 'which is no schema of the spec';
      this.reportMethodFinding(
        source,
        { code: 'Reference/NotFound', problem: `names ${value}, ${problem}` },
        context,
      );
    }
    return resolved;
  }

  /**
   * Finds the schema a canonical reference names, following its `$ref` chain without reporting.
   *
   * @returns the schema and the reference's pointer written canonically, or `null` when it names
   *   none.
   */
  private findReferencedSchema(
    reference: string,
    context: ISdkModelBuildContext,
  ): IResolvedSchemaUri | null {
    const schema = this.parts.typeReferenceService.findSchema({ $ref: reference }, context);
    if (schema === null) {
      return null;
    }
    const { specPointerService } = this.parts;
    const segments = specPointerService.parse(reference.slice('#'.length)) ?? [];
    return { schema, jsonPointer: specPointerService.format(segments) };
  }

  /**
   * Checks one event variant's discriminator property, reporting a variant that is skipped.
   *
   * @param entry - the variant as the union writes it.
   * @param discriminator - the property that tells the variants apart.
   * @param jsonPointer - the variant's pointer, which locates its finding.
   * @param context - the build context.
   * @returns whether the variant is kept.
   */
  private checkVariant(
    entry: OpenApiSchemaNode,
    discriminator: string,
    jsonPointer: string,
    context: ISdkModelBuildContext,
  ): boolean {
    const property = this.findProperty(entry, discriminator, context);
    if (this.hasOneValue(property, context)) {
      return true;
    }
    const isMissing = property === undefined;
    const { schemaDiagnosticService } = this.parts;
    if (isMissing) {
      schemaDiagnosticService.markReported(
        context,
        'Schema/DiscriminatedUnionVariantMissingProperty',
        jsonPointer,
      );
    }
    schemaDiagnosticService.report(context, {
      code: isMissing
        ? 'WebSocket/EventMissingDiscriminator'
        : 'WebSocket/EventDiscriminatorNotAnEnum',
      severity: DiagnosticSeverity.warning,
      message: isMissing
        ? `This WebSocket event has no ${discriminator} property, which tells the events apart, so it is skipped.`
        : `This WebSocket event's ${discriminator} property is not a const or a one-value enum, so it is skipped.`,
      jsonPointer,
      fix: `Give the event a ${discriminator} property with a const value.`,
    });
    return false;
  }

  /** Whether a discriminator property allows one value: a `const` or a one-value `enum`. */
  private hasOneValue(
    property: OpenApiSchemaNode | undefined,
    context: ISdkModelBuildContext,
  ): boolean {
    const schema = property === undefined ? null : this.findSchema(property, context);
    return schema !== null && (schema.const !== undefined || schema.enum?.length === 1);
  }

  /**
   * Finds a variant's property: among its own properties, else among each `allOf` entry's.
   *
   * @returns the property's schema as written, or `undefined` when the variant has none.
   */
  private findProperty(
    entry: OpenApiSchemaNode,
    propertyName: string,
    context: ISdkModelBuildContext,
  ): OpenApiSchemaNode | undefined {
    const variant = this.findSchema(entry, context);
    const parts = [
      variant,
      ...(variant?.allOf ?? []).map((part) => this.findSchema(part, context)),
    ];
    return parts
      .map((part) => part?.properties?.[propertyName])
      .find((found) => found !== undefined);
  }

  /** Follows a schema's `$ref` chain without reporting; `null` for a boolean schema. */
  private findSchema(
    node: OpenApiSchemaNode,
    context: ISdkModelBuildContext,
  ): IOpenApiSchema | null {
    return typeof node === 'boolean'
      ? null
      : this.parts.typeReferenceService.findSchema(node, context);
  }

  /**
   * Reports an Error located at a schema URI's key, or at the method when the key is not set, which
   * leaves the method out.
   *
   * @param source - the URI's key.
   * @param code - the finding's code.
   * @param problem - what is wrong, worded to follow the key path.
   * @param context - the build context.
   */
  private reportMethodFinding(
    source: IWebSocketSchemaSource,
    finding: IKeyFinding,
    context: ISdkModelBuildContext,
  ): void {
    const tokens =
      source.value === undefined ? source.methodTokens : [...source.methodTokens, source.key];
    const location = this.parts.keyPathService.locateConfigKey(context.configDocument, tokens);
    context.collector.add({
      code: finding.code,
      severity: DiagnosticSeverity.error,
      message: `${location.config?.keyPath ?? tokens.join('.')} ${finding.problem}, so the websocket method is not generated.`,
      location,
      target: null,
      fix: null,
      ...(finding.detail === undefined ? {} : { detail: finding.detail }),
    });
  }
}
