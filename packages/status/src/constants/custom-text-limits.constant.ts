/** The most bytes of what a team writes for its page itself (F50, D263). */
export const customTextLimits = {
  /** Its stylesheet, which every reader loads once. */
  cssBytes: 100 * 1024,
  /** Its header, and its footer. They are in every page, so they weigh more. */
  htmlBytes: 20 * 1024,
} as const;
