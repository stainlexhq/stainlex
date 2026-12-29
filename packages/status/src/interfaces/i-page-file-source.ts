import type { IPublishTarget } from '../ports/publish-target.port.js';

/** Where the files of a page that is published already are read from, to have them in another store too (F50, appendix §B). */
export interface IPageFileSource extends Pick<IPublishTarget, 'readBytes'> {
  /** The public address or the store, for a message. */
  readonly address: string;
}
