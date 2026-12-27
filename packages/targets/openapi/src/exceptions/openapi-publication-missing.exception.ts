/**
 * Raised when the OpenAPI writer is given an SDK model that says nothing about what to publish,
 * although `targets.openapi` is what selects the writer: an internal fault, not something the user can
 * fix.
 */
export class OpenApiPublicationMissingException extends Error {
  constructor() {
    super('The openapi target was asked to write a spec, but the SDK model has none to publish.');
    this.name = 'OpenApiPublicationMissingException';
  }
}
