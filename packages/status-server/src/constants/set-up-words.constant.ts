import { ImportSource } from '../enums/import-source.enum.js';

/** The offer to import a page that is somewhere else. */
interface ISetUpOffer {
  lead: string;
  link: string;
}

/** Every fixed word of the set-up screen and of the one after it (F50, design part 1 §0.1; look guide §9). */
export const setUpWords = {
  title: 'Set up your status page',
  lead: 'Two answers, and it is live. Everything else has a good default, and you can change all of it later.',
  /** What is offered for each service that a page can be imported from. */
  imports: {
    [ImportSource.statuspage]: {
      lead: 'Is your page at Atlassian Statuspage?',
      link: 'Import it from Statuspage',
    },
    [ImportSource.instatus]: {
      lead: 'Is your page at Instatus?',
      link: 'Import it from Instatus',
    },
  } satisfies Record<ImportSource, ISetUpOffer>,
  name: 'Name of the page',
  nameHint: 'Your company or product, such as Larkmoor.',
  components: 'Components',
  componentsHint:
    'What can fail in your service, one on each line, such as Website, API and Payments.',
  timeZone: 'Time zone',
  timeZoneField: 'Time zone of the page',
  timeZoneHint: 'Its days begin at midnight there.',
  timeZoneNone: 'Choose one',
  publish: 'Publish',
  publishWill: (place: string): string => `Readers see it at ${place} in about a minute.`,
  publishWillAnywhere: 'Readers see it in about a minute.',
  errors: {
    nameMissing: 'Give the page a name.',
    nameTooLong: 'The name is longer than 255 characters. Shorten it.',
    componentsMissing: 'Write at least one component.',
    componentTooLong: (start: string): string =>
      `The component that begins with "${start}" is longer than 255 characters. Shorten it.`,
    timeZoneMissing: 'Choose a time zone from the list.',
  },
  done: {
    title: 'Your status page is set up',
    published: 'Published.',
    publishedAt: 'In about a minute your page is at',
    publishedText: 'Your page is there in about a minute.',
    open: 'Open the page',
    next: 'Two good next steps',
    colleague: 'Add a colleague',
    colleagueText: 'As a second owner, so that you are not the only one who can let people in.',
    look: 'Make it look like yours',
    lookText: 'Your logo, your colour and the links in the footer.',
  },
};
