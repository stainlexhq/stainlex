import type { SpecPointerService } from '@stainlex/openapi';

import { toQuietSchemaContext } from '../constants/quiet-schema-context.constant.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IErrorResponseModel } from '../interfaces/i-error-response-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { EndpointShapeService } from './endpoint-shape.service.js';
import type { TypeReferenceService } from './type-reference.service.js';

/**
 * Models the error responses an operation declares, for the documentation (F45, R68, M20 task 1573).
 *
 * @remarks
 * No SDK writes a type for an error's body, so nothing here raises a finding or claims a name: a spec with an untidy
 * error schema builds as it did before the docs showed it.
 */
export class ErrorResponseService {
  /**
   * @param endpointShapeService - reads the responses, through any `$ref`.
   * @param typeReferenceService - types each body.
   * @param specPointerService - writes the pointer of each body's schema.
   */
  constructor(
    private readonly endpointShapeService: EndpointShapeService,
    private readonly typeReferenceService: TypeReferenceService,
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
    const quietContext = {
      ...toQuietSchemaContext(context),
      direction: SchemaDirection.response,
    };
    return this.endpointShapeService
      .resolveErrorResponses(operation, specPointer, quietContext)
      .map(({ description = '', body }) => {
        const { key, jsonSchema, schemaLocation } = body;
        const status = { status: key, description: description === '' ? null : description };
        if (jsonSchema === null) {
          return { ...status, type: null, schemaPointer: null };
        }
        const reference = jsonSchema.$ref;
        return {
          ...status,
          type: this.typeReferenceService.buildTypeReference(
            jsonSchema,
            quietContext,
            schemaLocation,
          ),
          schemaPointer:
            reference?.startsWith('#') === true
              ? reference.slice(1)
              : this.specPointerService.format(schemaLocation),
        };
      });
  }
}
