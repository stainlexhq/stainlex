import type { ISiteModel } from './i-site-model.js';

/** Which old files to draw (F50, design part 1 §5.1). */
export interface IOldDocumentRequest {
  /** The public model. What it draws is not old. */
  model: ISiteModel;
  /** The same page with every public event there is. */
  history: ISiteModel;
  /** The keys that are published now. A month among them keeps its page, even when its last event was deleted. */
  publishedKeys: readonly string[];
  /** Whether a file is to be drawn, by its key. */
  isWanted: (key: string) => boolean;
}
