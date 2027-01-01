import type { EmergencyFile } from './i-emergency-file.js';
import type { IEmergencyView } from './i-emergency-view.js';
import type { IPublishManifest } from './i-publish-manifest.js';
import type { IPublishStart } from './i-publish-start.js';

/** What one command without the admin remembers from round to round (F50, design part 1 §5.4). */
export interface IEmergencyRun {
  /** The serial numbers it took. */
  ownSerials: ReadonlySet<number>;
  /** The files it has read. None ever changes; `null` for one it cannot read. */
  knownFiles: Map<string, EmergencyFile | null>;
}

/** What is live, when something is. */
export interface ILiveState {
  /** What is published. */
  manifest: IPublishManifest;
  /** The entity tag of `publish.json`. */
  entityTag: string;
}

/** All that is read before a page is made without the admin (F50, design part 1 §5.4, step 2). */
export interface IEmergencyStart
  extends IEmergencyView, Omit<IPublishStart, 'content' | 'editionRevision' | 'note' | 'state'> {
  /** What is live. Without a page nobody could tell what to add a change to. */
  state: ILiveState;
  /** Whether states of other status pages were taken off the model, so that it is not the published one any more. */
  isStateForgotten: boolean;
}
