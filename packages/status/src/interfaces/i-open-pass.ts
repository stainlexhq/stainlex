/** A publishing pass that has not ended, as its file `passes/<serial>.json` in the store says (F50, appendix §F). */
export interface IOpenPass {
  /** Its serial number. No other pass has it. */
  serial: number;
  /** When it began, in milliseconds since 1970. */
  startedAtMs: number;
}
