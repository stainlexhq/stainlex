/** `drill.json` (F50, appendix §F): when somebody last rehearsed writing without the admin. Everybody can read it. */
export interface IDrillRecord {
  /** When the drill was, in UTC, such as `2026-12-29T14:44:00.000Z`. */
  at: string;
  /** The version of stainlex it was done with. */
  generator: string;
}
