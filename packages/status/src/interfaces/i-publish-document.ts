import type { PublishStage } from '../enums/publish-stage.enum.js';

/** One file of the page as it was drawn, not yet in the store (F50, design part 1 §5.1, appendix §E). */
export interface IPublishDocument {
  /** Its key in the store, such as `index.html`. */
  key: string;
  /** Its bytes. */
  body: Uint8Array<ArrayBuffer>;
  /** When it is written. */
  stage: PublishStage;
}
