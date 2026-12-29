import type { IPublishTarget } from '../ports/publish-target.port.js';

/** The page's own store while the page moves to another one (F50, design appendix §C, `publish --to`). It is only read. */
export interface IOldStore extends Pick<IPublishTarget, 'list' | 'readBytes'> {
  /** Its address, for the messages. */
  readonly address: string;
}
