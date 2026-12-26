import {
  findSuccessStatus,
  type IDocumentedSchemas,
  type IErrorResponseModel,
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  ResponseKind,
} from '@stainlex/sdk-model';
import {
  type ISdkJsonDeclaration,
  type ISdkJsonDeclarationRequest,
  type ISdkJsonDeclarationWriter,
  type ISdkJsonHttpMethodDeclaration,
  type ISdkJsonLocatedMethod,
  type ISdkJsonTypeDeclaration,
  sdkJsonHttpLanguage,
  toFieldDocumentation,
} from '@stainlex/writer-kit';

import { toErrorDeclarationPath } from '../constants/error-declaration-path.constant.js';
import { toHttpTypeText } from '../constants/http-type-text.constant.js';
import { unmodelledBodyTexts } from '../constants/unmodelled-body-text.constant.js';
import type { IHttpDeclarationWalk } from '../interfaces/i-http-declaration-walk.js';
import type { IHttpResponseRow } from '../interfaces/i-http-response-row.js';
import type { HttpObjectPartService } from './http-object-part.service.js';
import type { HttpTypeDeclarationService } from './http-type-declaration.service.js';

/** The places a parameter is sent in, in page order; the body follows them. */
const parameterPlaces: readonly ParameterLocation[] = [
  ParameterLocation.path,
  ParameterLocation.query,
  ParameterLocation.header,
  ParameterLocation.cookie,
];

/** What is written of a response that has no JSON type. */
const bodyTexts: ReadonlyMap<ResponseKind, string> = new Map([
  [ResponseKind.binary, 'file'],
  [ResponseKind.text, 'string'],
]);

/** What is written of a response without a body. */
const noBodyText = 'no body';

/**
 * Writes `decls.http` in SDKJSON: every documented method and every model as the HTTP API has them (F45, R59, M20 task
 * 1572).
 *
 * @remarks
 * - **The wire, not an SDK.** Names are those on the wire, a parameter is required when the API says so, and nothing a
 *   target skips is left out. The response is the server's: the envelope an SDK unwraps, the page an SDK iterates.
 * - **Parameters** are grouped by place, one row for each of `path`, `query`, `header`, `cookie` and `body` that has
 *   any. A body that is not an object is the `body` row itself. One the SDK model cannot describe is a row that says so.
 * - **Responses** carry their status and media type; one without a body, and a lone `default`, have a row too.
 * - **Order.** The methods in the request's order, then the models, parameters, responses and errors, each before what
 *   is below it (P3).
 */
export class HttpDeclarationWriter implements ISdkJsonDeclarationWriter {
  /**
   * @param httpTypeDeclarationService - declares the types.
   * @param httpObjectPartService - lists the fields of the models a body composes.
   */
  constructor(
    private readonly httpTypeDeclarationService: HttpTypeDeclarationService,
    private readonly httpObjectPartService: HttpObjectPartService,
  ) {}

  /** {@inheritDoc ISdkJsonDeclarationWriter.writeDeclarations} */
  writeDeclarations(request: ISdkJsonDeclarationRequest): readonly ISdkJsonDeclaration[] {
    const { model, methods, models } = request;
    const walk: IHttpDeclarationWalk = {
      modelPaths: new Map(
        models.map(({ definition, stainlessPath }) => [definition.name, stainlessPath]),
      ),
      definitions: new Map(model.models.map((definition) => [definition.name, definition])),
      documentedSchemas: model.documentedSchemas,
      types: new Map(),
      sharedChildren: new Map(),
    };
    for (const { definition, stainlessPath } of models) {
      this.httpTypeDeclarationService.addModel(definition, `${stainlessPath} > (schema)`, walk);
    }
    const written = methods.map((method) => this.buildMethod(method, walk));
    methods.forEach(({ located }) => this.addErrors(located.method, walk));
    for (const path of walk.sharedChildren.keys()) {
      this.shareChildren(path, walk);
    }
    return [...written, ...walk.types.values()];
  }

  /** Declares a method, what it takes and what the server responds with. */
  private buildMethod(
    { located: { method }, stainlessPath }: ISdkJsonLocatedMethod,
    walk: IHttpDeclarationWalk,
  ): ISdkJsonHttpMethodDeclaration {
    return {
      kind: 'HttpDeclFunction',
      stainlessPath,
      ident: method.name,
      paramsChildren: [
        ...parameterPlaces.flatMap((place) =>
          this.addPlace(
            place,
            method.parameters.filter(({ location }) => location === place),
            stainlessPath,
            walk,
          ),
        ),
        ...this.addBody(method, stainlessPath, walk),
      ],
      responseChildren: listResponses(method, walk.documentedSchemas).map(
        ({ type, typeText, ...row }, index) =>
          this.httpTypeDeclarationService.addType(
            {
              stainlessPath: `${stainlessPath} > (response)${index === 0 ? '' : ` ${index + 1}`}`,
              text: typeText,
              typeText,
              ...row,
            },
            type,
            walk,
          ),
      ),
    };
  }

  /** Declares the bodies of a method's error responses, each schema once however many methods share it. */
  private addErrors({ errorResponses }: IMethodModel, walk: IHttpDeclarationWalk): void {
    for (const { schemaPointer } of errorResponses) {
      const path = schemaPointer === null ? null : toErrorDeclarationPath(schemaPointer);
      const type =
        schemaPointer === null || path === null || walk.types.has(path)
          ? null
          : walk.documentedSchemas.buildType(schemaPointer);
      if (type !== null && path !== null) {
        const typeText = toHttpTypeText(type);
        this.httpTypeDeclarationService.addType(
          { stainlessPath: path, text: typeText, typeText },
          type,
          walk,
        );
      }
    }
  }

  /** Declares the parameters sent in one place, under a row for the place; none when it has none. */
  private addPlace(
    place: ParameterLocation,
    parameters: readonly IParameterModel[],
    methodPath: string,
    walk: IHttpDeclarationWalk,
  ): string[] {
    if (parameters.length === 0) {
      return [];
    }
    const path = `${methodPath} > (param) ${place}`;
    this.httpTypeDeclarationService.addDeclaration(
      {
        kind: 'HttpDeclReference',
        stainlessPath: path,
        ident: place,
        text: place,
        optional: parameters.every(({ isRequired }) => !isRequired),
        children: [],
      },
      walk,
      () => ({
        children: parameters.map((parameter) =>
          this.httpTypeDeclarationService.addField(parameter, path, walk),
        ),
      }),
    );
    return [path];
  }

  /** Declares the request body: its fields, or its type when it is sent whole; none when there is no body. */
  private addBody(method: IMethodModel, methodPath: string, walk: IHttpDeclarationWalk): string[] {
    const fields = method.parameters.filter(({ location }) => location === ParameterLocation.body);
    const [unmodelled] = method.unmodelledShapes;
    const about = {
      mediaType: method.requestMediaType ?? undefined,
      ...(unmodelled === undefined ? {} : { docstring: unmodelledBodyTexts[unmodelled.kind] }),
    };
    const whole = fields.find(({ wireName }) => wireName === method.bodyParameterName);
    const path = `${methodPath} > (param) ${ParameterLocation.body}`;
    if (whole !== undefined) {
      const typeText = toHttpTypeText(whole.type);
      this.httpTypeDeclarationService.addType(
        {
          stainlessPath: path,
          ident: ParameterLocation.body,
          text: `${ParameterLocation.body}: ${typeText}`,
          typeText,
          optional: !whole.isRequired,
          ...toFieldDocumentation(whole, sdkJsonHttpLanguage),
          ...about,
        },
        whole.type,
        walk,
      );
      return [path];
    }
    const composedModels = method.paramsComposedModels;
    if (fields.length === 0 && composedModels.length === 0) {
      return unmodelled === undefined ? [] : [this.addUnmodelledBody(method, path, about, walk)];
    }
    const composedFields = this.httpObjectPartService
      .listFields(
        { properties: [], composedModels, objectConstraints: method.paramsObjectConstraints },
        walk,
      )
      .filter(({ wireName }) => fields.every((field) => field.wireName !== wireName));
    this.httpTypeDeclarationService.addDeclaration(
      {
        kind: 'HttpDeclReference',
        stainlessPath: path,
        ident: ParameterLocation.body,
        text: `${ParameterLocation.body}: object`,
        typeText: 'object',
        optional: !method.isRequestBodyRequired,
        ...about,
        children: [],
      },
      walk,
      () => ({
        children: [
          ...[...composedFields, ...fields].map((field) =>
            this.httpTypeDeclarationService.addField(field, path, walk),
          ),
          ...this.httpTypeDeclarationService.addComposedParts(composedModels, path, walk),
        ],
      }),
    );
    return [path];
  }

  /** Declares a request body the SDK model cannot describe, so the page says there is one. */
  private addUnmodelledBody(
    method: IMethodModel,
    stainlessPath: string,
    about: Partial<ISdkJsonTypeDeclaration>,
    walk: IHttpDeclarationWalk,
  ): string {
    const ident = ParameterLocation.body;
    return this.httpTypeDeclarationService.addType(
      {
        stainlessPath,
        ident,
        text: `${ident}: any`,
        typeText: 'any',
        optional: !method.isRequestBodyRequired,
        ...about,
      },
      null,
      walk,
    );
  }

  /** Gives a declaration typed by a model that model's children, a model's alias's first. */
  private shareChildren(path: string, walk: IHttpDeclarationWalk): void {
    const source = walk.sharedChildren.get(path);
    if (source === undefined) {
      return;
    }
    walk.sharedChildren.delete(path);
    this.shareChildren(source, walk);
    const declaration = walk.types.get(path);
    const shared = walk.types.get(source);
    if (declaration !== undefined && shared !== undefined) {
      const { children, childrenParentSchema } = shared;
      walk.types.set(path, {
        ...declaration,
        children,
        ...(childrenParentSchema === undefined ? {} : { childrenParentSchema }),
      });
    }
  }
}

/** Lists what the server responds with: its body as it is sent, and the stream it can send instead. */
function listResponses(
  method: IMethodModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow[] {
  const { streaming, unconfiguredEventStream, undecidedResponse } = method;
  if (undecidedResponse !== null) {
    return [toUndecidedRow(undecidedResponse, documentedSchemas)];
  }
  const status = findSuccessStatus(method.responseStatuses);
  const stream = streaming ?? unconfiguredEventStream;
  const mediaType = method.responseMediaType ?? undefined;
  if (stream === null) {
    return listBodies(method, documentedSchemas, status);
  }
  const { eventType, paramDiscriminator } = stream;
  const row = { typeText: `stream of ${toHttpTypeText(eventType)}`, type: eventType, status };
  return paramDiscriminator === null
    ? [{ ...row, mediaType }]
    : [...listBodies(method, documentedSchemas, status), { ...row, mediaType: undefined }];
}

/** Lists the body of a response that is no stream, one without a body among them; none when no success is declared. */
function listBodies(
  method: IMethodModel,
  documentedSchemas: IDocumentedSchemas,
  status: string | undefined,
): IHttpResponseRow[] {
  const { responseEnvelopePointer, responseKind, responseMediaType } = method;
  const type =
    responseEnvelopePointer === null
      ? method.responseType
      : documentedSchemas.buildType(responseEnvelopePointer);
  if (type === null && status === undefined) {
    return [];
  }
  const bodyText = responseMediaType === null ? noBodyText : (bodyTexts.get(responseKind) ?? 'any');
  const typeText = type === null ? bodyText : toHttpTypeText(type);
  return [{ typeText, type, status, mediaType: responseMediaType ?? undefined }];
}

/** Describes a `default` response that may be the success. */
function toUndecidedRow(
  { status, mediaType, description, schemaPointer }: IErrorResponseModel,
  documentedSchemas: IDocumentedSchemas,
): IHttpResponseRow {
  const type = schemaPointer === null ? null : documentedSchemas.buildType(schemaPointer);
  const bodyText = mediaType === null ? noBodyText : 'any';
  return {
    typeText: type === null ? bodyText : toHttpTypeText(type),
    type,
    status,
    mediaType: mediaType ?? undefined,
    docstring: description ?? undefined,
  };
}
