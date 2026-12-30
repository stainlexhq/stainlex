import { CustomTextFault, type FixedPageTheme, logoHeight, PageTheme } from '@stainlex/status';

import type { IRefusalWords } from '../interfaces/i-refusal-words.js';

/** What a page of each theme is called in a sentence. */
const pagesByTheme: Record<FixedPageTheme, string> = {
  [PageTheme.dark]: 'a dark page',
  [PageTheme.light]: 'a light page',
};

/** Said when links in the colour itself could not be read on a page of each theme. */
const linkShades: Record<FixedPageTheme, string> = {
  [PageTheme.dark]: 'Links use a slightly lighter shade, so that they can be read.',
  [PageTheme.light]: 'Links use a slightly darker shade, so that they can be read.',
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
  leaveMineOut: 'Discard my change',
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
      "Your brand's colour, like #3b2fb8. It is all you need to choose: links, buttons and the light behind the headline follow it, on the page, in the emails, and where people confirm, change and stop them. The colours of the states stay. Leave it empty for the usual look.",
    linkShades,
    linkShadeOn: (theme: FixedPageTheme): string =>
      `On ${pagesByTheme[theme]}: ${linkShades[theme]}`,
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
    isPoweredByHidden: 'Hide the line "Powered by stainlex"',
    poweredBy: 'Our line in the footer',
    poweredByHidden: 'Hidden',
    poweredByShown: 'Shown',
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

  custom: {
    title: 'Your own CSS and HTML',
    intro:
      'They change the public page only, never this admin. Press Show preview and look before you save.',
    css: 'Your own CSS',
    cssHint:
      "It is loaded after ours, so yours wins. Up to 100 KB. It can use files of the page's own host, written like /brand/font.woff2, and none from anywhere else. The preview leaves those files out.",
    header: 'HTML of your own header',
    headerHint:
      'It takes the place of ours, which has the name and the links to /history and /uptime. Up to 20 KB. Texts, lists, pictures, drawings (SVG) and links; no scripts, forms, frames or style attributes. Give a tag a class and style it in your CSS. The class container makes it as wide as the page.',
    footer: 'HTML of your own footer',
    footerHint:
      'It takes the place of ours, which has your links, the time zone and when the page last changed. The same rules.',
    names: 'Names you can rely on, and an example',
    properties: 'Set these on :root to change the whole page:',
    classes: 'Use these classes for one part of it:',
    example: 'Paste this and press Show preview to see how it works:',
    wayBack: 'Did your CSS hide the news? Clear the field and save. Or run',
    wayBackCommand: 'stainlex status publish --plain',
    wayBackResult:
      'It publishes the page without your CSS and HTML. Clear the fields too, or the server brings them back within a minute.',
    showText: 'Show it',
    place: (line: number, column: number): string =>
      `Line ${String(line)}, character ${String(column)}:`,
    faults: {
      [CustomTextFault.tooLong]: (kilobytes: string): string =>
        `This is longer than ${kilobytes} KB. Shorten it.`,
      [CustomTextFault.tagInCss]: (): string =>
        'this is a tag of HTML. Paste only the CSS, without <style> and </style>.',
      [CustomTextFault.otherHost]: (address: string): string =>
        `"${address}" is on another host, and the page loads nothing from there. Put the file on the page's own host, and write its address without the host, like /brand/logo.png.`,
      [CustomTextFault.script]: (tag: string): string =>
        `<${tag}> cannot be here, because the page runs no script but its own. Take it out.`,
      [CustomTextFault.eventAttribute]: (name: string): string =>
        `"${name}" runs a script, and the page runs none but its own. Take it out.`,
      [CustomTextFault.unsafeAddress]: (address: string): string =>
        `"${address}" is not an address that a link can open here. Write it like https://example.com, /history or mailto:help@example.com.`,
      [CustomTextFault.frame]: (tag: string): string =>
        `<${tag}> shows something else inside the page, which is not possible here. Use a link to it.`,
      [CustomTextFault.form]: (tag: string): string =>
        `<${tag}> belongs to a form, and nothing can be sent from here. Use a link to a page with your form.`,
      [CustomTextFault.style]: (name: string): string =>
        `"${name}" does nothing here. Put the style into your own CSS, and give the tag a class.`,
      [CustomTextFault.unknownTag]: (tag: string): string =>
        `<${tag}> cannot be in a header or a footer. Take it out, or use a <div>.`,
      [CustomTextFault.unknownAttribute]: (name: string): string =>
        `the attribute "${name}" cannot be here. Take it out.`,
      [CustomTextFault.takenId]: (id: string): string =>
        `the page uses the id "${id}" itself. Choose another one.`,
      [CustomTextFault.openTag]: (tag: string): string =>
        `this <${tag}> is not closed where it should be. Add </${tag}>.`,
      [CustomTextFault.strayEnd]: (tag: string): string =>
        `</${tag}> closes nothing. Take it out, or open <${tag}> before it.`,
      [CustomTextFault.unreadable]: (): string =>
        'this is not finished, or not HTML. Look for a quote or a ">" that is missing. Write "<" in a text as &lt;.',
    } satisfies Record<CustomTextFault, (subject: string) => string>,
  },

  errors: {
    nameMissing: 'Give the page a name.',
    tooLong: (most: number): string =>
      `This is longer than ${most.toLocaleString('en')} characters. Shorten it.`,
    notAColour: (text: string): string =>
      `"${text}" is not a colour we can read. Write it like #3b2fb8.`,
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
    notDrawn: 'The preview could not be made just now. Nothing was saved. Try again in a minute.',
  },
};

/** Said for a preview that is opened outside its frame, or at an address the admin did not write. */
export const previewGoneWords: IRefusalWords = {
  title: 'There is no preview here',
  text: 'Open Look and settings, and press Show preview.',
};
