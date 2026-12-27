/**
 * Raised when the OpenAPI writer has code samples to write and is given no SDKJSON, although it asks
 * core for it: an internal fault, not something the user can fix.
 */
export class CodeSampleSdkJsonMissingException extends Error {
  constructor() {
    super(
      'The openapi target was asked to write code samples with no SDKJSON, which they are read from.',
    );
    this.name = 'CodeSampleSdkJsonMissingException';
  }
}
