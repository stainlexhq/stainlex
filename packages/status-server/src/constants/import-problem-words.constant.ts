/** What is said of something that could not be brought over after all (F50, design part 3 §13). */
export const importProblemWords = {
  imageNotGiven: 'Its address at Statuspage did not give it. Add it in the settings.',
  /** The names of the two links in the footer. */
  links: { website: 'Website', support: 'Support' },
  linkUnsafe: 'Its address is not one a reader can open. Add the link in the settings.',
  linkColour: 'Link colour',
  notAColour: 'Statuspage gave no colour. Choose one in the settings.',
} as const;
