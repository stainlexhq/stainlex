/**
 * Says whether the clock may change the page (F50, design part 1 §5.4).
 *
 * @remarks
 * Somebody may have cancelled downtime from a laptop, without the admin. Until that is taken in, nothing public happens by
 * itself.
 */
export interface ICatchUpGate {
  /**
   * Tells whether everything that was written without the admin has been taken in: read since this server started, and in the
   * last five minutes.
   *
   * @param pageId - the page.
   * @returns whether it has. When that cannot be told, the answer is no.
   */
  isCaughtUp(pageId: string): Promise<boolean>;
}
