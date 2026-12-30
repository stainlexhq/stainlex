/**
 * What the monitor says to readers (F50, design part 2 §6.5). It names the components, and never a check, an address or an
 * error.
 */
export const draftWords = {
  title: (names: string): string => `Problem with ${names}`,
  message: (names: string): string => `We are looking into a problem with ${names}.`,
  returned: (names: string): string => `The problem with ${names} is back. We are looking into it.`,
  /** The text that is offered to resolve an incident once all checks pass, and that an automatic one is resolved with. */
  resolved: (names: string, isOne: boolean, time: string): string =>
    `This is resolved. ${names} ${isOne ? 'has' : 'have'} worked normally since ${time}.`,
  /** The text that a person's Resolved update gets when they write none: nobody measured since when. */
  resolvedWithoutTime: (names: string, isOne: boolean): string =>
    `This is resolved. ${names} ${isOne ? 'works' : 'work'} normally again.`,
} as const;
