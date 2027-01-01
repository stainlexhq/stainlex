import { formatCount } from '../browser/format-count.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type { IImportEventFacts, IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import type { IStagedPage } from '../interfaces/i-staged-documents.js';
import { formatDay } from '../services/format-day.function.js';
import { countPeopleWhoLeft } from '../services/import-facts.function.js';
import { countThings, joinWords } from './import-report-words.constant.js';
import { importSourceNames } from './import-source-names.constant.js';
import { importSourceWords } from './import-source-words.constant.js';

/** @returns whether somebody has filled in a text there. */
function isFilled(text: string | null): boolean {
  return text !== null && text.trim() !== '';
}

/** @returns which settings of the page come over: only those that somebody has set. */
function describeSettings({ page, zoneId }: IImportFacts): string {
  const settings: ReadonlyArray<readonly [boolean, string]> = [
    [true, 'name'],
    [isFilled(page.headline), 'headline'],
    [isFilled(page.page_description), 'description'],
    [isFilled(page.url), 'link to your website'],
    [isFilled(page.support_url), 'link to your support'],
    [zoneId !== null, `time zone (${zoneId ?? ''})`],
    [page.hidden_from_search === true, 'that search engines leave it out'],
  ];
  const words = joinWords(settings.flatMap(([isSet, word]) => (isSet ? [word] : [])));
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

/**
 * @returns the images that have a place here.
 * @remarks UNCONFIRMED: that `transactional_logo` is the logo of the page; the trial page had no image (raw 18).
 */
function listImages({ favicon_logo, transactional_logo }: IStagedPage): string[] {
  return [
    ...(isFilled(transactional_logo.original_url ?? null) ? ['Logo'] : []),
    ...(isFilled(favicon_logo.url ?? null) ? ['Browser icon'] : []),
  ];
}

/** @returns a day of the page's zone, such as `5 Feb 2024`. */
function describeOldest({ events, zoneId }: IImportFacts): string {
  const { oldestAt } = events;
  return oldestAt === null
    ? ''
    : ` The history goes back to ${formatDay(Date.parse(oldestAt), zoneId ?? 'UTC')}.`;
}

/** @returns `1 is` or `3 are`, and the rest; nothing for none. */
function describeSome(count: number, rest: string): string {
  return count === 0 ? '' : ` ${countThings(count, 'is', 'are')} ${rest}.`;
}

/** @returns a day that is written as `YYYY-MM-DD`. */
function describeDay(day: string | null): string {
  return day === null ? '' : formatDay(Date.parse(day), 'UTC');
}

/** @returns when the oldest incident began, and how many are open. */
function describeHistory(facts: IImportFacts, open: string): string {
  const some = describeSome(facts.events.openIncidentCount, open);
  return `${importSourceWords[facts.source].history}${describeOldest(facts)}${some}`;
}

/** @returns how many maintenances go on or are to come, and who hears of those. */
function describePlans({ events }: IImportFacts, planned: string): string {
  const { plannedCount, runningCount } = events;
  const isTold =
    plannedCount === 0 ? '' : ' Status updates about them are off until you switch them on here.';
  return `Here they are called planned downtime.${describeSome(runningCount, 'going on')}${describeSome(plannedCount, planned)}${isTold}`;
}

/** @returns what follows "3 are still to come": which start by themselves, as they were set at the service. */
function describeStarts({ plannedCount, selfStartingCount }: IImportEventFacts): string {
  const [starts, them] =
    plannedCount === 1 ? ['starts by itself', 'it'] : ['start by themselves', 'them'];
  if (selfStartingCount === plannedCount) return `, and ${starts} here`;
  if (selfStartingCount === 0) return `, and somebody has to start ${them} here`;
  const otherCount = plannedCount - selfStartingCount;
  const some =
    selfStartingCount === 1
      ? '1 starts by itself'
      : `${formatCount(selfStartingCount)} start by themselves`;
  return `: ${some} here, and somebody has to start the other ${otherCount === 1 ? 'one' : formatCount(otherCount)}`;
}

/** @returns the same of those who were taken out. */
function describeWereTakenOut(count: number): string {
  if (count === 0) return '';
  return ` ${countThings(count, 'of them was', 'of them were')} subscribed here, and taken out.`;
}

/** @returns what is said of those who left there and are here by an import; nothing for nobody. */
function describeTakenOut(count: number): string {
  if (count === 0) return '';
  return count === 1
    ? ' 1 of them gets status updates here, and is taken out.'
    : ` ${countThings(count, 'of them get', 'of them get')} status updates here, and are taken out.`;
}

/** What comes over (F50, the move from Statuspage, "What is carried"). */
export const importCarriedRules: readonly IImportReportRule[] = [
  {
    subject: ImportSubject.pageSettings,
    title: () => 'Name and settings',
    text: describeSettings,
  },
  {
    subject: ImportSubject.linkColour,
    title: () => 'Link colour',
    text: ({ page }) =>
      `#${page.css_link_color} becomes the one colour of your page: links, buttons and emails follow it.`,
    doneText: ({ page }) =>
      `#${page.css_link_color} is now the one colour of your page: links, buttons and emails follow it.`,
  },
  {
    subject: ImportSubject.images,
    count: ({ page }) => listImages(page).length,
    title: () => 'Images',
    text: () => 'They are fetched once and kept with your page.',
    doneText: () => 'They are kept with your page.',
    names: ({ page }) => listImages(page),
  },
  {
    subject: ImportSubject.components,
    count: ({ components }) => components.count,
    title: (count) => countThings(count, 'component'),
    text: ({ components }) =>
      components.groupCount === 0
        ? 'With their order, descriptions and start dates.'
        : `With their order, descriptions and start dates, and ${countThings(components.groupCount, 'group')}.`,
  },
  {
    subject: ImportSubject.uptime,
    count: ({ uptime }) => uptime.componentCount,
    title: (count) => `Uptime of ${countThings(count, 'component')}`,
    text: ({ uptime }) =>
      `One total for each day, ${describeDay(uptime.firstDay)} to ${describeDay(uptime.lastDay)}. Later days are worked out here.`,
  },
  {
    subject: ImportSubject.incidents,
    count: ({ events }) => events.incidentCount,
    title: (count) => countThings(count, 'incident'),
    text: (facts) => describeHistory(facts, 'still open, and will be open here'),
    doneText: (facts) => describeHistory(facts, 'open here'),
  },
  {
    subject: ImportSubject.maintenances,
    count: ({ events }) => events.maintenanceCount,
    title: (count) => countThings(count, 'maintenance'),
    text: (facts) => describePlans(facts, `still to come${describeStarts(facts.events)}`),
  },
  {
    subject: ImportSubject.postmortems,
    count: ({ events }) => events.postmortemCount,
    title: (count) => countThings(count, 'postmortem'),
    text: ({ source }) => `Shown with the incident, as at ${importSourceNames[source]}.`,
  },
  {
    subject: ImportSubject.templates,
    count: ({ templates }) => templates.count,
    title: (count) => countThings(count, 'template'),
    text: () => 'With their texts and components.',
  },
  {
    subject: ImportSubject.emailSubscribers,
    count: ({ arrivals }) =>
      arrivals.counts[SubscriberArrival.added] + arrivals.counts[SubscriberArrival.asked],
    title: (count) => countThings(count, 'email subscriber'),
    text: () => 'With the components they chose.',
  },
  {
    subject: ImportSubject.refreshedSubscribers,
    count: ({ arrivals }) => arrivals.counts[SubscriberArrival.refreshed],
    title: (count) =>
      countThings(count, 'subscriber who came before', 'subscribers who came before'),
    text: ({ source }) =>
      `They chose something else at ${importSourceNames[source]} since, and nothing here.`,
  },
  {
    subject: ImportSubject.refusedAddresses,
    count: ({ arrivals }) => arrivals.counts[SubscriberArrival.setAside],
    title: (count) =>
      countThings(count, 'address that refuses email', 'addresses that refuse email'),
    text: () => 'Set aside here too: nothing is sent there.',
  },
  {
    subject: ImportSubject.peopleWhoLeft,
    count: countPeopleWhoLeft,
    title: (count) => countThings(count, 'person who left', 'people who left'),
    text: ({ arrivals }) =>
      `Only a code made from each address is kept, so that nobody writes to them again.${describeTakenOut(arrivals.takenOutCount)}`,
    doneText: ({ arrivals }) =>
      `Only a code made from each address is kept, so that nobody writes to them again.${describeWereTakenOut(arrivals.takenOutCount)}`,
  },
];
