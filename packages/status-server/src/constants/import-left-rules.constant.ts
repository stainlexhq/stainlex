import { ImportSubject } from '../enums/import-subject.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import type { IStagedPage } from '../interfaces/i-staged-documents.js';
import { countLostPeople } from '../services/import-facts.function.js';
import { countThings, importListNames } from './import-report-words.constant.js';
import { importSourceNames } from './import-source-names.constant.js';

/** The colours that have no place here, in Statuspage's order. */
const otherColours = [
  ...['background', 'text', 'light text', 'green', 'yellow', 'orange', 'blue', 'red'],
  ...['borders', 'charts', 'days without data'],
];

/** @returns the images that have no place here. */
function listOtherImages({ hero_cover, twitter_logo }: IStagedPage): string[] {
  return [
    ...((hero_cover?.original_url ?? '') === '' ? [] : ['Cover image']),
    ...((twitter_logo?.url ?? '') === '' ? [] : ['Picture for X']),
  ];
}

/** @returns why lists stayed behind. */
function describeRefusedLists({ endlessLists, refusedLists }: IImportFacts): string {
  if (endlessLists.length === 0) return 'Your key or your plan there does not allow it.';
  const names = endlessLists.map((kind) => importListNames.get(kind) ?? kind).join(', ');
  const others =
    endlessLists.length === refusedLists.length
      ? ''
      : ' Your key or your plan there does not allow the others.';
  return `The same rows came again and again, without an end, so nothing of it was taken: ${names}.${others}`;
}

/** What does not come over, first what this account has, then what no account can bring (F50, the move from Statuspage). */
export const importLeftRules: readonly IImportReportRule[] = [
  {
    subject: ImportSubject.refusedLists,
    count: ({ refusedLists }) => refusedLists.length,
    title: (_count, { endlessLists, source }) =>
      `What ${importSourceNames[source]} ${endlessLists.length === 0 ? 'refused to give' : 'did not give'}`,
    text: describeRefusedLists,
    names: ({ refusedLists }) => refusedLists.map((kind) => importListNames.get(kind) ?? kind),
  },
  {
    subject: ImportSubject.unreadSubscribers,
    count: ({ unreadCount }) => unreadCount,
    title: (count) => `${countThings(count, 'subscriber')} more than Statuspage listed`,
    text: () =>
      'Statuspage counts more people than it gave. Some may have signed up while it was read. Import again before you switch.',
  },
  {
    subject: ImportSubject.timeZone,
    count: ({ zoneId }) => (zoneId === null ? 1 : 0),
    title: () => 'Time zone',
    text: () =>
      'Nobody here knows this name, so your page keeps its own. Look at it in the settings.',
    names: ({ page }) => (page.time_zone === null ? [] : [page.time_zone]),
  },
  {
    subject: ImportSubject.postmortemDrafts,
    count: ({ drafts }) => drafts.count,
    title: (count) =>
      countThings(count, 'postmortem nobody published', 'postmortems nobody published'),
    text: ({ source }) =>
      `Drafts stay behind. Copy the text from ${importSourceNames[source]} if you still want it.`,
    names: ({ drafts }) => drafts.names,
  },
  {
    subject: ImportSubject.emptyEvents,
    count: ({ emptyEvents }) => emptyEvents.count,
    title: (count) =>
      countThings(count, 'incident without an update', 'incidents without an update'),
    text: ({ source }) =>
      `Here the updates say how an incident stands, so one without any stays behind. Write an update at ${importSourceNames[source]} if you want it.`,
    names: ({ emptyEvents }) => emptyEvents.names,
  },
  {
    subject: ImportSubject.unusableIds,
    count: ({ unusableIds }) => unusableIds.count,
    title: (count) => `${countThings(count, 'thing')} with an id that cannot be used`,
    text: () =>
      'Here an id is part of an address, and has 12 to 40 lower-case letters and digits. Whatever has another one, or an update with another one, stays behind.',
    names: ({ unusableIds }) => unusableIds.names,
  },
  {
    subject: ImportSubject.subscribeAgain,
    count: countLostPeople,
    title: (count) => `${countThings(count, 'subscriber')} in Slack or Teams`,
    text: () => 'Statuspage does not give their address, so they must subscribe again.',
  },
  {
    subject: ImportSubject.peopleWhoLeftHere,
    count: ({ arrivals }) => arrivals.counts[SubscriberArrival.left],
    title: (count) => countThings(count, 'person who left here', 'people who left here'),
    text: () =>
      'They ended their status updates on this page, or your team deleted them. No import brings them back.',
  },
  {
    subject: ImportSubject.peopleAskedBefore,
    count: ({ arrivals }) => arrivals.counts[SubscriberArrival.askedBefore],
    title: (count) =>
      countThings(count, 'person who was asked before', 'people who were asked before'),
    text: () => 'They have not said yes, and nobody is asked twice. They can sign up on your page.',
  },
  {
    subject: ImportSubject.knownSubscribers,
    count: ({ arrivals: { counts } }) =>
      counts[SubscriberArrival.known] + counts[SubscriberArrival.repeated],
    title: (count) =>
      countThings(count, 'subscriber who is here already', 'subscribers who are here already'),
    text: () => 'They stay as they are here, with what they chose here.',
  },
  {
    subject: ImportSubject.goneChoices,
    count: ({ arrivals }) => arrivals.choiceGoneCount,
    title: (count) => `${countThings(count, 'subscriber')}: what they chose is gone`,
    text: ({ source }) =>
      `${importSourceNames[source]} names no component for them that is still there. They get nothing until they choose anew on your page.`,
  },
  {
    subject: ImportSubject.unusableAddresses,
    count: ({ arrivals }) => arrivals.unusableCount,
    title: (count) => `${countThings(count, 'address', 'addresses')} that cannot be used`,
    text: () => 'No email can go to them as they are written there.',
  },
  {
    subject: ImportSubject.unconfirmedSubscribers,
    count: ({ unconfirmedCount }) => unconfirmedCount,
    title: (count) =>
      countThings(count, 'person who never confirmed', 'people who never confirmed'),
    text: () => 'They never said yes, so they are not read.',
  },
  {
    subject: ImportSubject.hiddenUptime,
    count: ({ components }) => components.uptimeHidden.count,
    title: (count) => `Uptime of ${countThings(count, 'component')}`,
    text: () => 'Statuspage gives it only for components whose uptime is shown.',
    names: ({ components }) => components.uptimeHidden.names,
  },
  {
    subject: ImportSubject.lostOutages,
    count: ({ lostOutages }) => lostOutages.count,
    title: (count) => `An outage of ${countThings(count, 'component')}`,
    text: () =>
      'Somebody set it by hand on the day of the import, and it was over before. Statuspage does not say when it was, so the uptime here is a little higher.',
    names: ({ lostOutages }) => lostOutages.names,
  },
  {
    subject: ImportSubject.otherImages,
    count: ({ page }) => listOtherImages(page).length,
    title: () => 'Other images',
    text: () => 'There is no place for them here.',
    names: ({ page }) => listOtherImages(page),
  },
  {
    subject: ImportSubject.otherColours,
    count: () => otherColours.length,
    title: (count) => countThings(count, 'other colour'),
    text: () =>
      `For ${otherColours.slice(0, -1).join(', ')} and ${otherColours.at(-1) ?? ''}. Your page has its own; change them with your own CSS in the settings.`,
  },
  {
    subject: ImportSubject.senderAddress,
    count: ({ page }) => ((page.notifications_from_email ?? '') === '' ? 0 : 1),
    title: () => 'Address your emails come from',
    text: () => 'It is set up on your server, with your own email provider.',
  },
  {
    subject: ImportSubject.teamMembers,
    title: () => 'Your team',
    text: () => 'Add the people who work on your page under People and keys.',
  },
  {
    subject: ImportSubject.customCode,
    title: () => 'Your own CSS and HTML, sign-in, domain and integrations',
    text: () =>
      'Statuspage does not give them. Copy your CSS and HTML into the settings, and set up the rest anew.',
  },
  {
    subject: ImportSubject.statusChanges,
    title: () => 'Status changes without an incident',
    text: () => 'Statuspage does not list them. They count in the uptime of their day.',
  },
  {
    subject: ImportSubject.updateAuthors,
    title: () => 'Who wrote an update',
    text: () => 'Statuspage does not say.',
  },
  {
    subject: ImportSubject.logs,
    title: () => 'Activity log and page views',
    text: () => 'Statuspage has no way to take them out.',
  },
  {
    subject: ImportSubject.shortLinks,
    title: () => 'Short links (stspg.io)',
    text: () => 'They belong to Atlassian and end with your page there.',
  },
];
