/**
 * Remembers when the last good backup was made, as far as this server has seen, for Home and for the next one (F50, design part
 * 3 §16.2). The store is what knows; a server that starts asks it.
 */
export class LastBackupService {
  private atMs: number | null = null;

  /** When it was made, in milliseconds since 1970; `null` when there is none, or nobody has looked yet. */
  get madeAtMs(): number | null {
    return this.atMs;
  }

  /** @param atMs - when the newest backup was made; `null` when the store has none. */
  note(atMs: number | null): void {
    this.atMs = atMs;
  }
}
