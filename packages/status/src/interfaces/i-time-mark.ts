/**
 * A moment on both clocks of a reader's device (F50, design part 1 §5.2). Neither is right alone: the steady one may
 * stop while the device sleeps, and the other one jumps when somebody corrects it.
 */
export interface ITimeMark {
  /** `performance.now()`. */
  steady: number;
  /** `Date.now()`. */
  wall: number;
}
