import {
  type ICasingModel,
  type IMediaTypeModel,
  type IMethodModel,
  type ISdkModel,
  type IStreamingHandlerModel,
  isHeaderSentByMethod,
  isParamsField,
  isPositionalArgument,
  ParameterLocation,
  PrimitiveKind,
  RequestEncoding,
  ResponseKind,
  StreamFormat,
  TypeReferenceKind,
  UnmodelledShapeKind,
} from '@stainlex/sdk-model';
import { type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';

import { clientHttpHelperMethods } from '../constants/client-http-helpers.constant.js';
import {
  findSpreadBodyUnion,
  isJsonContentQuery,
  isParamsDestructured,
  isParamsLocationWritten,
  listBoundFields,
  listParamsLocations,
} from '../constants/params-argument.constant.js';
import {
  bodyArgument,
  paramsArgumentByLocation,
} from '../constants/params-argument-names.constant.js';
import {
  findDiscriminatorField,
  findWrittenStreaming,
  isLineYielded,
} from '../constants/streaming-method.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { toUnwritableShape } from '../constants/unwritable-shape-owners.constant.js';
import {
  methodLocalNames,
  reservedLocalNames,
} from '../constants/reserved-local-names.constant.js';
import type { MethodShapeFactory } from '../interfaces/i-method-shape-factory.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { PathParameterShapeService } from './path-parameter-shape.service.js';
import type { TypeDeclarationService } from './type-declaration.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The refusal each kind of part the SDK model could not describe becomes. */
const unwritableKindByUnmodelledKind: Readonly<Record<UnmodelledShapeKind, UnwritableShapeKind>> = {
  [UnmodelledShapeKind.jsonBodyWithoutFields]: UnwritableShapeKind.jsonBodyWithoutFields,
  [UnmodelledShapeKind.fileInDeclaredModel]: UnwritableShapeKind.fileInDeclaredModel,
};

/** What each kind of part the SDK model could not describe is, for its refusal's description. */
const descriptionByUnmodelledKind: Readonly<Record<UnmodelledShapeKind, string>> = {
  [UnmodelledShapeKind.jsonBodyWithoutFields]:
    'JSON request body with properties or composed models beside additionalProperties; no params object carries it yet',
  [UnmodelledShapeKind.fileInDeclaredModel]:
    'multipart request body reaching a declared model that holds a file, which the model types as a string (UNCONFIRMED)',
};

/**
 * Lists what about one method the TypeScript writer cannot write yet, for
 * `UnwritableShapeFinderService` (design §3C).
 *
 * @remarks
 * Kept beside `ResourceMethodService`, which writes the method, and reads the same rules: the
 * client's HTTP helpers, the params argument names by location, and which parameters the signature
 * requires (`isParameterRequiredInSignature`).
 */
export class MethodShapeService {
  /**
   * @param typeDeclarationService - says which parameters the signature requires and where the
   *   params fields travel.
   * @param typeScriptNamingService - cases the local name of a params field.
   * @param pathParameterShapeService - lists the path and header parameters no single text value can
   *   carry.
   */
  constructor(
    private readonly typeDeclarationService: TypeDeclarationService,
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly pathParameterShapeService: PathParameterShapeService,
  ) {}

  /**
   * Lists what about one method the writer cannot write: an HTTP verb the client has no helper for,
   * a part the SDK model could not describe (P1, D26), a carried F8 field that would change its
   * output, a body it does not send or read yet, a paginated multipart body, params sent in a cookie, a local name the method
   * cannot declare, and two params fields of one name.
   *
   * @param ownerPath - the dotted resource path, or `client` for a `$client` method.
   * @param method - the method.
   * @param model - the SDK model: its casing, for the local names of params fields, and its
   *   streaming handlers, which a configured JSON Lines stream must be able to yield through.
   * @param scope - every declared model, which a path parameter's type is followed through.
   * @returns the shapes, in that order. Its types are listed separately, by the type writer.
   */
  listMethodShapes(
    ownerPath: string,
    method: IMethodModel,
    model: ISdkModel,
    scope: ITypeScope,
  ): IUnwritableShape[] {
    const { casing } = model;
    const memberPath = `${ownerPath}.${method.name}`;
    const shape: MethodShapeFactory = (kind, reason, specPointer = method.specPointer) => ({
      ...toUnwritableShape(kind, specPointer, `method ${memberPath}: ${reason}`),
      subject: memberPath,
    });
    return [
      ...(clientHttpHelperMethods.includes(method.httpMethod)
        ? []
        : [shape(UnwritableShapeKind.httpMethod, `HTTP method ${method.httpMethod}`)]),
      ...method.unmodelledShapes.map(({ kind, specPointer }) =>
        shape(unwritableKindByUnmodelledKind[kind], descriptionByUnmodelledKind[kind], specPointer),
      ),
      ...this.listCarriedFieldShapes(method, shape),
      ...this.listBodyShapes(method, shape),
      ...this.listPaginatedUploadShapes(method, shape),
      ...this.listStreamingShapes(method, model.streamingHandlers, shape),
      ...this.listParameterShapes(method, shape),
      ...this.listContentParameterShapes(method, shape),
      ...this.pathParameterShapeService.listHeaderTypeShapes(method, shape, scope),
      ...this.pathParameterShapeService.listPathTypeShapes(method, shape, scope),
      ...this.listLocalNameShapes(method, casing, shape),
      ...this.listDuplicateFieldShapes(method, shape),
    ];
  }

  /**
   * Lists the carried F8 fields of a method that would change its TypeScript output before their
   * owner lands: the request or success response media type `x-stainless-only` keeps from
   * TypeScript, since choosing another one needs a non-JSON encoder (F15). Snippets and examples
   * change nothing here.
   */
  private listCarriedFieldShapes(
    method: IMethodModel,
    shape: MethodShapeFactory,
  ): IUnwritableShape[] {
    return [
      ...this.listExcludedMediaTypes(method.requestMediaTypes, method.requestMediaType).map(
        (mediaType) =>
          shape(
            UnwritableShapeKind.excludedMediaType,
            `x-stainless-only leaves TypeScript out of ${mediaType}, and choosing another media type is not written yet`,
          ),
      ),
      ...this.listExcludedMediaTypes(method.responseMediaTypes, method.responseMediaType).map(
        (mediaType) =>
          shape(
            UnwritableShapeKind.excludedResponseMediaType,
            `x-stainless-only leaves TypeScript out of the ${mediaType} response, and reading another media type is not written yet`,
          ),
      ),
    ];
  }

  /**
   * Lists the chosen media type when its `x-stainless-only` leaves TypeScript out.
   *
   * @param mediaTypes - a body's media types, `IMethodModel.requestMediaTypes` or `responseMediaTypes`.
   * @param chosen - the one the body is sent as, or `null` for no body.
   * @returns the chosen media type, or none.
   */
  private listExcludedMediaTypes(
    mediaTypes: readonly IMediaTypeModel[],
    chosen: string | null,
  ): string[] {
    return mediaTypes
      .filter(
        ({ mediaType, excludedTargets }) =>
          mediaType === chosen && excludedTargets.includes(typescriptTarget),
      )
      .map(({ mediaType }) => mediaType);
  }

  /**
   * Lists a request body the writer does not send yet: a JSON Lines body that is not NDJSON
   * (`application/jsonl`, `application/x-jsonl`; M2-Q22), or an optional NDJSON body (CF-TS shows
   * required ones only; task 497). JSON, multipart, form-urlencoded, binary,
   * text and NDJSON bodies are written (F15, M2b task 69, task 497), and so is every
   * response: JSON, binary and text ones (task 69), and event-stream and JSON Lines ones, as streams
   * or, when the method's streaming skips TypeScript, as an unread binary `Response` (task 73).
   *
   * @remarks
   * Without this, such a body would be written with no body parameter: code that compiles and
   * cannot work (P1).
   */
  private listBodyShapes(method: IMethodModel, shape: MethodShapeFactory): IUnwritableShape[] {
    const isOptionalNdjson =
      method.requestEncoding === RequestEncoding.ndjson && !method.isRequestBodyRequired;
    if (method.requestEncoding !== RequestEncoding.jsonl && !isOptionalNdjson) {
      return [];
    }
    const reason = isOptionalNdjson ? ' (an optional NDJSON body has no evidence)' : '';
    return [
      shape(
        UnwritableShapeKind.nonJsonRequestBody,
        `request body sent as ${method.requestMediaType ?? ''}${reason}`,
      ),
    ];
  }

  /**
   * Lists a streaming method (F14) in a form the writer does not write: a paginated stream, whose
   * page request cannot read events; a configured JSON Lines stream whose line loop reaches no
   * handler that yields, which would compile and yield nothing (only `data_starts_with` and
   * fallthrough handlers apply to a line, M2-Q41); and for a dual-mode method, a JSON Lines stream (its
   * `stream: true` request would be read as server-sent events), a non-streaming response that is
   * not JSON or is unwrapped from an envelope (its overloads type it as the plain JSON result), and
   * a `param_discriminator` that is no params field (the call reads it from the params argument).
   */
  private listStreamingShapes(
    method: IMethodModel,
    handlers: readonly IStreamingHandlerModel[],
    shape: MethodShapeFactory,
  ): IUnwritableShape[] {
    const streaming = findWrittenStreaming(method);
    if (streaming === null) {
      return [];
    }
    const reasons = [
      ...(method.pagination === null ? [] : ['paginated streaming method']),
      ...(streaming.isConfigured &&
      streaming.format === StreamFormat.jsonl &&
      !isLineYielded(handlers)
        ? ['JSON Lines stream with no handler that yields a line']
        : []),
      ...(streaming.paramDiscriminator === null
        ? []
        : this.listDualModeReasons(method, streaming.format, streaming.paramDiscriminator)),
    ];
    return reasons.map((reason) => shape(UnwritableShapeKind.streamingMethodShape, reason));
  }

  /**
   * Says why the writer cannot write a dual-mode streaming method, as `listStreamingShapes` lists.
   *
   * @param method - the method.
   * @param format - how it streams.
   * @param discriminator - its `param_discriminator`.
   * @returns the reasons; none when it is written.
   */
  private listDualModeReasons(
    method: IMethodModel,
    format: StreamFormat,
    discriminator: string,
  ): string[] {
    return [
      ...(format === StreamFormat.jsonl ? ['dual-mode JSON Lines stream'] : []),
      ...(method.responseKind === ResponseKind.json
        ? []
        : [`dual-mode stream whose non-streaming response is not JSON (${method.responseKind})`]),
      ...(method.responseEnvelopeProperty === null
        ? []
        : ['dual-mode stream whose non-streaming response is unwrapped from an envelope']),
      ...this.listDiscriminatorReasons(method, discriminator),
    ];
  }

  /**
   * Says why a dual-mode method's discriminator cannot switch it: it is no params field, or it is
   * not a boolean, which the split types would retype `boolean` against the spec (UNCONFIRMED).
   *
   * @param method - the method.
   * @param discriminator - its `param_discriminator`.
   * @returns the reason, or none.
   */
  private listDiscriminatorReasons(method: IMethodModel, discriminator: string): string[] {
    const field = findDiscriminatorField(method, discriminator);
    if (field === undefined) {
      return [`param_discriminator ${discriminator} is not a params field`];
    }
    const isBoolean =
      field.type.kind === TypeReferenceKind.primitive &&
      field.type.primitive === PrimitiveKind.boolean;
    return isBoolean ? [] : [`param_discriminator ${discriminator} is not a boolean`];
  }

  /**
   * Lists a paginated method whose body is multipart (F15). Its page is requested through
   * `requestAPIList` with plain options, which `multipartFormRequestOptions` cannot wrap, so the
   * body would be sent as JSON: code that compiles and cannot work (P1). A paginated binary, text
   * or form-urlencoded body is written, because its plain options already carry it.
   */
  private listPaginatedUploadShapes(
    method: IMethodModel,
    shape: MethodShapeFactory,
  ): IUnwritableShape[] {
    return method.pagination !== null && method.requestEncoding === RequestEncoding.multipart
      ? [
          shape(
            UnwritableShapeKind.paginatedMultipartBody,
            `paginated request body sent as ${method.requestMediaType ?? ''}, which the page request does not encode`,
          ),
        ]
      : [];
  }

  /**
   * Lists the query, path and header parameters written with `content` instead of `style`, which OpenAPI
   * sends as one string of that media type; the runtime writes a query object as bracketed keys
   * and a path parameter through `encodeURIComponent`, so sending one would be a silent
   * mis-encoding (P1, F19). A header parameter is sent through `toString()`, which would write an object as
   * `[object Object]`, so it is refused the same way. A query parameter with `application/json`
   * content is written, sent `JSON.stringify`d (ruling M2-Q46, D79), so it is not listed. Nor is a
   * header the client sends on every request (`isHeaderSentByMethod`, OD-59): the method never sends it.
   */
  private listContentParameterShapes(
    method: IMethodModel,
    shape: MethodShapeFactory,
  ): IUnwritableShape[] {
    return method.parameters
      .filter(
        (parameter) =>
          (parameter.location === ParameterLocation.query ||
            parameter.location === ParameterLocation.path ||
            isHeaderSentByMethod(parameter)) &&
          parameter.contentMediaType !== null,
      )
      .filter((parameter) => !isJsonContentQuery(parameter))
      .map(({ location, wireName, contentMediaType, specPointer }) =>
        shape(
          UnwritableShapeKind.contentSerialisedParameter,
          `${location} parameter ${wireName} is serialised with content (${contentMediaType ?? ''}), not style`,
          specPointer,
        ),
      );
  }

  /**
   * Lists the parameters the writer cannot place: params, or constants the SDK fills in, sent in a
   * cookie (F19, phase 2). A positional cookie parameter is one of them.
   */
  private listParameterShapes(method: IMethodModel, shape: MethodShapeFactory): IUnwritableShape[] {
    const { parameters } = method;
    const sentLocations = [
      ...listParamsLocations(parameters, method.paramsComposedModels),
      ...parameters
        .filter((parameter) => !isParamsField(parameter))
        .map(({ location }) => location),
    ];
    const unplacedLocations = [...new Set(sentLocations)].filter(
      (location) => !isParamsLocationWritten(location),
    );
    return unplacedLocations.length === 0
      ? []
      : [
          shape(
            UnwritableShapeKind.paramsLocation,
            `params sent in ${unplacedLocations.join(' and ')}`,
          ),
        ];
  }

  /**
   * Lists the parameters that would be a local the method cannot declare. Each positional argument,
   * the whole body included, is a local, and a destructured `params` argument binds each path
   * field, each query field beside a body, and each renamed field to one. A local must not be a
   * reserved word, a name the method already uses (`options`, the params argument, and `body` and
   * `query` beside a destructured one, ruling T37-a), or another parameter's local. Each is named like
   * `IParameterModel.name`. Not renamed: how Stainless renames them is UNCONFIRMED (D38).
   */
  private listLocalNameShapes(
    method: IMethodModel,
    casing: ICasingModel,
    shape: MethodShapeFactory,
  ): IUnwritableShape[] {
    const positional = method.parameters.filter(isPositionalArgument);
    const freeNames = this.listFreeArgumentNames(method);
    const takenNames = new Set<string>();
    const shapes: IUnwritableShape[] = [];
    for (const { name, specPointer } of [...positional, ...listBoundFields(method)]) {
      const local = this.typeScriptNamingService.toParameterName(name, casing);
      const isReserved = reservedLocalNames.has(local) && !freeNames.includes(local);
      if (isReserved || takenNames.has(local)) {
        shapes.push(
          shape(
            UnwritableShapeKind.unsafeLocalName,
            `parameter ${name} would be the local '${local}', which is reserved or already used in the method`,
            specPointer,
          ),
        );
      }
      takenNames.add(local);
    }
    return shapes;
  }

  /**
   * Lists the names a method's own code would use that this method leaves free: `params`, `body`
   * and `query` when the params argument is neither of them and is not destructured. A destructured
   * `params` argument declares `body` only for a `...body` rest of body fields, so a body sent whole,
   * positional or from its own params field (CF-M2c 1), may be named `body` beside it; a body
   * spread into its variants (`findSpreadBodyUnion`) is that `...body` rest, so it is not.
   */
  private listFreeArgumentNames(method: IMethodModel): string[] {
    const fields = method.parameters.filter(isParamsField);
    const locations = listParamsLocations(method.parameters, method.paramsComposedModels);
    const [location] = locations;
    if (isParamsDestructured(locations, fields)) {
      const isBodySentWhole =
        method.bodyParameterName !== null && findSpreadBodyUnion(method) === null;
      return isBodySentWhole ? [bodyArgument] : [];
    }
    const argument = location === undefined ? null : paramsArgumentByLocation.get(location);
    return methodLocalNames.filter((name) => name !== argument && name !== 'options');
  }

  /**
   * Lists the params fields that share a name with an earlier one, as a field renamed by
   * `x-stainless-param` to another field's name would: the params type would hold one key twice
   * (F21, UNCONFIRMED how Stainless resolves it). A query field and a body field of one name never
   * reach it: the written model keys them `query_<name>` and `body_<name>`
   * (`ParamsFieldNamingService`, TS-3), so only a duplicate TS-3 cannot name is listed, such as two
   * fields in one location, or one in the path or a header.
   */
  private listDuplicateFieldShapes(
    method: IMethodModel,
    shape: MethodShapeFactory,
  ): IUnwritableShape[] {
    const fields = method.parameters.filter(isParamsField);
    return fields.flatMap(({ name, wireName, specPointer }, index) => {
      const first = fields.find((other) => other.name === name);
      return first === undefined || fields.indexOf(first) === index
        ? []
        : [
            shape(
              UnwritableShapeKind.duplicateParamsField,
              `parameters ${first.wireName} and ${wireName} would both be the params field '${name}'`,
              specPointer,
            ),
          ];
    });
  }
}
