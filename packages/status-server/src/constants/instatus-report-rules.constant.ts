import { isColourText } from '@stainlex/status';

import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import type { IStagedPage, IStagedPageNotes } from '../interfaces/i-staged-documents.js';
import { importReportRules } from './import-report-rules.constant.js';
import { countThings } from './import-report-words.constant.js';

/** A line of the report, with what becomes of its subject. */
type OutcomeRule = readonly [ImportOutcome, IImportReportRule];

/** Its colours for the states, beside the one of the page: works, disrupted, degraded, down, notice and unknown. */
const stateColourCount = 6;

/** What each picture is called here, by Instatus's name for it. */
const imageNames: ReadonlyMap<string, string> = new Map([
  ['logoUrl', 'Logo'],
  ['faviconUrl', 'Browser icon'],
]);

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

const { carried, left, waiting } = ImportOutcome;

/** What Statuspage's report has a line for, and Instatus either lacks or does not say. */
const unfitSubjects: ReadonlySet<ImportSubject> = new Set([
  ...[ImportSubject.incidentMetadata, ImportSubject.mailLook, ImportSubject.signUpSwitches],
  // One that is hidden there does not come over at all.
  ImportSubject.onlyWhenDegraded,
  ...[ImportSubject.templateFolders, ImportSubject.posts, ImportSubject.incidentFollowers],
  ...[ImportSubject.unreadSubscribers, ImportSubject.unconfirmedSubscribers],
  // It gives the uptime of every component, and every outage.
  ...[ImportSubject.hiddenUptime, ImportSubject.statusChanges],
]);

/** @returns some names that the reader noted about the page, in the words of the report. */
function listNoted(
  { notes }: IStagedPage,
  field: keyof IStagedPageNotes,
  toName: (noted: string) => string,
): string[] {
  return [...new Set((notes?.[field] ?? []).map(toName))];
}

/** @returns the places with code of the team's own, as people call them. */
function listOwnCode(page: IStagedPage): string[] {
  return listNoted(page, 'customCode', (field) => (field.startsWith('css') ? 'CSS' : 'HTML'));
}

/** @returns the other languages by their names. */
function listOtherLanguages(page: IStagedPage): string[] {
  return listNoted(page, 'otherLanguages', (code) => languageNames.of(code) ?? code);
}

/** @returns the pictures that are Instatus's own. */
function listUsualImages(page: IStagedPage): string[] {
  return listNoted(page, 'usualImages', (field) => imageNames.get(field) ?? field);
}

/** @returns whether the colour of the page can be one here. */
function hasUsableColour({ css_link_color: digits }: IStagedPage): boolean {
  return isColourText(`#${digits.toLowerCase()}`);
}

/** @returns how many of the postmortems that nobody could find are here already; nothing for none. */
function describeKept(count: number): string {
  if (count === 0) return '';
  return count === 1
    ? ' 1 of them is here already, and stays as it is.'
    : ` ${countThings(count, 'of them are', 'of them are')} here already, and stay as they are.`;
}

/** The lines that Instatus alone has, or has in other words. */
const ownRules: readonly OutcomeRule[] = [
  [
    carried,
    {
      subject: ImportSubject.linkColour,
      count: ({ page }) => (hasUsableColour(page) ? 1 : 0),
      title: () => 'Colour',
      text: ({ page }) =>
        `#${page.css_link_color} becomes the one colour of your page: links, buttons and emails follow it.`,
      doneText: ({ page }) =>
        `#${page.css_link_color} is now the one colour of your page: links, buttons and emails follow it.`,
    },
  ],
  [
    waiting,
    {
      subject: ImportSubject.heldSubscribers,
      release: 'R2',
      count: ({ arrivals }) => arrivals.counts[SubscriberArrival.held],
      title: (count) => `${countThings(count, 'subscriber')} by text message or webhook`,
      text: () => 'They come over and get nothing until then.',
      doneText: () => 'They are here, and get nothing until then.',
    },
  ],
  [
    waiting,
    {
      subject: ImportSubject.metrics,
      release: 'R3',
      count: ({ metrics }) => metrics.count,
      title: (count) => countThings(count, 'metric'),
      text: () => 'Not kept: to be set up again then.',
      names: ({ metrics }) => metrics.names,
    },
  ],
  [
    waiting,
    {
      subject: ImportSubject.followedCompanies,
      release: 'R3',
      title: () => 'Components that follow another company',
      text: () =>
        'They come over as ordinary ones. To follow a company now, add its page to the status hub.',
      doneText: () =>
        'They are ordinary ones here. To follow a company now, add its page to the status hub.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.hiddenEvents,
      count: ({ left: { hiddenEventCount } }) => hiddenEventCount,
      title: (count) =>
        countThings(
          count,
          'incident that your page does not show',
          'incidents that your page does not show',
        ),
      text: () => 'They are private at Instatus, so they stay there. Only their number was kept.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.hiddenComponents,
      count: ({ left: { hiddenComponents } }) => hiddenComponents.count,
      title: (count) => `${countThings(count, 'component')} that your page does not show`,
      text: () =>
        'They stay at Instatus with their uptime. Incidents come over without their names.',
      names: ({ left: { hiddenComponents } }) => hiddenComponents.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.keptComponents,
      count: ({ left: { keptComponents } }) => keptComponents.count,
      title: (count) => `${countThings(count, 'of them is', 'of them are')} here already`,
      text: () =>
        'They stay as they are here, and readers see them. Delete them here if nobody should.',
      names: ({ left: { keptComponents } }) => keptComponents.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.postmortemDrafts,
      count: ({ left: { unprovenPostmortems } }) => unprovenPostmortems.count,
      title: (count) =>
        `${countThings(count, 'postmortem')} that we could not find on your public page`,
      text: ({ left: { keptPostmortems } }) =>
        `It may be a draft, so it stays behind. Copy the text from Instatus if you want it.${describeKept(keptPostmortems.count)}`,
      names: ({ left: { unprovenPostmortems } }) => unprovenPostmortems.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.unknownThings,
      count: ({ left: { unknownThings } }) => unknownThings.count,
      title: (count) =>
        countThings(
          count,
          'thing in a state that this release does not know',
          'things in a state that this release does not know',
        ),
      text: () => 'They stay behind. Update stainlex, then import again.',
      names: ({ left: { unknownThings } }) => unknownThings.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.notices,
      count: ({ left: { notices } }) => notices.count,
      title: (count) => countThings(count, 'general notice'),
      text: () =>
        'There is no place for them here. Open an incident if readers still have to know.',
      names: ({ left: { notices } }) => notices.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.repeatedMaintenances,
      count: ({ left: { repeatedMaintenances } }) => repeatedMaintenances.count,
      title: (count) =>
        countThings(
          count,
          'maintenance that comes again and again',
          'maintenances that come again and again',
        ),
      text: () => 'Only the one that Instatus lists comes over. Plan the next ones here.',
      names: ({ left: { repeatedMaintenances } }) => repeatedMaintenances.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.ownPercentages,
      count: ({ left: { ownPercentages } }) => ownPercentages.count,
      title: (count) =>
        countThings(
          count,
          'incident with a percentage of its own',
          'incidents with a percentage of their own',
        ),
      text: () =>
        'Here the state of a component decides how much counts as down, so the uptime of these days can differ a little.',
      names: ({ left: { ownPercentages } }) => ownPercentages.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.lostOutages,
      count: ({ lostOutages }) => lostOutages.count,
      title: (count) => `An outage of ${countThings(count, 'component')}`,
      text: () =>
        'It was today, is over, and no incident tells of it, so the uptime of today lacks it. The next import brings it.',
      names: ({ lostOutages }) => lostOutages.names,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.timeZone,
      count: () => 1,
      title: () => 'Time zone, headline, description and search setting',
      text: ({ page }) =>
        `Instatus does not give them, so ${page.name} keeps what it has here; a new page begins in UTC. Set the zone in the settings, then import again: the uptime of each day is worked out anew.`,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.customCode,
      count: ({ page }) => listOwnCode(page).length,
      title: () => 'Your own CSS and HTML',
      text: () =>
        'It is written for the page at Instatus and does not fit this one. Write it anew in the settings.',
      names: ({ page }) => listOwnCode(page),
    },
  ],
  [
    left,
    {
      subject: ImportSubject.otherLanguages,
      count: ({ page }) => listOtherLanguages(page).length,
      title: (count) => `Translations into ${countThings(count, 'language')}`,
      text: () => 'Your page has one language here: the first one comes over.',
      names: ({ page }) => listOtherLanguages(page),
    },
  ],
  [
    left,
    {
      subject: ImportSubject.otherImages,
      count: ({ page }) => listUsualImages(page).length,
      title: () => "Instatus's own pictures",
      text: () => 'Your page has none of its own there. Add yours in the settings.',
      names: ({ page }) => listUsualImages(page),
    },
  ],
  [
    left,
    {
      subject: ImportSubject.otherColours,
      count: () => stateColourCount,
      title: (count) => countThings(count, 'other colour'),
      text: ({ page }) =>
        `For what works, is down, and so on. Your page has its own; change them with your own CSS in the settings.${hasUsableColour(page) ? '' : ' Instatus gave no colour for the page that can be used here either. Choose yours there.'}`,
    },
  ],
  [
    left,
    {
      subject: ImportSubject.subscribeAgain,
      title: () => 'People who follow in Slack, Discord, Google Chat or Teams',
      text: () => 'Instatus does not give their address, so they must subscribe again.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.unknownLeavers,
      title: () => 'Who left before this import',
      text: () =>
        'Instatus does not say who has left, so nobody can tell. Add no older list of subscribers here: some of them may have left since.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.senderAddress,
      title: () => 'Address your emails come from',
      text: () => 'It is set up on your server, with your own email provider.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.integrations,
      title: () => 'Domain, sign-in, monitors, on-call and integrations',
      text: () => 'They are not read. Set them up anew.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.updateAuthors,
      title: () => 'Who wrote an update',
      text: () => 'The names and addresses of your team are not read.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.logs,
      title: () => 'Analytics',
      text: () => 'They are not read.',
    },
  ],
  [
    left,
    {
      subject: ImportSubject.shortLinks,
      title: () => 'Addresses at instatus.com',
      text: () =>
        'They belong to Instatus. Leave the old page up with a last notice that says where the new one is.',
    },
  ],
];

/** @returns rules with others in the place of those about the same subject, and the rest of the others after them. */
export function replaceRules(
  rules: readonly OutcomeRule[],
  others: readonly OutcomeRule[],
): readonly OutcomeRule[] {
  const bySubject = new Map(others.map((rule) => [rule[1].subject, rule]));
  const known = new Set(rules.map(([, { subject }]) => subject));
  return [
    ...rules.map((rule) => bySubject.get(rule[1].subject) ?? rule),
    ...others.filter(([, { subject }]) => !known.has(subject)),
  ];
}

/** Every line of the report of an import from Instatus (F50, the import from Instatus §2 and §6): one for each subject. */
export const instatusReportRules: readonly OutcomeRule[] = replaceRules(
  importReportRules.filter(([, { subject }]) => !unfitSubjects.has(subject)),
  ownRules,
);
