/** A group of components as the public sees it (F50, SP-11). */
export interface ISiteGroup {
  /** Its id. */
  id: string;
  /** Its name. */
  name: string;
  /** What it is, if somebody wrote it. */
  description: string | null;
  /** Its place among the groups and the components without one. */
  position: number;
  /** When it was made. */
  createdAtMs: number;
  /** When its own fields were last changed. */
  updatedAtMs: number;
}
