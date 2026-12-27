import type { OpenApiWriter } from '../services/openapi.writer.js';

/**
 * The services the target-openapi package wires up, handed to the composition root.
 */
export interface IOpenApiModule {
  /** The `openapi` target writer, to register with the target writer registry. */
  openApiWriter: OpenApiWriter;
}
