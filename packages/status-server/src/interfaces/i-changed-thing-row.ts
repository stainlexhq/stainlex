/** A row with a name for the change log: an incident, a downtime, a group or an API key. */
export interface IChangedThingRow {
  /** Its id. */
  readonly id: string;
  /** What it is called. */
  readonly name: string;
  /** Which table it is from. */
  readonly kind:
    'incident' | 'maintenance' | 'componentGroup' | 'apiToken' | 'emergencyFile' | 'template';
  /** When its draft was published; `null` for what readers saw from the start, or never. */
  readonly draftPublishedAt: number | null;
}
