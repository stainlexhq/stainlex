/** What is kept as the proof that somebody agreed elsewhere, or as the reason to ask them (F50, design part 3 §13 and §17). */
export const importConsentWords = {
  /** @returns where the person comes from: Statuspage says no more than the day. */
  statuspageSource: (day: string): string => `Imported from Statuspage, created on ${day}`,
  statuspage: 'Confirmed in Atlassian Statuspage.',
  /** For somebody who may have been added without being asked, and whom the team keeps. */
  statuspageKept:
    'Active in Atlassian Statuspage, and added before 29 February 2024, when a team could add people without asking them. The team chose to keep them.',
  /** @returns where the person comes from: Instatus gives no day at all, so it is that of the reading. */
  instatusSource: (day: string): string => `Imported from Instatus, read on ${day}`,
  instatus: (day: string): string => `Marked as confirmed at Instatus on ${day}.`,
  /** For somebody whom the team keeps, since Instatus does not say who was added without being asked. */
  instatusKept: (day: string): string =>
    `Marked as confirmed at Instatus on ${day}. The team chose to keep them.`,
  /** Until somebody confirms, as with whoever the API adds. */
  notYet: 'Nothing yet: this person has not confirmed.',
  /** For a row of a list that has a date and a source, and no more. */
  noText: 'The list does not say to which words.',
  /** Where somebody was asked for whose row has no proof. */
  listSource: 'A list that the team imported',
  /** @returns who stands for a whole list. */
  ownerSource: (ownerId: string): string => `For the whole list, by the owner ${ownerId}`,
} as const;
