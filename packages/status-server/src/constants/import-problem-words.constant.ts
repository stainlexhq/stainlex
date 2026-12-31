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
} as const;
