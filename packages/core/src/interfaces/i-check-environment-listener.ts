/**
 * Hears what a build's check environment waits for, so the front end can say why the build pauses (M18 task 1350).
 */
export interface ICheckEnvironmentListener {
  /**
   * Called once per wait, when another build holds the check environment's lock.
   *
   * @param directory - the check environment's folder.
   */
  onWaitingForLock(directory: string): void;
}
