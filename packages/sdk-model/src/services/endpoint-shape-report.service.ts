import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IOpenApiParameter, SpecPointerService } from '@stainlex/openapi';

import { bodilessHttpMethods, parameterLocationByIn } from '../constants/openapi.constant.js';
import { HttpMethod } from '../enums/http-method.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';

/**
 * Reports the parts of a bound endpoint the SDK model drops or cannot type, so none goes silently
 * (P12, design §3C); `EndpointShapeService` reads the parts.
 */
export class EndpointShapeReportService {
  /**
   * @param specPointerService - writes the pointer each finding sits at.
   * @param schemaDiagnosticService - raises each spec-shape finding once per build.
   */
  constructor(
    private readonly specPointerService: SpecPointerService,
    private readonly schemaDiagnosticService: SchemaDiagnosticService,
  ) {}

  /**
   * Reports the parts of a bound endpoint the SDK model drops or cannot type, so none is dropped
   * silently (P12, design §3C). Each finding is raised once per build, at its node.
   *
   * @param endpoint - an endpoint a method is bound to.
   * @param context - the spec, the collector and the findings already raised.
   * @remarks
   * - A parameter with no `in`, or one that is not `path`, `query`, `header` or `cookie` (a 3.0
   *   `in: body`), is `Parameter/InvalidLocation` and one with no `name` `Parameter/MissingName`
   *   (Warnings): either is ignored. One with no `schema` is `Parameter/MissingSchema` (Warning) and
   *   typed `string`. A Swagger 2 `in: body` never reaches here: the upgrade moves it to
   *   `requestBody`.
   * - A `requestBody` with no `content`, or an empty one, is `Method/RequestBodyWithoutContent`
   *   (Error): the method has no body.
   * - A `requestBody` on a `GET` or `HEAD` is `Method/RequestBodyNotSupported` (Warning), at the
   *   operation: the method is kept with no body (T14).
   * - An operation whose only response is `default` is `Response/OnlyDefaultResponse` (Error): it
   *   has no success response to type (UNCONFIRMED, D38: Stainless's handling is undocumented).
   * - A JSON success response with no schema is `Schema/TypeMissing` (Warning): it is typed
   *   `unknown`. On a `DELETE` it is not reported: the method returns nothing (erratum 40-R2), so
   *   nothing is typed `unknown` (ruling R20; every other verb is UNCONFIRMED, proof-plan ruling
   *   P3).
   */
  reportSpecShapes(endpoint: IEndpoint, context: ISpecContext): void {
    for (const { node: parameter, specPointer } of endpoint.parameters) {
      this.reportParameterShape(parameter, specPointer, context);
    }
    this.reportIgnoredBody(endpoint, context);
    const { requestBody } = endpoint;
    if (requestBody !== null && requestBody.mediaType === null) {
      this.schemaDiagnosticService.report(context, {
        code: 'Method/RequestBodyWithoutContent',
        severity: DiagnosticSeverity.error,
        message: `The request body of ${endpoint.key} has no content, so the method has no body.`,
        jsonPointer: requestBody.specPointer,
        fix: 'Describe the body under content, for example application/json with a schema, or remove requestBody.',
      });
    }
    const statuses = Object.keys(endpoint.operation.responses ?? {});
    if (statuses.length === 1 && statuses[0] === 'default') {
      this.schemaDiagnosticService.report(context, {
        code: 'Response/OnlyDefaultResponse',
        severity: DiagnosticSeverity.error,
        message: `${endpoint.key} declares only a default response, so it has no success response to type.`,
        jsonPointer: this.specPointerService.childOf(endpoint.specPointer, 'responses'),
        fix: "Declare the success status, such as '200', with its content.",
      });
    }
    if (endpoint.httpMethod !== HttpMethod.delete) {
      this.reportUntypedSuccess(endpoint, context);
    }
  }

  /**
   * Reports an `x-stainless-param` name on the schema of a request body sent whole, when the method
   * has no params type for it to name: not honoured, rather than dropped (P1). Owner F8 (phase 2).
   *
   * @param jsonPointer - the key's pointer, from `MethodTypeNamingService.locateParamsExtension`.
   * @param context - the spec, the collector and the findings already raised.
   */
  reportUnusedParamsName(jsonPointer: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
      message:
        'x-stainless-param is not honoured yet: the request body is sent whole, as one argument, so no params type takes its name.',
      detail: 'Owner: F8 (phase 2).',
      jsonPointer,
      fix: "Remove x-stainless-param, or name the argument with the method's body_param_name.",
    });
  }

  /**
   * Reports a `requestBody` on a `GET` or `HEAD`, which `EndpointAccountingService.listEndpoints`
   * leaves out: the method is kept, and the body is neither in its signature, nor sent, nor tested
   * (ruling T14, 2026-11-05). Stainless raises this Warning for a GET with a body; that it also drops
   * the body, and its handling of a HEAD, are UNCONFIRMED.
   */
  private reportIgnoredBody(endpoint: IEndpoint, context: ISpecContext): void {
    if (
      endpoint.operation.requestBody === undefined ||
      !bodilessHttpMethods.includes(endpoint.httpMethod)
    ) {
      return;
    }
    const verb = endpoint.httpMethod.toUpperCase();
    this.schemaDiagnosticService.report(context, {
      code: 'Method/RequestBodyNotSupported',
      severity: DiagnosticSeverity.warning,
      message: `${endpoint.key} declares a request body, which a ${verb} request cannot send, so the method takes no body.`,
      jsonPointer: endpoint.specPointer,
      fix: `Send the body's fields as query parameters, or declare the operation under a method that takes a body.`,
    });
  }

  /** Reports a JSON success response with no schema, which is typed `unknown`. */
  private reportUntypedSuccess(endpoint: IEndpoint, context: ISpecContext): void {
    const { successResponse } = endpoint;
    const mediaType = successResponse?.mediaType ?? null;
    if (
      successResponse?.isJson !== true ||
      successResponse.jsonSchema !== null ||
      mediaType === null
    ) {
      return;
    }
    this.schemaDiagnosticService.report(context, {
      code: 'Schema/TypeMissing',
      severity: DiagnosticSeverity.warning,
      message: `The ${successResponse.key} response of ${endpoint.key} is ${mediaType} with no schema, so it is typed unknown.`,
      jsonPointer: this.specPointerService.format([
        ...(this.specPointerService.parse(successResponse.specPointer) ?? []),
        'content',
        mediaType,
      ]),
      fix: 'Add a schema to the media type.',
    });
  }

  /** Reports one parameter the SDK model ignores, or types `string` for want of a schema. */
  private reportParameterShape(
    parameter: IOpenApiParameter,
    specPointer: string,
    context: ISpecContext,
  ): void {
    const name = parameter.name === undefined ? 'A parameter' : `Parameter ${parameter.name}`;
    const isLocated = parameterLocationByIn.has(parameter.in ?? '');
    if (!isLocated) {
      this.schemaDiagnosticService.report(context, {
        code: 'Parameter/InvalidLocation',
        severity: DiagnosticSeverity.warning,
        message: `${name} has ${parameter.in === undefined ? 'no in' : `in: ${parameter.in}`}, which is not path, query, header or cookie, so it is ignored.`,
        jsonPointer: specPointer,
        fix: 'Set in to path, query, header or cookie; a 3.x request body goes under requestBody.',
      });
    }
    if (parameter.name === undefined) {
      this.schemaDiagnosticService.report(context, {
        code: 'Parameter/MissingName',
        severity: DiagnosticSeverity.warning,
        message: 'A parameter has no name, so it is ignored.',
        jsonPointer: specPointer,
        fix: 'Add the name the parameter travels as.',
      });
    } else if (isLocated) {
      this.reportMissingSchema(parameter, name, specPointer, context);
    }
  }

  /**
   * Reports a parameter with no schema, its own or under its `content` media type, which is typed
   * `string`.
   */
  private reportMissingSchema(
    parameter: IOpenApiParameter,
    name: string,
    specPointer: string,
    context: ISpecContext,
  ): void {
    const contentSchemas = Object.values(parameter.content ?? {}).filter(
      ({ schema }) => schema !== undefined,
    );
    if (parameter.schema !== undefined || contentSchemas.length > 0) {
      return;
    }
    const whereMissing =
      parameter.content === undefined ? ' has no schema' : "'s content has no schema";
    this.schemaDiagnosticService.report(context, {
      code: 'Parameter/MissingSchema',
      severity: DiagnosticSeverity.warning,
      message: `${name}${whereMissing}, so it is typed string.`,
      jsonPointer: specPointer,
      fix: 'Add a schema, or a schema under its content media type.',
    });
  }
}
