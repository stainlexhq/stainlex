/** When people are told (F50, design part 2 §10.2). */
export const noticeTimes = {
  /**
   * How long a notice waits for the page at most. Email may be the only thing that still reaches people while the public store
   * is out.
   */
  pageFirstMs: 2 * 60_000,
} as const;
