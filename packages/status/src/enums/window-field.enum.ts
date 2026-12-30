/** The fields of a typed window, so that a screen can put the words under the right one (F50, look guide §8.1). */
export enum WindowField {
  /** The date of the start. */
  date = 'date',
  /** The time of the start. */
  time = 'time',
  /** How long the window is, when no end was typed. */
  length = 'length',
  /** The date of a typed end. */
  endDate = 'endDate',
  /** The time of a typed end. */
  endTime = 'endTime',
  /** The zone the times are typed in, which a person chooses and does not type. */
  zone = 'zone',
}
