import type { IPublishDocument } from './i-publish-document.js';

/** A file of the page that is text: a page, a feed or JSON (F50, design appendix §E). */
export interface ITextDocument extends Pick<IPublishDocument, 'key' | 'stage'> {
  /** Its text. */
  text: string;
}
