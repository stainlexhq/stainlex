import type { IPythonPageField } from './i-python-page-field.js';

/**
 * A value the next page is requested with: what to read it from, and the request parameter it is sent
 * as. The field is one of the page, or an attribute of an item for a `cursor_id` page.
 */
export interface IPythonPageCursor extends IPythonPageField {
  /** The request parameter the value is sent as, spelled as on the wire (`after_id`). */
  paramName: string;
}
