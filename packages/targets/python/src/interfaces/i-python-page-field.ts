/**
 * A page field `next_page_info` or `has_next_page` reads: where it sits on the page, and whether it
 * is always there.
 */
export interface IPythonPageField {
  /**
   * The Python member names from the page down to the field, ending in its own: one name for a field
   * of the page, more for a field nested in a holder (`["result_info", "cursor"]`), which is read
   * through a `None` check at each level (`CP src/cloudflare/pagination.py:156-161@528eb8e8`).
   */
  memberPath: readonly string[];
  /**
   * Whether the field is always present: required, not nullable, and on the page itself, not in a
   * holder, which may be missing.
   */
  isAlwaysPresent: boolean;
}
