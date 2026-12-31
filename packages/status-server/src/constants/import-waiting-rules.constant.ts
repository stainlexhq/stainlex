import { ImportSubject } from '../enums/import-subject.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import type { IStagedPage } from '../interfaces/i-staged-documents.js';
import { isPrivatePage } from '../services/import-facts.function.js';
import { countThings } from './import-report-words.constant.js';
import { importSourceNames } from './import-source-names.constant.js';

/** The footer that Statuspage writes by itself, with the name of the page in the middle (the trial page, raw 18). */
const usualFooter =
  /^You received this email because you are subscribed to .*'s service status notifications\.$/s;

/** @returns the parts of the look of emails that somebody has set. */
function listMailLook({ email_logo, notifications_email_footer }: IStagedPage): string[] {
  const footer = (notifications_email_footer ?? '').trim();
  return [
    ...(footer === '' || usualFooter.test(footer) ? [] : ['Footer']),
    ...((email_logo?.original_url ?? '') === '' ? [] : ['Logo']),
  ];
}

/** @returns the ways to follow the page that are switched off there and are always there here. */
function listClosedWays({ allow_email_subscribers, allow_rss_atom_feeds }: IStagedPage): string[] {
  return [
    ...(allow_email_subscribers === false ? ['Email'] : []),
    ...(allow_rss_atom_feeds === false ? ['Feeds'] : []),
  ];
}

/** @returns 1 when something is so, for a line that is there or not. */
function countIf(isSo: boolean): number {
  return isSo ? 1 : 0;
}

/** What waits for a later release (F50, coverage table). Each names the release. */
export const importWaitingRules: ReadonlyArray<
  IImportReportRule & Required<Pick<IImportReportRule, 'release'>>
> = [
  {
    subject: ImportSubject.privatePage,
    release: 'R5',
    count: ({ page }) => countIf(isPrivatePage(page)),
    title: () => 'A page for some readers only',
    text: () => 'Here everybody can read a page.',
  },
  {
    subject: ImportSubject.heldSubscribers,
    release: 'R2',
    count: ({ arrivals }) => arrivals.counts[SubscriberArrival.held],
    title: (count) => `${countThings(count, 'subscriber')} by text message, webhook or Teams`,
    text: () => 'They come over and get nothing until then.',
    doneText: () => 'They are here, and get nothing until then.',
  },
  {
    subject: ImportSubject.onlyWhenDegraded,
    release: 'R2',
    count: ({ components }) => components.onlyWhenDegraded.count,
    title: (count) =>
      countThings(
        count,
        'component that shows only during trouble',
        'components that show only during trouble',
      ),
    text: () => 'The setting is kept. Until then nothing is hidden.',
    names: ({ components }) => components.onlyWhenDegraded.names,
  },
  {
    subject: ImportSubject.incidentMetadata,
    release: 'R2',
    count: ({ events }) => events.metadataCount,
    title: (count) => countThings(count, 'incident with metadata', 'incidents with metadata'),
    text: () => 'It is kept. Until then nobody sees it here.',
  },
  {
    subject: ImportSubject.mailLook,
    release: 'R2',
    count: ({ page }) => listMailLook(page).length,
    title: () => 'Look of your emails',
    text: () =>
      'Not kept: copy it from Statuspage. Until then emails have the name and logo of your page.',
    names: ({ page }) => listMailLook(page),
  },
  {
    subject: ImportSubject.signUpSwitches,
    release: 'R2',
    count: ({ page }) => listClosedWays(page).length,
    title: () => 'Ways to follow that you switched off',
    text: () => 'Until then people can follow your page in these ways too.',
    names: ({ page }) => listClosedWays(page),
  },
  {
    subject: ImportSubject.templateFolders,
    release: 'R2',
    count: ({ templates }) => templates.inFolderCount,
    title: (count) => countThings(count, 'template in a folder', 'templates in folders'),
    text: () =>
      'The templates come over in one list. Statuspage does not give the names of folders.',
    doneText: () =>
      'The templates are here in one list. Statuspage does not give the names of folders.',
  },
  {
    subject: ImportSubject.metrics,
    release: 'R3',
    count: ({ metrics }) => metrics.count,
    title: (count) => countThings(count, 'metric'),
    text: () =>
      'Not kept: to be set up again then. Statuspage never gives the figures of the past.',
    names: ({ metrics }) => metrics.names,
  },
  {
    subject: ImportSubject.posts,
    release: 'R3',
    count: ({ page }: IImportFacts) => countIf((page.twitter_username ?? '') !== ''),
    title: () => 'Posts to X',
    text: () => 'Until then nothing is posted from here.',
  },
  {
    subject: ImportSubject.automationAddresses,
    release: 'R3',
    title: () => 'Email addresses that change a component',
    text: ({ source }) =>
      `They belong to ${importSourceNames[source]}. If a tool of yours writes to one, use the API until then.`,
  },
  {
    subject: ImportSubject.followedCompanies,
    release: 'R3',
    title: () => 'Components that follow another company',
    text: () =>
      'They come over as ordinary ones, since Statuspage does not say which they are. To follow a company now, add its page to the status hub.',
    doneText: () =>
      'They are ordinary ones here, since Statuspage does not say which they are. To follow a company now, add its page to the status hub.',
  },
  {
    subject: ImportSubject.incidentFollowers,
    release: 'R2',
    title: () => 'People who follow one incident only',
    text: () => 'They are not read. They hear no more of that incident.',
  },
  {
    subject: ImportSubject.audience,
    release: 'R5',
    title: () => 'Readers and groups of an audience page',
    text: ({ source }) =>
      `If each reader sees other parts of your page, stay with ${importSourceNames[source]} until then.`,
  },
];
