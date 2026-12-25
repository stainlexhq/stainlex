/**
 * An empty stainlex cache for the specs of one `describe` block (M11 task 852): `STAINLEX_CACHE_DIR` points at a
 * fresh empty directory for each spec, so nothing a run needs can come from an earlier run's downloads.
 */
export interface IEmptyCache {
  /** The current spec's cache directory; read it inside a spec, never at collection time. */
  readonly directory: string;
}
