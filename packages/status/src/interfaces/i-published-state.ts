import type { IPublishManifest } from './i-publish-manifest.js';

/** What a pass finds in the store when it begins (F50, design part 1 §5.1, step 1). */
export interface IPublishedState {
  /** What is live; `null` when nothing is, or when `publish.json` cannot be read as one. */
  manifest: IPublishManifest | null;
  /** The entity tag of `publish.json`, the condition of the commit; `null` when there is no such file. */
  entityTag: string | null;
}
