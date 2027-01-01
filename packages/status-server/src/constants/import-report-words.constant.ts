import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import type { IImportObstacle } from '../interfaces/i-import-report.js';
import { formatCount } from '../browser/format-count.js';
import { importSourceNames } from './import-source-names.constant.js';

/** @returns a number with its word, such as `1 template` or `1,200 templates`. */
export function countThings(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** @returns the words as a list in a sentence, such as `Name, headline and time zone`. */
export function joinWords(words: readonly string[]): string {
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}

/** @returns why a page that only some people may read at its service cannot be imported. */
export function describePrivatePage(source: ImportSource): IImportObstacle {
  const name = importSourceNames[source];
  return {
    title: `This page is private at ${name}, so it cannot be imported yet.`,
    text: `Everybody could read it here: pages for some readers only come with a later release. If everybody may read it, make it public at ${name} first, then read the account again.`,
  };
}

/** @returns why a page cannot be imported whose id could be no part of an address here. */
export function describeUnusableId(source: ImportSource): IImportObstacle {
  return {
    title: `The id of this page at ${importSourceNames[source]} cannot be used here.`,
    text: 'Here the id of a page has 12 to 40 lower-case letters and digits. Nothing was written. Import another page of the account, or set your page up here by hand and bring its subscribers over as a CSV file.',
  };
}

/** The one question of the import. */
export const importQuestionWords = {
  title: (count: number): string =>
    `${countThings(count, 'person was', 'people were')} added before 29 February 2024`,
  text: 'Until that day a team could add people without asking them, and Statuspage does not say who was. Keep them if they signed up on your page themselves. If your team added them, ask first: each gets one email, and nothing else before they say yes.',
};

/** The same for Instatus, where it is about everybody: nothing there says who was asked. */
export const instatusQuestionWords = {
  /** @param isLater - whether others of that list are here already, who are not meant. */
  title: (count: number, isLater: boolean): string =>
    isLater
      ? `${countThings(count, 'new person is', 'new people are')} confirmed at Instatus`
      : `${countThings(count, 'person is', 'people are')} confirmed at Instatus`,
  text: 'A team can also add people there without asking them, and Instatus does not say who was. Keep them if they signed up on your page themselves. If your team added them, ask first: each gets one email, and nothing else before they say yes.',
};

/** What each list of an account is called, for one that Statuspage did not give. */
export const importListNames: ReadonlyMap<ImportItemKind, string> = new Map([
  [ImportItemKind.component, 'Components'],
  [ImportItemKind.componentGroup, 'Groups of components'],
  [ImportItemKind.incident, 'Incidents and maintenances'],
  [ImportItemKind.template, 'Templates'],
  [ImportItemKind.metric, 'Metrics'],
  [ImportItemKind.notice, 'General notices'],
  [ImportItemKind.activeSubscriber, 'Subscribers'],
  [ImportItemKind.quarantinedSubscriber, 'Addresses that refuse email'],
  [ImportItemKind.unsubscribed, 'People who left'],
  [ImportItemKind.subscriberCounts, 'The number of subscribers'],
]);

/** What each kind of thing is called in the report of an import that came after another one. */
const thingNames: ReadonlyMap<ImportSubject, string> = new Map([
  [ImportSubject.pageSettings, 'setting'],
  [ImportSubject.componentGroups, 'group'],
  [ImportSubject.components, 'component'],
  [ImportSubject.incidents, 'incident'],
  [ImportSubject.maintenances, 'maintenance'],
  [ImportSubject.templates, 'template'],
]);

/** What is said of what an import has changed. */
export const importChangeWords = {
  things: (subject: ImportSubject, count: number): string =>
    countThings(count, thingNames.get(subject) ?? 'thing'),
  leavers: (count: number): string => countThings(count, 'person who left', 'people who left'),
};
