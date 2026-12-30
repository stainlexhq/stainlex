/** The most characters of the fields of a component and a group (F50, design appendix §D, screen 6). */
export const componentTextLimits = {
  /** Room enough for a title, which is how long an incident's may be. */
  name: 255,
  /** It is one line under a name. */
  description: 1000,
  /** The longest way to write a day, with its weekday. */
  day: 40,
} as const;
