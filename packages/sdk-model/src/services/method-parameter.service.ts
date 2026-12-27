import type { JsonValue } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';
import type { IOpenApiParameter, IOpenApiSchema } from '@stainlex/openapi';

import { toRequestEncoding } from '../constants/media-type-encoding.constant.js';
import { parameterLocationByIn } from '../constants/openapi.constant.js';
import { isClientManagedParameter } from '../constants/parameter-presence.constant.js';
import { placeWholeBody } from '../constants/whole-body-placement.constant.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodBindingSource } from '../interfaces/i-method-binding-source.js';
import type { IMethodParameterParts } from '../interfaces/i-method-parameter-parts.js';
import type { IMethodParameters } from '../interfaces/i-method-parameters.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { IResolvedSpecNode } from '../interfaces/i-resolved-spec-node.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { fallbackBodyParameterName } from './body-parameter.service.js';

/** A `{name}` placeholder in a path template. */
const pathTemplatePlaceholderPattern = /\{([^{}]+)\}/g;

/** The type of a parameter with no schema, which `Parameter/MissingSchema` reports (P12). */
const missingParameterSchema: IOpenApiSchema = { type: 'string' };

/**
 * Builds the parameters of a method from its endpoint and its config (F6).
 *
 * @remarks
 * - By default the last placeholder of the path template is positional; every other parameter goes
 *   in the params object. A method's `positional_params` replaces that list, in its order (an
 *   unknown name is `Parameter/NotFound` and ignored); `settings.positional_params: false` empties
 *   the default list. A method's own list wins over the setting (UNCONFIRMED, D38). A name matches
 *   the first parameter of that wire name in spec order (UNCONFIRMED, D38).
 * - The request body's parameters come from `BodyParameterService`. A body sent whole is one
 *   positional parameter, after the listed positional ones, unless `placeWholeBody` moves a JSON
 *   one into the params object beside a path or header field (CF-M2c 1). One with no
 *   `body_param_name` is `Method/BodyRootParamUnnamed`, and `body_param_name` on a method without
 *   such a body is `Config/NotYetHonoured`, not ignored.
 * - A string `x-stainless-param` on a parameter, or on its own schema (Anthropic writes it in the
 *   schema's `x-stainless-override-schema`), is the name the SDK gives it (erratum 40-R1); the
 *   Parameter Object's wins over its schema's (UNCONFIRMED, D38). `false` there names nothing and is
 *   `Config/NotYetHonoured` (the extension scan).
 * - `x-stainless-soft-required` on a parameter makes it soft-required (F6). Its schema's `default`,
 *   `x-stainless-useDefault` and pagination purpose are carried for F19 and F13 (F8), and its
 *   `x-stainless-empty-object` applies to its schema.
 * - A parameter, request body or response written as a `$ref` into `components` is read as the
 *   component it names (ruling S6). A parameter with no valid `in` or no `name` is left out, and one
 *   with no schema is typed `string`; `EndpointShapeReportService.reportSpecShapes` reports each
 *   (P12). A body is JSON when `isJsonMediaType` says so, parameters and case included.
 * - A JSON object body that composes declared models through `allOf` gets its own properties as
 *   parameters, and the models as the method's `paramsComposedModels` (F7). One that has a part no
 *   object can merge (a `oneOf` beside its `properties`, a union `allOf` entry), or has
 *   `additionalProperties`, yields no body parameter: its fields cannot all be named, so the
 *   method records it as unmodelled rather than dropping part of it (F7, D41). So does an
 *   `x-stainless-empty-object` body, which no writer can send as fields (F19). A body property's
 *   Terraform extensions have no parameter field to land in: `Config/NotYetHonoured` (ruling M52).
 * - A query parameter named with a trailing `[]` loses it from its SDK name, and under the
 *   `brackets` array format, when its value is always an array, from its wire name too
 *   (`ParameterSerialisationService.mapToBracketFreeParameters`, F19 contract 3, ruling OD-18).
 *   `positional_params` names it as the spec writes it, so it matches under every format.
 */
export class MethodParameterService {
  /**
   * @param parts - the type-reference, key-path, property-extension and pointer services, and the
   *   request-body parameter builder.
   */
  constructor(private readonly parts: IMethodParameterParts) {}

  /**
   * Builds every parameter of one method.
   *
   * @param source - the method's type prefix, key tokens and declaration.
   * @param endpoint - the endpoint the method is bound to.
   * @param context - the build context, whose collector receives the config findings.
   * @returns the parameters, positional ones first in argument order, then the path, query, header
   *   and cookie parameters in spec order, then the body's; and the body parameter's name when the
   *   body is not an object.
   */
  buildParameters(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IMethodParameters {
    const body = this.parts.bodyParameterService.buildBodyParameters(
      endpoint,
      context,
      source.declaration.body_param_name,
    );
    const parameters = [
      ...endpoint.parameters.flatMap((parameter) =>
        this.toParameterModel(parameter, endpoint.key, context),
      ),
      ...body.parameters,
    ];
    this.reportBodyParameterName(source, body.bodyParameterName, context);
    const placed = placeWholeBody(
      this.applyPositionalNames(parameters, source, endpoint, context),
      body.bodyParameterName,
      toRequestEncoding(endpoint.requestBody?.mediaType ?? null),
      source.declaration.positional_params,
    );
    return {
      ...body,
      parameters: this.parts.parameterSerialisationService.mapToBracketFreeParameters(
        placed,
        endpoint.parameters,
        context,
      ),
    };
  }

  /**
   * Marks the positional parameters and moves them first, in argument order: the listed ones, then
   * a body sent whole, which is positional already.
   *
   * @remarks
   * A name the method lists that matches no parameter is `Parameter/NotFound` and ignored; a
   * repeated one is read once. The default name matches only a path parameter, and when it matches
   * none (a placeholder the spec does not declare) it is dropped without a finding, because no
   * config names it.
   */
  private applyPositionalNames(
    parameters: readonly IParameterModel[],
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IParameterModel[] {
    const listed = source.declaration.positional_params;
    const candidates =
      listed === undefined
        ? parameters.filter(({ location }) => location === ParameterLocation.path)
        : parameters;
    const names = listed ?? this.listDefaultPositionalNames(endpoint, context);
    const positional: IParameterModel[] = [];
    names.forEach((name, index) => {
      if (names.indexOf(name) !== index) {
        return;
      }
      const parameter = candidates.find(({ wireName }) => wireName === name);
      if (parameter !== undefined) {
        positional.push(parameter);
      } else if (listed !== undefined) {
        this.reportUnknownPositionalName(source, name, index, context);
      }
    });
    const others = parameters.filter((parameter) => !positional.includes(parameter));
    return [
      ...positional.map((parameter) => ({ ...parameter, isPositional: true })),
      ...others.filter(({ isPositional }) => isPositional),
      ...others.filter(({ isPositional }) => !isPositional),
    ];
  }

  /**
   * Lists the default positional names: the last placeholder of the path template, or none under
   * `settings.positional_params: false`.
   */
  private listDefaultPositionalNames(
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): string[] {
    if (context.config.settings?.positional_params === false) {
      return [];
    }
    const lastName = [...endpoint.path.matchAll(pathTemplatePlaceholderPattern)].at(-1)?.[1];
    return lastName === undefined ? [] : [lastName];
  }

  /** Reports a `positional_params` entry that names no parameter of the method. */
  private reportUnknownPositionalName(
    source: IMethodBindingSource,
    name: string,
    index: number,
    context: ISdkModelBuildContext,
  ): void {
    const tokens = [
      ...source.methodTokens,
      'positional_params',
      this.parts.keyPathService.toToken(String(index), true),
    ];
    context.collector.add({
      code: 'Parameter/NotFound',
      severity: DiagnosticSeverity.warning,
      message: `positional_params names '${name}', which is not a parameter of this method, so it is ignored.`,
      location: this.locate(source, tokens, ['positional_params', String(index)], context),
      target: null,
      fix: 'Name a path, query, header, cookie or body parameter of the endpoint.',
    });
  }

  /**
   * Reports a body that is not an object and has no `body_param_name`, and a `body_param_name` on a
   * method without such a body, which is not honoured rather than ignored silently (P1).
   */
  private reportBodyParameterName(
    source: IMethodBindingSource,
    bodyParameterName: string | null,
    context: ISdkModelBuildContext,
  ): void {
    const configuredName = source.declaration.body_param_name;
    if (bodyParameterName !== null && configuredName === undefined) {
      context.collector.add({
        code: 'Method/BodyRootParamUnnamed',
        severity: DiagnosticSeverity.note,
        message: `The request body is not an object, so it is one parameter, named '${fallbackBodyParameterName}' because the method has no body_param_name.`,
        location: this.locate(source, source.methodTokens, [], context),
        target: null,
        fix: 'Set body_param_name to the name the argument should have.',
      });
    }
    if (bodyParameterName === null && configuredName !== undefined) {
      const tokens = [...source.methodTokens, 'body_param_name'];
      context.collector.add({
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.error,
        message: `${source.annotationPointer === null ? this.parts.keyPathService.format(tokens) : 'x-stainless-method.body_param_name'} is ignored: the method has no JSON request body that is not an object.`,
        location: this.locate(source, tokens, ['body_param_name'], context),
        target: null,
        fix: 'Remove body_param_name.',
      });
    }
  }

  /**
   * Locates a method's key: at its config key tokens, or, for a method an `x-stainless-method`
   * declares (F8), at the key names under the annotation.
   */
  private locate(
    source: IMethodBindingSource,
    keyTokens: readonly string[],
    keyNames: readonly string[],
    context: ISdkModelBuildContext,
  ): IDiagnosticLocation {
    if (source.annotationPointer !== null) {
      return this.parts.specPointerService.locateNode(
        context.spec.positions,
        [source.annotationPointer, ...keyNames].join('/'),
      );
    }
    return this.parts.keyPathService.locateConfigKey(context.configDocument, keyTokens);
  }

  /**
   * Finds the media type whose schema types a parameter written with `content` instead of `schema`
   * (OpenAPI 3): its one entry, when it has a schema.
   *
   * @returns the media type, or `null` when the parameter has its own schema or none under content.
   */
  private findContentMediaType(parameter: IOpenApiParameter): string | null {
    const [mediaType, entry] = Object.entries(parameter.content ?? {}).at(0) ?? [];
    const hasContentSchema = parameter.schema === undefined && entry?.schema !== undefined;
    return hasContentSchema && mediaType !== undefined ? mediaType : null;
  }

  /**
   * Finds the schema that types a parameter: its own, else its `content` media type's, else
   * `string` (`Parameter/MissingSchema`).
   */
  private resolveParameterSchema(
    parameter: IOpenApiParameter,
    contentMediaType: string | null,
  ): IOpenApiSchema {
    const contentSchema =
      contentMediaType === null ? undefined : parameter.content?.[contentMediaType]?.schema;
    return parameter.schema ?? contentSchema ?? missingParameterSchema;
  }

  /** The pointer segments of the schema that types a parameter. */
  private locateParameterSchema(specPointer: string, contentMediaType: string | null): string[] {
    return [
      ...(this.parts.specPointerService.parse(specPointer) ?? []),
      ...(contentMediaType === null ? ['schema'] : ['content', contentMediaType, 'schema']),
    ];
  }

  /**
   * Builds one spec parameter, or none for one with no valid `in` or no `name`. Its schema is its
   * own, else its `content` media type's, else `string` (`Parameter/MissingSchema`).
   *
   * @param entry - the parameter, its `$ref` followed, and its pointer.
   * @param endpointKey - the key of the endpoint it belongs to.
   * @param context - the build context: the schema context and the query formats sent.
   */
  private toParameterModel(
    entry: IResolvedSpecNode<IOpenApiParameter>,
    endpointKey: string,
    context: ISdkModelBuildContext,
  ): IParameterModel[] {
    const { specPointer, node } = entry;
    const contentMediaType = this.findContentMediaType(node);
    const parameter = { ...node, schema: this.resolveParameterSchema(node, contentMediaType) };
    const location = parameterLocationByIn.get(parameter.in ?? '');
    if (location === undefined || parameter.name === undefined) {
      return [];
    }
    const resolved = this.parts.typeReferenceService.findSchema(parameter.schema, context);
    const schemaLocation = this.locateParameterSchema(specPointer, contentMediaType);
    const schemaPointer = this.parts.specPointerService.format(schemaLocation);
    const builtType = this.parts.typeReferenceService.buildTypeReference(
      this.parts.propertyExtensionService.applyParameterEmptyObject(parameter, resolved, context),
      context,
      schemaLocation,
    );
    this.reportPresence(entry, builtType, location, context);
    const type = this.toNonNullableType(builtType, location);
    const extensions = this.parts.propertyExtensionService.readParameterExtensions(
      { parameter, resolved, parameterPointer: specPointer, schemaPointer },
      context,
    );
    this.parts.parameterSerialisationService.reportStyle(entry, resolved, location, context);
    return [
      {
        wireName: parameter.name,
        name: this.readSdkName(node, parameter.name),
        specPointer,
        location,
        type,
        contentMediaType,
        isRequired: location === ParameterLocation.path || parameter.required === true,
        isPositional: false,
        isSoftRequired: parameter['x-stainless-soft-required'] === true,
        isClientManaged: isClientManagedParameter(location, parameter.name, context, endpointKey),
        ...extensions,
        defaultValue: this.checkSentDefault(
          type,
          extensions,
          this.locateDefault(parameter.schema, schemaPointer),
          context,
        ),
        cliDataAliases: [],
      },
    ];
  }

  /**
   * Makes a path or header parameter's type non-nullable. A path parameter is always present in the
   * path, so `nullable` has no value to add, and a `null` cannot be encoded into a URL; a header
   * value is a string, so a `null` has none (F19; UNCONFIRMED how Stainless types either beyond
   * the Notes).
   *
   * @param type - the parameter's type.
   * @param location - where the parameter travels.
   * @returns the type, with `isNullable` cleared for a path or header parameter.
   */
  private toNonNullableType(type: TypeReference, location: ParameterLocation): TypeReference {
    const isAlwaysPresent =
      location === ParameterLocation.path || location === ParameterLocation.header;
    return isAlwaysPresent ? { ...type, isNullable: false } : type;
  }

  /**
   * Reports what `toNonNullableType` and the path rule change: an optional path parameter
   * (`required: false`, treated as required), a nullable path parameter and a nullable header
   * parameter, each a Note raised once per build (F19).
   *
   * @param entry - the parameter, its `$ref` followed, and its pointer.
   * @param type - the parameter's type as the spec writes it.
   * @param location - where the parameter travels.
   * @param context - the spec and the collector.
   */
  private reportPresence(
    entry: IResolvedSpecNode<IOpenApiParameter>,
    type: TypeReference,
    location: ParameterLocation,
    context: ISchemaContext,
  ): void {
    const { node, specPointer } = entry;
    const name = node.name ?? '';
    const schemaPointer = this.parts.specPointerService.format(
      this.locateParameterSchema(specPointer, this.findContentMediaType(node)),
    );
    const report = (code: string, jsonPointer: string, message: string, fix: string): void =>
      this.parts.schemaDiagnosticService.report(context, {
        code,
        severity: DiagnosticSeverity.note,
        message,
        jsonPointer,
        fix,
      });
    if (location === ParameterLocation.path && node.required === false) {
      report(
        'Parameter/PathIsOptional',
        `${specPointer}/required`,
        `The path parameter '${name}' is written required: false, which is unsupported: it is treated as required.`,
        'Write required: true.',
      );
    }
    if (location === ParameterLocation.path && type.isNullable) {
      report(
        'Parameter/PathIsNullable',
        schemaPointer,
        `The path parameter '${name}' is nullable, which is unsupported: it is typed non-nullable.`,
        'Remove nullable from the schema.',
      );
    }
    if (location === ParameterLocation.header && type.isNullable) {
      report(
        'Parameter/HeaderIsNullable',
        schemaPointer,
        `The header parameter '${name}' is nullable, which is unsupported: it is typed non-nullable.`,
        'Remove nullable from the schema.',
      );
    }
  }

  /**
   * Reads the name the SDK gives a parameter: a string `x-stainless-param` on the Parameter Object,
   * else on its own schema, else its wire name (erratum 40-R1).
   *
   * @param parameter - the Parameter Object as written, its `$ref` followed.
   * @param wireName - its `name`.
   */
  private readSdkName(parameter: IOpenApiParameter, wireName: string): string {
    const name = [parameter['x-stainless-param'], parameter.schema?.['x-stainless-param']].find(
      (candidate) => typeof candidate === 'string' && candidate !== '',
    );
    return typeof name === 'string' ? name : wireName;
  }

  /**
   * Locates a parameter's schema `default`: in the parameter's own schema, else in the schema its
   * `$ref` names (the first hop, when the reference is a chain).
   */
  private locateDefault(schema: IOpenApiSchema, schemaPointer: string): string {
    const reference = schema.$ref ?? '';
    const owner =
      schema.default === undefined ? reference.slice(reference.indexOf('#') + 1) : schemaPointer;
    return `${owner}/default`;
  }

  /**
   * Checks the default of a parameter the SDK sends against the parameter's type.
   *
   * @param type - the parameter's type.
   * @param extensions - the parameter's carried default and whether it is sent.
   * @param defaultPointer - the JSON pointer of the `default`, which locates the finding.
   * @param context - the spec and the collector.
   * @returns the default; `null` when there is none, and when a sent one does not fit the type
   *   (`OAS/InvalidDefault`).
   */
  private checkSentDefault(
    type: TypeReference,
    extensions: Pick<IParameterModel, 'defaultValue' | 'isDefaultSent'>,
    defaultPointer: string,
    context: ISchemaContext,
  ): JsonValue | null {
    const { defaultValue, isDefaultSent } = extensions;
    return isDefaultSent && defaultValue !== null
      ? this.parts.defaultValueService.checkDefault(type, defaultValue, defaultPointer, context)
      : defaultValue;
  }
}
