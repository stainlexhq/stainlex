import type { ILinkedPageFields } from '@stainlex/status';

/** What the server makes of a sent form about one listed status page (F50, hub design H3.4). */
export interface ILinkedPageReading {
  /** What was sent, to show it again or to save it. It is fit to be saved only while {@link errors} is empty. */
  fields: ILinkedPageFields;
  /** What is wrong, by the name of the field. */
  errors: ReadonlyMap<string, string>;
}
