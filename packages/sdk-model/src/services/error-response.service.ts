import type { SpecPointerService } from '@stainlex/openapi';

import { isDefaultUndecided, listErrorStatuses } from '../constants/openapi.constant.js';
import { toQuietSchemaContext } from '../constants/quiet-schema-context.constant.js';
import { toResponseSchemaPointer } from '../constants/response-schema-pointer.constant.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IErrorResponseModel } from '../interfaces/i-error-response-model.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { EndpointShapeService } from './endpoint-shape.service.js';

/**
 * Models the error responses an operation declares, for the documentation (F45, R68, M20 task 1573).
 *
 * @remarks
 * No SDK writes a type for an error's body, so none is built here: the model says where the schema is, and
 * `IDocumentedSchemas` types it when `sdk.json` is written (R76). Nothing here raises a finding either: a spec with an
 * untidy error response builds as it did before the docs showed it.
 */
export class ErrorResponseService {
  /**
   * @param endpointShapeService - reads the responses, through any `$ref`.
   * @param specPointerService - writes the pointer of each body's schema.
   */
  constructor(
    private readonly endpointShapeService: EndpointShapeService,
    private readonly specPointerService: SpecPointerService,
  ) {}

  /**
   * Models an endpoint's error responses, and its `default` one when nothing says whether that is an error.
   *
   * @param endpoint - the endpoint.
   * @param context - the build context.
   * @returns the error responses, in spec order, and the undecided one.
   */
  buildErrorResponses(
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): Pick<IMethodModel, 'errorResponses' | 'undecidedResponse'> {
    const statuses = Object.keys(endpoint.operation.responses ?? {});
    const undecided = isDefaultUndecided(statuses) ? ['default'] : [];
    return {
      errorResponses: this.buildResponses(endpoint, listErrorStatuses(statuses), context),
      undecidedResponse: this.buildResponses(endpoint, undecided, context)[0] ?? null,
    };
  }

  /** Models the responses of some statuses. */
  private buildResponses(
    { operation, specPointer }: IEndpoint,
    statuses: readonly string[],
    context: ISdkModelBuildContext,
  ): IErrorResponseModel[] {
    if (statuses.length === 0) {
      return [];
    }
    return this.endpointShapeService
      .resolveResponses(operation, statuses, specPointer, toQuietSchemaContext(context))
      .map(({ description = '', body: { key, mediaType, jsonSchema, schemaLocation } }) => ({
        status: key,
        mediaType,
        description: description === '' ? null : description,
        schemaPointer:
          jsonSchema === null
            ? null
            : toResponseSchemaPointer(jsonSchema, schemaLocation, this.specPointerService),
      }));
  }
}
