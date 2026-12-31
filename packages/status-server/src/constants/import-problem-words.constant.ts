import { formatCount } from '../browser/format-count.js';

/** What is said of something that could not be brought over after all (F50, design part 3 §13). */
export const importProblemWords = {
  imageNotGiven: 'Its address at Statuspage did not give it. Add it in the settings.',
  /** The names of the two links in the footer. */
  links: { website: 'Website', support: 'Support' },
  linkUnsafe: 'Its address is not one a reader can open. Add the link in the settings.',
  headline: 'Headline',
  description: 'Description',
  textTooLong: (count: number, most: number): string =>
    `It has ${formatCount(count)} characters, and ${formatCount(most)} is the most. Add a shorter one in the settings.`,
  descriptionTooLong: (count: number, most: number): string =>
    `Its description has ${formatCount(count)} characters, and ${formatCount(most)} is the most. Add a shorter one here.`,
  linkColour: 'Link colour',
  notAColour: 'Statuspage gave no colour. Choose one in the settings.',
  postmortemOfDowntime:
    'Planned downtime has no postmortem here. Copy its text from Statuspage if you still want it.',
  templateEnds:
    'A template here cannot end an incident. This one says "Monitoring"; choose "Resolved" when you use it.',
  /** What was changed here since the last import, or made here before the first one. */
  keptSetting: 'It was set here, so it stays as it is.',
  keptWhole: 'Somebody changed it here, so it stays as it is.',
  keptDowntime:
    'Somebody changed it here, or it began or ended here at its time, so it stays as it is.',
  keptParts: {
    component: 'name, description, first day and switches',
    group: 'name and description',
    place: 'place',
    status: 'status',
  },
  keptPartly: (parts: readonly string[]): string =>
    `Somebody changed it here, so this stays as it is: ${parts.join('; ')}.`,
  keptDays: (days: readonly string[], moreCount: number): string =>
    `Something was down here, so the record made here stays for ${days.join(', ')}${
      moreCount === 0 ? '' : ` and ${formatCount(moreCount)} more`
    }.`,
} as const;
