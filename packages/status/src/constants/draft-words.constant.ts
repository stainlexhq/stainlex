/**
 * What the monitor says to readers (F50, design part 2 §6.5). It names the components, and never a check, an address or an
 * error. A name can be one thing or many (`Reports and exports`), so no verb depends on it.
 */
export const draftWords = {
  title: (names: string): string => `Problem with ${names}`,
  message: (names: string): string => `We are looking into a problem with ${names}.`,
  returned: (names: string): string => `The problem with ${names} is back. We are looking into it.`,
  /** The text that is offered to resolve an incident once all checks pass, and that an automatic one is resolved with. */
  resolved: (names: string, time: string): string =>
    `This is resolved. There has been no problem with ${names} since ${time}.`,
  /** The text that a person's Resolved update gets when they write none: nobody measured since when. */
  resolvedWithoutTime: (names: string): string =>
    `This is resolved. The problem with ${names} is over.`,
} as const;
