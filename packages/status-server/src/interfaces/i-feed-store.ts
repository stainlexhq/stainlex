import type { IPublishTarget } from '@stainlex/status';

/** A store that a monitor keeps its history in, opened with a key that may only read (F50, design part 2 §6.2, X-1). */
export interface IFeedStore {
  /** Its address, one of `monitorHistory` in `status.yml`. */
  address: string;
  /** Its files. There is nothing here that could write one. */
  files: Pick<IPublishTarget, 'list' | 'read'>;
}
