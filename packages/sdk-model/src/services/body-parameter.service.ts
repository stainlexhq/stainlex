import type { IOpenApiSchema, SpecPointerService } from '@stainlex/openapi';

import { toRequestEncoding } from '../constants/media-type-encoding.constant.js';
import { findNullableReference } from '../constants/null-schema.constant.js';
import { isObjectSchema } from '../constants/schema-shape.constant.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { RequestEncoding } from '../enums/request-encoding.enum.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IEndpointBody } from '../interfaces/i-endpoint-body.js';
import type { IMethodParameters } from '../interfaces/i-method-parameters.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { PropertyExtensionService } from './property-extension.service.js';
import type { SchemaExtensionService } from './schema-extension.service.js';
import type { TypeReferenceService } from './type-reference.service.js';

/** The type of the extra keys of a free-form body: any JSON value. */
const unknownValueType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** The type of a binary request body's one parameter: a file (MB-3). */
const fileValueType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.file,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** The encodings whose body is one file parameter sent as raw bytes: binary and NDJSON (MB-3, F15). */
const fileBodyEncodings: ReadonlyArray<RequestEncoding | null> = [
  RequestEncoding.binary,
  RequestEncoding.ndjson,
];

/** The type of a `text/*` request body's one parameter: a string (MB-3). */
const stringValueType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** The name of a body that is not an object when `body_param_name` does not name it (F6). */
export const fallbackBodyParameterName = 'body';

/**
 * Builds a method's request-body parameters (F6), for `MethodParameterService`.
 *
 * @remarks
 * - A JSON object request body becomes one `body` parameter per property, so a target writer can
 *   build the params type, and tests with only the required parameters, from parameters alone. A
 *   nullable reference to an object (`anyOf` or `oneOf` of one `$ref` and `null`) is read as that
 *   object, as H spreads it (F6, F19).
 * - A JSON body whose fields cannot be named one by one becomes one positional parameter holding
 *   the whole body, typed by its schema and named by `body_param_name`, else `body` (F6, F19): a
 *   body that is not an object (an array, a union, a scalar), a map (only
 *   `additionalProperties`), an object with a part no object can merge (`unmergedTypes`, such as a
 *   `oneOf` beside its properties), and an object with no property. A bare `{type: object}` is
 *   free-form, so it is typed as a map of `unknown`; an `x-stainless-empty-object` body, or one
 *   closed by
 *   `additionalProperties: false`, is an empty object (`isEmptyObject`), which the method binding
 *   names (ruling T40-a, T40-b). `MethodParameterService` then moves a JSON one beside a path or
 *   header params field into the params object (`placeWholeBody`, CF-M2c 1); its other positional
 *   forms are UNCONFIRMED (D38).
 * - A JSON body with no schema (`content: application/json: {}`) is one positional parameter typed
 *   `unknown`, sent whole (ruling M2-Q46, D79).
 * - A `multipart/form-data` or `application/x-www-form-urlencoded` body is read as a JSON body is;
 *   in a multipart body a binary string is a file (F15). A binary body is one required positional
 *   parameter typed as a file, a `text/*` body one typed `string` (MB-3), and a JSON Lines body has
 *   no parameter: the writer refuses it (M2-Q22).
 * - A JSON object body that composes declared models through `allOf` yields its own properties as
 *   parameters and the models as `composedModels`, which the params type inherits (F7). One with
 *   properties or composed models beside `additionalProperties` yields no body parameter: no params
 *   object can carry the extra keys yet (ruling R34; F19, D41). A body property's Terraform
 *   extensions have no parameter field to land in: `Config/NotYetHonoured` (ruling M52).
 * - A body is typed as a request, so a `readOnly` property is left out at every depth (F19).
 */
export class BodyParameterService {
  /**
   * @param typeReferenceService - types the body and each of its properties.
   * @param propertyExtensionService - reports a body property's uncarried Terraform extensions.
   * @param specPointerService - writes the body schema's pointer.
   * @param schemaExtensionService - unites the request body's own skip into each field, or into
   *   the whole-body parameter (M2a task 9, F-5, UNCONFIRMED: Cloudflare's one instance is a
   *   `terraform` skip, which changes no TypeScript).
   */
  constructor(
    private readonly typeReferenceService: TypeReferenceService,
    private readonly propertyExtensionService: PropertyExtensionService,
    private readonly specPointerService: SpecPointerService,
    private readonly schemaExtensionService: SchemaExtensionService,
  ) {}

  /**
   * Builds the body's parameters: one per property of an object body, or one positional parameter
   * holding a JSON body whose fields cannot be named, named by `body_param_name` or the fallback.
   *
   * @param endpoint - the endpoint.
   * @param context - the schema context.
   * @param configuredName - the method's `body_param_name`, if it sets one.
   * @returns the body's parameters, and the body parameter's name when the body is sent whole.
   */
  buildBodyParameters(
    endpoint: IEndpoint,
    context: ISchemaContext,
    configuredName: string | undefined,
  ): IMethodParameters {
    const { requestBody } = endpoint;
    const encoding = toRequestEncoding(requestBody?.mediaType ?? null);
    if (requestBody === null || encoding === null || this.isUnsourcedBody(requestBody, encoding)) {
      return this.buildNoBody();
    }
    if (fileBodyEncodings.includes(encoding)) {
      return this.buildPositionalBody(requestBody, configuredName, fileValueType, true);
    }
    if (encoding === RequestEncoding.text) {
      return this.buildPositionalBody(
        requestBody,
        configuredName,
        stringValueType,
        requestBody.isRequired,
      );
    }
    return this.buildFieldBody(requestBody, encoding, context, configuredName);
  }

  /**
   * Whether a body has no source for how Stainless sends it: a JSON Lines body that is not NDJSON, or
   * an optional NDJSON one (CF-TS shows required bodies only, R5 section 1). Such a body gets no
   * parameter, and the TypeScript writer refuses the method.
   */
  private isUnsourcedBody(requestBody: IEndpointBody, encoding: RequestEncoding): boolean {
    return (
      encoding === RequestEncoding.jsonl ||
      (encoding === RequestEncoding.ndjson && !requestBody.isRequired)
    );
  }

  /**
   * Builds the parameters of a body read like a JSON object body: JSON, multipart (where a binary
   * string is a file) or form-urlencoded (F15). One with no schema is one `unknown` parameter.
   */
  private buildFieldBody(
    requestBody: IEndpointBody,
    encoding: RequestEncoding,
    context: ISchemaContext,
    configuredName: string | undefined,
  ): IMethodParameters {
    const requestContext = {
      ...context,
      direction: SchemaDirection.request,
      isMultipartBody: encoding === RequestEncoding.multipart,
    };
    const bodySchema = requestBody.schema;
    if (bodySchema === null) {
      return this.buildPositionalBody(
        requestBody,
        configuredName,
        unknownValueType,
        requestBody.isRequired,
      );
    }
    // A nullable model body (`anyOf: [$ref, null]`) is read as the model: its fields are spread,
    // as H spreads `WorkspaceGet`'s (`H resources/workspaces/workspaces.py:135-183`,
    // `types/workspace_list_params.py:11-18@9be4f05`; maintainer ruling, M18 task 1324 follow-up).
    const nullableReference = findNullableReference(bodySchema);
    const fieldSchema = nullableReference === null ? bodySchema : { $ref: nullableReference };
    const schema = this.typeReferenceService.resolveSchema(fieldSchema, context);
    if (schema === null) {
      return this.buildNoBody();
    }
    const fields = isObjectSchema(schema)
      ? this.buildBodyFields(requestBody, schema, fieldSchema, requestContext)
      : null;
    return fields ?? this.buildWholeBody(requestBody, bodySchema, configuredName, requestContext);
  }

  /**
   * Builds the one positional parameter that holds a JSON body sent whole, named by
   * `body_param_name` or the fallback.
   */
  private buildWholeBody(
    requestBody: IEndpointBody,
    bodySchema: IOpenApiSchema,
    configuredName: string | undefined,
    context: ISchemaContext,
  ): IMethodParameters {
    const bodyParameterName = configuredName ?? fallbackBodyParameterName;
    const schemaLocation = requestBody.schemaLocation;
    const type = this.typeReferenceService.buildTypeReference(bodySchema, context, schemaLocation);
    const specPointer = this.specPointerService.format(schemaLocation);
    const parameter: IParameterModel = {
      wireName: bodyParameterName,
      name: bodyParameterName,
      specPointer,
      location: ParameterLocation.body,
      type: this.completePropertylessObject(
        type,
        this.typeReferenceService.resolveSchema(bodySchema, context),
      ),
      contentMediaType: null,
      isRequired: requestBody.isRequired,
      isPositional: true,
      isSoftRequired: false,
      isClientManaged: false,
      // The body schema's own description documents the parameter, as H documents `body` with it
      // (`H resources/workspaces/sessions/peers.py:133,222`,
      // `types/workspaces/sessions/peer_add_params.py:17@9be4f05`); a declared model's documents its
      // own type, not the parameter (OD-71), as for a body field.
      description: type.kind === TypeReferenceKind.model ? null : (bodySchema.description ?? null),
      example: null,
      defaultValue: null,
      isDefaultSent: false,
      paginationPurpose: null,
      deprecation: null,
      excludedTargets: this.schemaExtensionService.resolveExcludedTargets(
        bodySchema,
        specPointer,
        context,
      ),
      cliDataAliases: [],
    };
    return {
      parameters: [parameter],
      bodyParameterName,
      composedModels: [],
      bodyModelName: null,
      objectConstraints: null,
    };
  }

  /** Builds the parameters of a method that sends no body, or one with no parameter to write. */
  private buildNoBody(): IMethodParameters {
    return {
      parameters: [],
      bodyParameterName: null,
      composedModels: [],
      bodyModelName: null,
      objectConstraints: null,
    };
  }

  /**
   * Builds the one positional parameter that holds a body sent whole, named by `body_param_name`
   * or the fallback: a JSON or form body with no schema, typed `unknown` (ruling M2-Q46, D79), a
   * binary body, typed as a file, and a `text/*` body, typed `string` (MB-3).
   *
   * @param type - the parameter's type.
   * @param isRequired - whether it is required: a binary body always is
   *   (`Method/OptionalBinaryRequestBody`, F15); any other as the request body says.
   */
  private buildPositionalBody(
    requestBody: IEndpointBody,
    configuredName: string | undefined,
    type: TypeReference,
    isRequired: boolean,
  ): IMethodParameters {
    const bodyParameterName = configuredName ?? fallbackBodyParameterName;
    const parameter: IParameterModel = {
      wireName: bodyParameterName,
      name: bodyParameterName,
      specPointer: requestBody.specPointer,
      location: ParameterLocation.body,
      type,
      contentMediaType: null,
      isRequired,
      isPositional: true,
      isSoftRequired: false,
      isClientManaged: false,
      description: null,
      example: null,
      defaultValue: null,
      isDefaultSent: false,
      paginationPurpose: null,
      deprecation: null,
      excludedTargets: [],
      cliDataAliases: [],
    };
    return {
      parameters: [parameter],
      bodyParameterName,
      composedModels: [],
      bodyModelName: null,
      objectConstraints: null,
    };
  }

  /**
   * Completes the type of a whole body that is an object with no property, which the SDK model
   * reads alike whether `additionalProperties` is absent or `false`: a closed or
   * `x-stainless-empty-object` body is an empty object, and a bare one is free-form, a map of
   * `unknown` (JSON Schema). Any other type is returned as it is.
   */
  private completePropertylessObject(
    type: TypeReference,
    schema: IOpenApiSchema | null,
  ): TypeReference {
    if (!this.isPropertylessObject(type)) {
      return type;
    }
    return type.isEmptyObject || schema?.additionalProperties === false
      ? { ...type, isEmptyObject: true }
      : { ...type, additionalProperties: unknownValueType };
  }

  /** Whether a type is an object with no property, composed model, unmerged part or extra keys. */
  private isPropertylessObject(type: TypeReference): type is IObjectTypeReference {
    return (
      type.kind === TypeReferenceKind.object &&
      type.properties.length === 0 &&
      type.composedModels.length === 0 &&
      type.unmergedTypes.length === 0 &&
      type.additionalProperties === null
    );
  }

  /**
   * Builds one body parameter per property of an object body, and records the declared models it
   * composes, whose fields the params type inherits.
   *
   * @returns the fields; `null` for a body sent whole (a part no object can merge, no property, an
   *   empty object); no parameter for properties or composed models beside `additionalProperties`,
   *   which no params object can carry yet (ruling R34).
   */
  private buildBodyFields(
    requestBody: IEndpointBody,
    schema: IOpenApiSchema,
    written: IOpenApiSchema,
    context: ISchemaContext,
  ): IMethodParameters | null {
    const body = this.typeReferenceService.buildObject(
      schema,
      context,
      requestBody.schemaLocation,
      written,
    );
    const hasNamedParts = body.properties.length > 0 || body.composedModels.length > 0;
    if (body.unmergedTypes.length > 0 || body.isEmptyObject || !hasNamedParts) {
      return null;
    }
    if (body.additionalProperties !== null) {
      return {
        parameters: [],
        bodyParameterName: null,
        composedModels: [],
        bodyModelName: null,
        objectConstraints: null,
      };
    }
    const bodyPointer = this.specPointerService.format(requestBody.schemaLocation);
    this.propertyExtensionService.reportUncarriedTerraform(body.properties, bodyPointer, context);
    // A body field typed by a declared model carries no field doc: the model's description documents
    // its own type, not each field that uses it (OD-71).
    const parameters = body.properties.map((property) => ({
      wireName: property.wireName,
      name: property.wireName,
      specPointer: property.specPointer,
      location: ParameterLocation.body,
      type: property.type,
      contentMediaType: null,
      isRequired: property.isRequired,
      isPositional: false,
      isSoftRequired: false,
      isClientManaged: false,
      description: property.type.kind === TypeReferenceKind.model ? null : property.description,
      example: property.example,
      defaultValue: null,
      isDefaultSent: false,
      paginationPurpose: property.paginationPurpose,
      deprecation: property.deprecation,
      excludedTargets: this.schemaExtensionService.resolveExcludedTargets(
        written,
        bodyPointer,
        context,
        property.excludedTargets,
      ),
      cliDataAliases: property.cliDataAliases,
    }));
    return {
      parameters,
      bodyParameterName: null,
      composedModels: body.composedModels,
      bodyModelName: this.findBodyModelName(requestBody, context),
      objectConstraints: body.objectConstraints,
    };
  }

  /**
   * Finds the declared model a body's schema, as the spec writes it, is a `$ref` to directly
   * (`IMethodParameters.bodyModelName`).
   *
   * @param requestBody - the endpoint's body.
   * @param context - the schema context, with the declared models by reference.
   * @returns the model's name; `null` for any other schema, a nullable reference among them: its
   *   fields are spread with no model, which then gains no reach from this body, as
   *   honcho-python-core writes no `session_get` module for `SessionGet` (F19, M18 task 1324 fix
   *   round 1).
   */
  private findBodyModelName(requestBody: IEndpointBody, context: ISchemaContext): string | null {
    const reference = requestBody.schema?.$ref;
    return reference === undefined ? null : (context.modelNamesByReference.get(reference) ?? null);
  }
}
