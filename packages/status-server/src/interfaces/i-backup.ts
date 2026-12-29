/** One backup in the private store (F50, design part 3 §16.2). */
export interface IBackup {
  /** Its key in the store, such as `k3j9x2m1q8zp/2026-12-29T14-05-33Z.sqlite`. */
  key: string;
  /** When it was begun: it holds everything from before then. Milliseconds since 1970. */
  atMs: number;
  /** How many bytes it has. */
  sizeBytes: number;
}
