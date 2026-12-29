/** What a change was about, or who made it, as the change log names it (F50, design appendix §D, screen 9). */
export interface IChangedThing {
  /** What it is called now, or was called last. */
  name: string;
  /** Its screen; `null` when it has none, is gone, or is not for the person who looks. */
  path: string | null;
  /** Whether it is planned downtime and not an incident. */
  isDowntime: boolean;
  /** When its draft was published; `null` for what readers saw from the start, or never. */
  draftPublishedAt: number | null;
}
