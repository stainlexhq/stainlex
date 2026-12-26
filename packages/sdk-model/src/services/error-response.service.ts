import type { SpecPointerService } from '@stainlex/openapi';

import { toQuietSchemaContext } from '../constants/quiet-schema-context.constant.js';
import { toResponseSchemaPointer } from '../constants/response-schema-pointer.constant.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IErrorResponseModel } from '../interfaces/i-error-response-model.js';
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
   * Models an endpoint's error responses.
   *
   * @param endpoint - the endpoint.
   * @param context - the build context.
   * @returns the responses, in spec order.
   */
  buildErrorResponses(endpoint: IEndpoint, context: ISdkModelBuildContext): IErrorResponseModel[] {
    const { operation, specPointer } = endpoint;
    return this.endpointShapeService
      .resolveErrorResponses(operation, specPointer, toQuietSchemaContext(context))
      .map(({ description = '', body: { key, jsonSchema, schemaLocation } }) => ({
        status: key,
        description: description === '' ? null : description,
        schemaPointer:
          jsonSchema === null
            ? null
            : toResponseSchemaPointer(jsonSchema, schemaLocation, this.specPointerService),
      }));
  }
}
