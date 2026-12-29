/**
 * The words of the downtime form that follow the typing (F50, look guide §9). The server and the script of the admin both
 * use them, so this file imports nothing.
 */
export const downtimeFormWords = {
  usualMessage: (names: string, isOne: boolean): string =>
    `We are doing planned work on ${names}. ${isOne ? 'It' : 'They'} may be unavailable during this time.`,
  moreComponents: (count: number): string => `${count} more components`,
  window: (start: string, end: string): string => `${start} to ${end}`,
  noWindow: 'No time yet',
  noComponents: 'No components yet',
  overlap: (components: string, when: string): string =>
    `is planned on ${components} at the same time, ${when}. You can still schedule this one.`,
  passedToday: (time: string): string => `${time} today has passed. Is it running now?`,
  passed: (time: string, day: string): string => `${time} on ${day} has passed. Is it running now?`,
};
