/**
 * One row of `_stainlex_monitor_summary_chunk` (F48 M17, appendix §C.2 amendment of 2026-12-18): a piece of a
 * location's summary text, so no row nears D1's 2,000,000-byte row limit or its 100,000-byte statement limit.
 */
export interface ID1SummaryChunkRow {
  /** The location. */
  location: string;
  /** The summary version the chunk belongs to; written before the header commits to it. */
  version: number;
  /** The chunk's position in the summary text, from 0. */
  chunkIndex: number;
  /** The chunk's text: a slice of the summary as compact JSON, at most `d1SummaryChunkMaxBytes` bytes. */
  document: string;
}
