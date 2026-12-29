/** Why a failure of a component on automatic waits as a draft (F50, design part 2 §6.6). */
export enum DraftHold {
  /** Too many incidents of the component were published by themselves today. */
  dayLimit = 'dayLimit',
  /** Changes made without the admin are not taken in yet. */
  catchUp = 'catchUp',
}
