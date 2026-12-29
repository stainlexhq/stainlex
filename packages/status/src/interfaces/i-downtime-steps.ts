/** One thing that happens by itself during a planned downtime (F50, design part 2 §8.2). */
export interface IDowntimeStep {
  /** When it is planned, in milliseconds since 1970. It moves with the window. */
  dueAt: number;
  /** Whether it happens by itself. */
  isOn: boolean;
  /** When it was done, by the clock or by a person; `null` while it was not. */
  doneAt: number | null;
}

/**
 * The steps of a planned downtime (F50, design part 2 §8.2, appendix §A, column `stepsJson`).
 *
 * @remarks
 * They are worked out anew with each change of the downtime, and only there, so they never contradict its window or its
 * state. The steps that tell people come with the telling itself.
 */
export interface IDowntimeSteps {
  /** It goes to "in progress". */
  start: IDowntimeStep;
  /** Its components show "under maintenance" from the start on. */
  claim: IDowntimeStep;
  /** It goes to "completed". */
  end: IDowntimeStep;
  /** Its components no longer show "under maintenance" once it is completed; without it, a person sets them back. */
  release: IDowntimeStep;
}
