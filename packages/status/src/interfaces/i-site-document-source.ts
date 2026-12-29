import type { IPublishDocument } from './i-publish-document.js';
import type { ISiteModel } from './i-site-model.js';

/** Draws the files readers get (F50, design part 1 §5.1, appendix §E). */
export interface ISiteDocumentSource {
  /**
   * Draws every file of the page but `site/<hash>.json`, `publish.json` and `live.json`, which the pass makes itself.
   *
   * @param model - the public model, the only thing a file may be drawn from.
   * @returns the files, each key once. The same model gives the same bytes: no clock, no randomness.
   */
  createDocuments(model: ISiteModel): Promise<IPublishDocument[]>;
}
