/** What holds for every API key (F50, design part 3 §12). */
export const apiKeyRules = {
  /** In how many days a key may end, the choices of the form. None is longer than a year. */
  lifetimesInDays: [30, 90, 365],
  /** The one that is chosen until the owner chooses another. */
  usualLifetimeInDays: 90,
} as const;
