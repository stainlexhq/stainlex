const hourMs = 3_600_000;

/** When the clock does and says something by itself (F50, design part 2 §7 and §8.2). */
export const clockTimes = {
  /** How long before the planned start of downtime the team is told. */
  tellTeamBeforeMs: 3 * hourMs,
  /** How long before the planned start of downtime subscribers are reminded. */
  remindBeforeMs: hourMs,
  /** How long before a reminder people may have been told nothing of the downtime, or it is skipped. */
  noReminderAfterNewsMs: hourMs,
  /** After how long a step counts as missed: nobody was there to see whether the work kept to its plan. */
  missedAfterMs: 15 * 60_000,
  /** For how long the team can still hear of a step that was missed, when no channel took the message at first. */
  missedToldWithinMs: 24 * hourMs,
  /** For how long the clock may go by the last good read of `emergency/`. After that, somebody may have changed the page. */
  caughtUpForMs: 5 * 60_000,
  /** After how many hours the team is reminded of an open incident. After the last one, every so many hours again. */
  reminderHours: [3, 6, 12, 24],
} as const;
