import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  ResponseKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IUnwritableShapeRow, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { renderSecurityArgument } from '../constants/auth-scheme-shapes.constant.js';
import {
  findResponseModuleTypeName,
  findScalarResponseText,
} from '../constants/method-responses.constant.js';
import { toHeaderArgument } from '../constants/header-parameters.constant.js';
import { readPathArguments, toPathTemplate } from '../constants/path-template.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { findShadowingParameter } from '../constants/request-options.constant.js';
import { orderRequestFields } from '../constants/request-field-order.constant.js';
import { verbByHttpMethod } from '../constants/resource-verbs.constant.js';
import { listParameterRefusals } from '../constants/unwritable-shape-rules.constant.js';
import { hasPositionalJsonBody } from '../constants/whole-body.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import { pythonMethodRefusalRows as methodRows } from '../constants/python-method-refusal-rows.constant.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonHeaderArgument } from '../interfaces/i-python-header-argument.js';
import type { IMethodBodySource } from '../interfaces/i-method-body-source.js';
import type { IMethodShapeReaders } from '../interfaces/i-method-shape-readers.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { IResourceMethodContext } from '../interfaces/i-resource-method-context.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import type { IResourcePageParts } from '../interfaces/i-resource-page-parts.js';
import type { IUploadBodyParts } from '../interfaces/i-upload-body-parts.js';
import type { PythonAnnotationService } from './python-annotation.service.js';
import type { PythonLayoutService } from './python-layout.service.js';

/**
 * Reads one resource method from the SDK model into what its Python is written from, and refuses
 * what no pinned SDK shows.
 *
 * @remarks
 * The shapes are the observed ones (`wiki/03-stainless-reference/python-output-observed-v1-2.md`,
 * topic 6):
 * - each argument takes its parameter's Python name (`toPythonName`): O writes a camelCase path
 *   parameter `agencyID` as `agency_id`, in the path template too (`O resources/agency.py:45,69@b90fe1f`),
 *   and a camelCase query parameter `latSpan` as `lat_span`, its params field keeping the wire name
 *   as its alias (`O resources/stops_for_location.py:48,94`,
 *   `types/stops_for_location_list_params.py:16@b90fe1f`; task 476). A body field is not cased: no
 *   pinned Python SDK shows a camelCase one (UNCONFIRMED);
 * - the path parameters are positional `str` arguments (`O resources/agency.py:45@b90fe1f`), but one
 *   the SDK model makes no positional parameter, a required keyword `str` argument
 *   (`A resources/beta/skills/versions.py:135@40155da`); the others are keyword-only, the required ones first, each group alphabetically
 *   (`orderRequestFields`, M7 parity round 1, which cites the pins); a header list
 *   comes after them all (`A resources/models.py:48,95@40155da`, task 478);
 * - the path is `path_template("/x/{name}", name=name)` with each placeholder renamed to its
 *   argument (`O resources/agency.py:69@b90fe1f`), or a plain string without path parameters
 *   (`I resources/embeddings.py:102@12b6674`);
 * - the keyword arguments travel as `query=` for a query (`O resources/arrival_and_departure.py:85@b90fe1f`)
 *   or as `body=` for a JSON body (`I resources/embeddings.py:103@12b6674`); a method that sends
 *   both splits them by location over its one params type, the query arguments before the body
 *   ones (`orderRequestFields`; `H resources/workspaces/sessions/messages.py:185-194,229-243@9be4f05`);
 * - the response is a declared model, passed as `cast_to` (`O resources/agency.py:73@b90fe1f`), or the
 *   page a paginated method returns (`ResourcePagePartsService`, task 434), or, task 436, a list or
 *   map response's alias (`findResponseAliasName`,
 *   `H resources/workspaces/workspaces.py:54,298,334@9be4f05`), task 477, an inline object's class
 *   (`findResponseClassName`, `O resources/current_time.py:17,51,58@b90fe1f`), `object` for a schema-less one or
 *   `str` for a plain string (`findScalarResponseText`), or `None` for one with no content
 *   (`UploadBodyService.readResponse`).
 *
 * Refused (`Unsupported/NotYetWritten`, UNCONFIRMED unless an owner is named): any other response
 * that is not a declared JSON model (another scalar, a union, a nullable one, an inline object of no
 * properties, a map `findResponseAliasName` does not alias or two composed models), as
 * the pinned SDKs write none; an HTTP verb the resource base does
 * not bind; a body `UploadBodyService` refuses; a cookie parameter, a header parameter other than a list written as A writes `betas` or an optional plain string (`isWrittenHeaderParameter`, tasks 478 and 1432; a header the client sends is left out by `listWrittenParameters`), two such header parameters, a positional parameter that is
 * not a scalar path parameter, a path parameter that is neither positional nor a scalar; a name Python does not take
 * once cased (a keyword; a body field is cased too since task 520-P-init), two parameters of one Python
 * name, or a wire name with a dot or a hyphen; a default sent by `x-stainless-useDefault`, which
 * no pinned Python SDK shows (task 425, re-owned on F22); a name a request option has (task 417); query and
 * body parameters together beside a stream or an upload (`assertSendsOneLocationBeside`); and the streams
 * `ResourceStreamPartsService` refuses.
 */
export class ResourceMethodPartsService {
  /**
   * @param pythonAnnotationService - types each argument and the response.
   * @param pythonLayoutService - names the params module and the response model's module.
   * @param readers - read the stream a param switches on, a body that is not JSON (and a binary or
   *   text response), and the page a paginated method returns.
   */
  constructor(
    private readonly pythonAnnotationService: PythonAnnotationService,
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly readers: IMethodShapeReaders,
  ) {}

  /**
   * Reads one method.
   *
   * @param method - the method, not excluded from Python.
   * @param context - the written models, and whether the method is the async twin's.
   * @returns its parts.
   * @throws UnwritableSdkModelException for a shape the writer does not write yet.
   */
  readMethodParts(method: IMethodModel, context: IResourceMethodContext): IResourceMethodParts {
    const { modelsByName, typesDirectory, casing } = context;
    const paramsTypeName = this.pythonLayoutService.findParamsTypeName(method, modelsByName);
    const paramsModulePath =
      paramsTypeName === null
        ? null
        : this.pythonLayoutService.toMethodParamsModulePath(typesDirectory, paramsTypeName, casing);
    const scope: IPythonTypeScope = {
      side: PythonTypeSide.argument,
      modelsByName,
      casing,
      subject: `method ${method.name}`,
      nestedClassModule: paramsModulePath?.join('.') ?? null,
      sortsRequestFields: context.sortsRequestFields,
    };
    const parameters = this.pythonLayoutService.listWrittenParameters(method);
    this.assertWritableParameters(method, parameters, context, scope);
    const { pathArgumentNames, pathTemplateArguments, keywordArguments } = this.readArguments(
      method,
      parameters,
      scope,
    );
    const page = this.readers.resourcePagePartsService.findPageParts(method, context, scope);
    const stream = this.readers.resourceStreamPartsService.findStreamParts(method, {
      pathArgumentNames,
      keywordArguments,
      scope,
    });
    const bodyParts = this.readBodyParts(
      method,
      { parameters, keywordArguments, context, scope },
      page,
    );
    const verb = this.requireVerb(method, scope);
    return {
      name: method.name,
      description: method.description ?? method.summary,
      isAsync: context.isAsync,
      verb,
      pathArgumentNames,
      pathTemplateArguments,
      path: toPathTemplate(method, parameters, scope.subject),
      keywordArguments,
      headerArguments: this.listHeaderArguments(parameters, scope),
      paramsModuleImport:
        paramsModulePath === null
          ? null
          : this.pythonLayoutService.toModuleImport(paramsModulePath),
      paramsTypeName,
      ...bodyParts,
      securityArgument: renderSecurityArgument(
        method.securityAlternatives,
        context.isPerEndpointSecurity,
      ),
      // The client has an idempotency header and the call is not a GET (F12 contract 7).
      hasIdempotencyKey: context.hasIdempotencyHeader && verb !== '_get',
      stream,
      page,
    };
  }

  /**
   * Reads the arguments: the path ones (`readPathArguments`) and the keyword ones. A keyword path
   * parameter is a keyword argument beside the sent ones, as H writes `workspace_id`
   * (`H resources/workspaces/peers/peers.py:71-76@9be4f05`), or beside a header list alone, as A
   * writes `skill_id` (`A resources/beta/skills/versions.py:131-135@40155da`).
   *
   * @throws UnwritableSdkModelException for keyword arguments sent with no params type to send them.
   */
  private readArguments(
    method: IMethodModel,
    parameters: readonly IParameterModel[],
    scope: IPythonTypeScope,
  ): Pick<
    IResourceMethodParts,
    'pathArgumentNames' | 'pathTemplateArguments' | 'keywordArguments'
  > {
    const pathArguments = readPathArguments(
      method,
      parameters,
      (type) => this.pythonAnnotationService.toAnnotation(type, scope).text,
    );
    const keywordArguments = this.listKeywordArguments(parameters, scope);
    const isSending = keywordArguments.some(({ location }) => location !== ParameterLocation.path);
    if (isSending && scope.nestedClassModule === null) {
      this.refuse(scope, methodRows.keywordArgumentsWithoutParams);
    }
    return { ...pathArguments, keywordArguments };
  }

  /**
   * Reads what the call sends and receives besides JSON: its upload, its binary or text response,
   * and so what it returns: that response, the page of a paginated method, the JSON Lines decoder,
   * or the declared model.
   */
  private readBodyParts(
    method: IMethodModel,
    source: IMethodBodySource,
    page: IResourcePageParts | null,
  ): Pick<
    IResourceMethodParts,
    'upload' | 'bodyResponse' | 'response' | 'castTo' | 'isJsonLinesStream'
  > {
    const { parameters, keywordArguments, context, scope } = source;
    const { uploadBodyService, resourceStreamPartsService } = this.readers;
    const upload = uploadBodyService.readBody({
      method,
      parameters,
      keywordArguments,
      arrayFormat: context.arrayFormat,
      scope,
    });
    this.assertSendsOneLocationBeside(method, upload, keywordArguments, scope);
    const bodyResponse = uploadBodyService.readResponse(method, context.isAsync, scope);
    const jsonLinesResponse = resourceStreamPartsService.findJsonLinesResponse(method, source);
    const response =
      bodyResponse?.response ??
      page?.returnType ??
      jsonLinesResponse ??
      this.toResponse(method, scope, context.typesDirectory);
    return {
      upload,
      bodyResponse,
      response,
      castTo: bodyResponse?.castTo ?? response,
      isJsonLinesStream: jsonLinesResponse !== null,
    };
  }

  /**
   * Refuses each parameter `assertWritableParameter` refuses, in order, then one that shadows a
   * request option (`assertNoShadowingParameter`), then a positional JSON body
   * (`hasPositionalJsonBody`, task 1433).
   */
  private assertWritableParameters(
    method: IMethodModel,
    parameters: readonly IParameterModel[],
    context: IResourceMethodContext,
    scope: IPythonTypeScope,
  ): void {
    parameters.forEach((parameter, index) =>
      this.assertWritableParameter(
        parameter,
        parameters.findIndex(({ name }) => name === parameter.name) !== index,
        scope,
      ),
    );
    this.assertNoShadowingParameter(method, parameters, context, scope);
    if (hasPositionalJsonBody(method, parameters)) {
      this.refuse(scope, methodRows.bodySentWhole);
    }
  }

  /**
   * Refuses a parameter whose argument no pinned SDK shows (see the class remarks), and one written
   * under the Python name of an earlier parameter (`fooBar` beside `foo_bar`), which the signature
   * would declare twice: no pinned SDK shows how Stainless tells them apart (UNCONFIRMED, task 476).
   *
   * @param parameter - the parameter, named as written.
   * @param isNameTaken - whether an earlier parameter is written under its name.
   * @param scope - the method, which a refusal names.
   * @throws UnwritableSdkModelException for such a parameter.
   */
  private assertWritableParameter(
    parameter: IParameterModel,
    isNameTaken: boolean,
    scope: IPythonTypeScope,
  ): void {
    const refusals = listParameterRefusals(
      parameter,
      isNameTaken,
      scope.modelsByName,
      scope.nestedClassModule,
    );
    const refusal = refusals.find(({ isRefused }) => isRefused);
    if (refusal !== undefined) {
      const { row, reason = row.reason } = refusal;
      this.refuse(scope, row, `parameter ${parameter.wireName}: ${reason}`);
    }
  }

  /**
   * Refuses a method with a parameter named after a request option (`findShadowingParameter`),
   * which `Python/RequestParamShadowsDefault` reports beside the refusal (task 417).
   *
   * @throws UnwritableSdkModelException for such a method.
   */
  private assertNoShadowingParameter(
    method: IMethodModel,
    parameters: readonly IParameterModel[],
    context: IResourceMethodContext,
    scope: IPythonTypeScope,
  ): void {
    const parameter = findShadowingParameter(method, parameters, context.hasIdempotencyHeader);
    if (parameter !== null) {
      this.refuse(
        scope,
        methodRows.requestOptionName,
        `parameter ${parameter.wireName}: the name of the request option ${parameter.name}`,
      );
    }
  }

  /** The keyword-only arguments, each typed for an argument, in request order (`orderRequestFields`). */
  private listKeywordArguments(
    parameters: readonly IParameterModel[],
    scope: IPythonTypeScope,
  ): IPythonArgument[] {
    const keywordArguments = parameters
      .filter(
        ({ isPositional, location }) => !isPositional && location !== ParameterLocation.header,
      )
      .map(({ name, type, isRequired, location, description }) => ({
        name,
        annotation: this.pythonAnnotationService.toAnnotation(type, scope),
        isRequired,
        location,
        description,
      }));
    return orderRequestFields(keywordArguments, scope.sortsRequestFields);
  }

  /**
   * The header arguments, each typed for an argument (`A resources/models.py:48@40155da`): one at
   * most, as no pinned SDK shows a method sending two (UNCONFIRMED).
   *
   * @throws UnwritableSdkModelException for two or more.
   */
  private listHeaderArguments(
    parameters: readonly IParameterModel[],
    scope: IPythonTypeScope,
  ): IPythonHeaderArgument[] {
    const headers = parameters.filter(({ location }) => location === ParameterLocation.header);
    if (headers.length > 1) {
      this.refuse(scope, methodRows.headerParameterCount);
    }
    return headers.map((header) =>
      toHeaderArgument(header, this.pythonAnnotationService.toAnnotation(header.type, scope)),
    );
  }

  /**
   * Refuses query and body arguments together beside a stream or a body that is not JSON: H sends
   * them together only from a plain JSON body (`H resources/workspaces/sessions/messages.py:229-243@9be4f05`), and no pinned SDK shows either
   * pairing (UNCONFIRMED).
   *
   * @param method - the method, which may stream.
   * @param upload - its body that is not JSON, or `null`.
   * @param keywordArguments - the method's keyword arguments.
   * @param scope - the method, which a refusal names.
   * @throws UnwritableSdkModelException for such a method.
   */
  private assertSendsOneLocationBeside(
    method: IMethodModel,
    upload: IUploadBodyParts | null,
    keywordArguments: readonly IPythonArgument[],
    scope: IPythonTypeScope,
  ): void {
    const isSendingBoth = [ParameterLocation.query, ParameterLocation.body].every((sent) =>
      keywordArguments.some(({ location }) => location === sent),
    );
    if (isSendingBoth && (method.streaming !== null || upload !== null)) {
      this.refuse(scope, methodRows.queryAndBody);
    }
  }

  /**
   * The resource base's verb for the method's HTTP method.
   *
   * @throws UnwritableSdkModelException for a verb the base does not bind.
   */
  private requireVerb(method: IMethodModel, scope: IPythonTypeScope): string {
    return (
      verbByHttpMethod.get(method.httpMethod) ??
      this.refuse(
        scope,
        methodRows.httpVerb,
        `the HTTP verb ${method.httpMethod}, which the resource base does not bind`,
      )
    );
  }

  /**
   * What the response is read as: its alias or inline object's class (imported from its module),
   * `object` for a schema-less one, or the declared model and its import.
   *
   * @param typesDirectory - the `types/` package of the method's resource, where an alias is.
   * @throws UnwritableSdkModelException for any other response.
   */
  private toResponse(
    method: IMethodModel,
    scope: IPythonTypeScope,
    typesDirectory: readonly string[],
  ): IPythonAnnotation {
    const typeName = findResponseModuleTypeName(method);
    if (typeName !== null) {
      const modulePath = this.pythonLayoutService.toMethodResponseModulePath(
        typesDirectory,
        typeName,
        scope.casing,
      );
      return {
        text: typeName,
        imports: [{ module: modulePath.join('.'), name: typeName, isPackageModule: true }],
      };
    }
    const scalarText = findScalarResponseText(method);
    return scalarText === null
      ? this.toModelResponse(method, scope)
      : { text: scalarText, imports: [] };
  }

  /**
   * The declared model the response is read as, and its import.
   *
   * @throws UnwritableSdkModelException for any other response.
   */
  private toModelResponse(method: IMethodModel, scope: IPythonTypeScope): IPythonAnnotation {
    const { responseType } = method;
    const isJson = method.responseKind === ResponseKind.json || method.streaming !== null;
    const isDeclaredModel =
      responseType?.kind === TypeReferenceKind.model &&
      !responseType.isNullable &&
      scope.modelsByName.has(responseType.name);
    if (!isJson || !isDeclaredModel || method.responseEnvelopeProperty !== null) {
      return this.refuse(scope, methodRows.responseNotModel);
    }
    return this.pythonAnnotationService.toAnnotation(responseType, {
      ...scope,
      side: PythonTypeSide.model,
    });
  }

  /**
   * Refuses a shape the writer does not write yet, through its refusal registry row.
   *
   * @param scope - where the shape is written: its subject names the refused shape.
   * @param row - the row.
   * @param reason - the specific reason, when it names more than the row's.
   * @throws UnwritableSdkModelException always.
   */
  private refuse(
    scope: IPythonTypeScope,
    row: IUnwritableShapeRow,
    reason: string = row.reason,
  ): never {
    throw new UnwritableSdkModelException(pythonTarget, scope.subject, reason, row);
  }
}
