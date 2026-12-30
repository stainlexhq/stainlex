/**
 * Where a run stands with one document it writes several times (F50, appendix 2 §G). The writes change it.
 */
export interface IDocumentProgress {
  /** The revision the next write goes over: the one the run read, then the one its last write gave. */
  revision: string | null;
  /** The text of the run's last write, whether or not the store confirmed it; `null` before the first. */
  lastText: string | null;
}
