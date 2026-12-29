import type { IPublishManifest } from './i-publish-manifest.js';
import type { ISiteModel } from './i-site-model.js';

/** The mark of `status restore`, and the page it is on (F50, design part 3 §16.2, appendix §A, table `publication`). */
export interface IRestoredRow {
  /** The page's name. */
  name: string;
  /** Its revision now. */
  revision: number;
  /** When it was restored. */
  restoredAt: number;
  /** When it was caught up with the public page; `null` when it was not yet. */
  takenInAt: number | null;
}

/** What is public now. */
export interface IPublishedPage {
  /** `publish.json`. */
  manifest: IPublishManifest;
  /** The model it names. */
  model: ISiteModel;
}
