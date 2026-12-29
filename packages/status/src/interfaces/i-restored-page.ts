import type { IPublishManifest } from './i-publish-manifest.js';
import type { ISiteModel } from './i-site-model.js';

/** The mark of `status restore`, and the page it is on (F50, design part 3 §16.2, appendix §A, table `publication`). */
export interface IRestoredRow {
  /** The page's name. */
  name: string;
  /** When it was restored. */
  restoredAt: number;
  /** When it was caught up with the public page; `null` when it was not yet. */
  takenInAt: number | null;
  /** The change that `publish.json` named when what is public was taken back; `null` before that. */
  takenBackChangeMark: string | null;
  /** What was changed here after this revision, and before the restore, was changed in an old copy; `null` when nothing was. */
  ownAfterRevision: number | null;
}

/** What is public now. */
export interface IPublishedPage {
  /** `publish.json`. */
  manifest: IPublishManifest;
  /** The model it names. */
  model: ISiteModel;
  /** The revision here of the change that `publish.json` names; `null` when this database does not have it. */
  editionRevision: number | null;
}
