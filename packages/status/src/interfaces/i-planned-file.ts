import type { IPublishDocument } from './i-publish-document.js';

/** A drawn file with what `publish.json` says about its content (F50, appendix §F). */
export interface IPlannedFile extends IPublishDocument {
  /** The SHA-256 of its bytes, in hexadecimal. */
  sha256: string;
}
