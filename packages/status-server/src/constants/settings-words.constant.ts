import { type FixedPageTheme, logoHeight, PageTheme } from '@stainlex/status';

import type { IRefusalWords } from '../interfaces/i-refusal-words.js';

/** What a page of each theme is called in a sentence. */
const pagesByTheme: Record<FixedPageTheme, string> = {
  [PageTheme.dark]: 'a dark page',
  [PageTheme.light]: 'a light page',
};

/** Every fixed word of the screen "Look and settings" (F50, design appendix §D, screen 8; look guide §9). */
export const settingsWords = {
  title: 'Look and settings',
  subject: 'the page',
  save: 'Save',
  saveAnyway: 'Save it anyway',
  saveWill:
    'Nothing changes on the page before you press Save. Then it is there in about a minute.',
  showPreview: 'Show preview',
  saved: 'Saved.',
  notSavedYet: 'Not on the page yet',
  notSavedYetTitle: 'This is not on the page yet.',
  notSavedYetText: 'Look at the preview, then press Save.',
  signInFirst: 'Sign in again to change anything here.',
  signInFirstText:
    'This needs a sign-in from the last hour. Sign out, sign in again, then come back here.',
  leaveMineOut: 'Leave mine out',
  yours: 'Your version',
  onPageNow: 'On the page now',
  nothing: 'None',

  fields: {
    name: 'Name of the page',
    nameHint: 'Your company or product. It stands at the top of the page and of this admin.',
    headline: 'Line above the headline',
    headlineHint: 'Your own words, always there. You can leave it empty.',
    description: 'Description for search engines',
    descriptionHint: 'Readers do not see it on the page. You can leave it empty.',
    theme: 'Look',
    themeHint: 'This admin follows it too.',
    themes: {
      [PageTheme.dark]: 'Dark',
      [PageTheme.light]: 'Light',
      [PageTheme.auto]: "Reader's device",
    },
    accentColour: 'Accent colour',
    accentColourHint:
      "For links and the light behind the headline, like #3b2fb8. The colours of the states stay. Leave it empty for the usual green. When the reader's device picks the look, each one gets a shade that can be read there.",
    usualAccent: 'The usual green',
    pickColour: 'Pick the accent colour',
    links: 'Links in the footer',
    linkLabel: 'Text',
    linkUrl: 'Address',
    linkLabelOf: (place: number): string => `Text of link ${String(place)}`,
    linkUrlOf: (place: number): string => `Address of link ${String(place)}`,
    linksHint: (most: number): string =>
      `Such as your website, or help@example.com. Up to ${String(most)}. Clear both fields to remove a link.`,
    timeZone: 'Time zone of the page',
    timeZoneHint: 'Its days begin at midnight there.',
    isHiddenFromSearch: 'Ask search engines not to list the page',
    search: 'Search engines',
    searchAway: 'Asked to stay away',
    searchWelcome: 'May list the page',
  },

  images: {
    logo: 'Logo',
    logoHint: `PNG, JPEG or WebP, up to 1 MB. It is shown ${String(logoHeight)} pixels high, so ${String(2 * logoHeight)} pixels or more keep it sharp. If you have an SVG, open it in your drawing program and export a PNG at twice the size.`,
    darkLogo: 'Logo for a dark page',
    darkLogoHint:
      'Only if the first one is hard to see there. Without it, the first one is used on both.',
    icon: "Icon in the browser's tab",
    iconHint:
      'A square PNG of 64 by 64 pixels, or an ICO file. Without it, the tab shows the first letter of the name.',
    nameInLogo: 'The logo shows our name already',
    remove: 'Remove',
    removeNamed: (label: string): string => ` (${label})`,
    now: (label: string): string => `${label} as chosen now`,
    tooLarge: (megabytes: string): string =>
      `This image has ${megabytes} MB, and 1 MB is the most. Choose a smaller one.`,
    tooLargeBeforeSending: 'This image has more than 1 MB. Choose a smaller one.',
    isSvg:
      'An SVG can carry scripts, so it is not taken. Open it in your drawing program and export a PNG at twice the size.',
    notALogo: 'This is not a PNG, JPEG or WebP image. Export it as a PNG and try again.',
    notAnIcon: 'This is not a PNG, ICO, JPEG or WebP image. Export it as a PNG and try again.',
    isForTab: 'An ICO file is only for the tab. Export the logo as a PNG and try again.',
    notStored: 'The image could not be stored just now. Nothing was saved. Try again in a minute.',
    gone: 'This image was chosen too long ago and is gone. Choose it again.',
  },

  errors: {
    nameMissing: 'Give the page a name.',
    tooLong: (most: number): string =>
      `This is longer than ${most.toLocaleString('en')} characters. Shorten it.`,
    notAColour: (text: string): string =>
      `"${text}" is not a colour we can read. Write it like #3b2fb8.`,
    hardToRead: (
      colour: string,
      theme: FixedPageTheme,
      contrast: string,
      nearest: string,
    ): string =>
      `${colour} is hard to read on ${pagesByTheme[theme]}: its contrast is ${contrast} to 1, and links need 4.5 to 1. The nearest shade that works is ${nearest}.`,
    linkLabelMissing: (url: string): string => `Give the link to ${url} a text.`,
    linkUrlMissing: (label: string): string => `Give the link "${label}" an address.`,
    linkUnsafe: (url: string): string =>
      `"${url}" is not an address a reader can open. Write it like https://example.com or mailto:help@example.com.`,
    timeZoneUnknown: 'Choose a time zone from the list.',
  },

  preview: {
    title: 'Preview',
    frame: 'The page as readers will see it',
    hint: 'The page as readers will see it. Links do nothing here.',
    onLight: 'On a light page',
    onDark: 'On a dark page',
    inTab: "In the browser's tab",
  },
};

/** Said for a preview that is opened outside its frame, or at an address the admin did not write. */
export const previewGoneWords: IRefusalWords = {
  title: 'There is no preview here',
  text: 'Open Look and settings, and press Show preview.',
};
