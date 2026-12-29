/** How much Home shows of each list (F50, design part 2 §9.1): it answers at a glance, and the lists have the rest. */
export const homeLimits = {
  /** The most downtime under "Planned". */
  planned: 5,
  /** The most sign-ins with a link of the host. */
  linkUses: 3,
  /** For how long Home tells owners of such a sign-in: a week, so that nobody misses it over a weekend. */
  linkUseShownMs: 7 * 24 * 60 * 60 * 1000,
} as const;
