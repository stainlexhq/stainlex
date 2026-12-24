import type { IPythonField } from './i-python-field.js';

/**
 * A response field that holds other page fields (`result_info` holding `cursor`), written as its own
 * model beside the page (`CP src/cloudflare/pagination.py:41-50,135-140@528eb8e8`;
 * `GP src/gcore/pagination.py:497-498@a64efa11`).
 */
export interface IPythonPageHolder {
  /** The model's name, `<Page><Holder>`, such as `CursorPaginationResultInfo`. */
  className: string;
  /** The Python member names from the page down to the holder, ending in its own. */
  memberPath: readonly string[];
  /**
   * Whether the items sit in it, at any depth, so the model is generic in the item
   * (`class V4PagePaginationResult(GenericModel, Generic[_T])`, `CP :41`).
   */
  holdsItems: boolean;
  /** Its own fields in config order, the items and the inner holders among them. */
  fields: readonly IPythonField[];
}
