const minuteMs = 60_000;

/** The numbers of the rules about drafts (F50, design part 2 §6.4 and §6.5). */
export const draftRules = {
  /** For how long after its end downtime still explains that a component fails. */
  afterDowntimeMs: 5 * minuteMs,
  /** How far apart two failures may begin and still be one event. */
  sameEventMs: 10 * minuteMs,
  /** After how many minutes the team is told of a draft that waits: at once, and then again. */
  alertMinutes: [0, 10, 30, 60],
  /** For how long the team can still hear that a draft was withdrawn, when no channel took the message at first. */
  withdrawalToldWithinMs: 24 * 60 * minuteMs,
  /** After how many incidents of one component in a day, published by themselves, new failures wait as drafts. */
  automaticPerDay: 3,
} as const;
