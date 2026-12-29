/** The longest texts the fields of an incident take: Statuspage's for the name and the message (F50, appendix §A). */
export const incidentTextLimits = {
  name: 255,
  message: 25_000,
  /** A typed date or time, with room for spaces and a weekday. */
  time: 60,
};
