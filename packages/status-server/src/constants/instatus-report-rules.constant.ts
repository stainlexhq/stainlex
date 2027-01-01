import { formatCount } from '../browser/format-count.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type { IImportEventFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import { describePlans } from './import-carried-rules.constant.js';
import { importReportRules } from './import-report-rules.constant.js';
import { countThings } from './import-report-words.constant.js';
import { hasUsableColour, instatusLeftRules } from './instatus-left-rules.constant.js';

/** A line of the report, with what becomes of its subject. */
type OutcomeRule = readonly [ImportOutcome, IImportReportRule];

const { carried, left, waiting } = ImportOutcome;

/** What Statuspage's report has a line for, and Instatus either lacks or does not say. */
const unfitSubjects: ReadonlySet<ImportSubject> = new Set([
  ...[ImportSubject.incidentMetadata, ImportSubject.mailLook, ImportSubject.signUpSwitches],
  // One that is hidden there does not come over at all.
  ImportSubject.onlyWhenDegraded,
  ...[ImportSubject.templateFolders, ImportSubject.posts, ImportSubject.incidentFollowers],
  ImportSubject.unreadSubscribers,
  // It gives the uptime of every component, and every outage.
  ...[ImportSubject.hiddenUptime, ImportSubject.statusChanges],
]);

/** @returns what follows "3 are still to come": which start by themselves, as they were set at Instatus. */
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
    carried,
    {
      subject: ImportSubject.maintenances,
      count: ({ events }) => events.maintenanceCount,
      title: (count) => countThings(count, 'maintenance'),
      text: (facts) => describePlans(facts, `still to come${describeStarts(facts.events)}`),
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
  ...instatusLeftRules.map((rule) => [left, rule] as const),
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
