/** How the change log writes the old value of a field, so that no id and no key of a file reaches a person (F50, design appendix §D, screen 9). */
export enum ChangeTextFormat {
  /** As somebody typed it. */
  text = 'text',
  /** A moment, in the person's time. */
  time = 'time',
  /** A day. */
  day = 'day',
  /** The state of an incident or a downtime. */
  state = 'state',
  /** The status of a component. */
  status = 'status',
  /** How bad an incident is. */
  impact = 'impact',
  /** Yes or no. */
  answer = 'answer',
  /** Components and groups, by their names. */
  things = 'things',
  /** What is said of some components, by their names. */
  claims = 'claims',
  /** Whether there was an image; the log keeps no images. */
  image = 'image',
  /** Dark, light or the reader's device. */
  theme = 'theme',
}
