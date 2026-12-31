import type { ITemplateFields } from './i-template-fields.js';

/** A template as the page holds it (F50, appendix §A, table `template`). */
export interface ITemplate extends ITemplateFields {
  /** Its id: 12 characters, or up to 40 when it was imported. */
  id: string;
}
