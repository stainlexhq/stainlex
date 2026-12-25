/**
 * Raised when the docs writer is given no SDKJSON, although it always asks core for it: an internal
 * fault, not something the user can fix.
 */
export class SdkJsonMissingException extends Error {
  constructor() {
    super(
      'The docs target was asked to write a site with no SDKJSON, which every page is rendered from.',
    );
    this.name = 'SdkJsonMissingException';
  }
}
