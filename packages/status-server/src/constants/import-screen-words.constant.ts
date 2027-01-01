import { formatCount } from '../browser/format-count.js';
import { ImportStep } from '../enums/import-step.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';

/** Before anything is read. */
const start = {
  title: 'Import from Statuspage',
  note: 'Your page comes over from Atlassian Statuspage: components, uptime, incidents, templates and subscribers.',
  form: 'Read your page',
  key: 'API key of Statuspage',
  keyHint: 'It is used for this one reading, and not saved.',
  where: 'Where to get the key',
  whereSteps: [
    'An owner of your Statuspage account makes it there. Statuspage shows it once.',
    'It opens everything in the account, so give it an end.',
    'You need it again on the day you switch. Delete it at Statuspage once you have moved.',
  ],
  help: 'How to make one, by Atlassian',
  /** The support page that raw 15 §10 cites. */
  helpUrl: 'https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/',
  consequence: 'Nothing changes yet. You see first what comes over.',
  button: 'Read my page',
  keyMissing: 'Paste the key.',
  notAKey: 'This is not a key. A key is one word without spaces.',
  failed: 'Nothing was imported.',
  stopped: 'Not everything was read.',
  stoppedText:
    'The reading was stopped, and the key went with it. Give the key again, and it goes on from there. What is older than an hour is read again.',
  lastReport: 'See what the last import did',
};

/** While it is read. */
const reading = {
  title: 'Reading your page at Statuspage',
  finding: 'Finding your page',
  close: 'You can close this window.',
  closeText: 'The reading goes on without it. Come back here to see how far it is.',
  slow: 'Statuspage takes about one question each second. Many components or subscribers take a while.',
  lookAgain: 'Look again',
  progress: 'How far it is',
  parts: {
    settings: 'Settings',
    components: 'Components',
    incidents: 'Incidents and maintenances',
    templates: 'Templates and metrics',
    subscribers: 'Subscribers',
    uptime: 'Uptime',
  },
  counted: (count: number): string => `${formatCount(count)} by now`,
  uptimeAsked: (askedCount: number, waitingCount: number): string =>
    `${formatCount(askedCount)} of ${formatCount(askedCount + waitingCount)} questions asked`,
  timeLeft: (length: string): string => `At least ${length} more.`,
  states: { done: 'Read', now: 'Reading', later: 'Not yet' },
};

/** When the account has several pages. */
const choice = {
  title: 'Which page?',
  note: 'Your Statuspage account has several. Choose the one that becomes this status page. You can list the others on it later.',
  label: 'Page',
  none: 'Choose one',
  consequence: 'It is read next. Nothing changes yet.',
  button: 'Read this page',
  missing: 'Choose one of the pages.',
  otherKey: 'Use another key',
};

/** While it is written. */
const writing = {
  title: 'Importing your page',
  close: 'You can close this window.',
  closeText:
    'The import goes on without it. Readers see nothing new before your incidents are here.',
  steps: {
    [ImportStep.page]: 'Settings and images',
    [ImportStep.components]: 'Components',
    [ImportStep.uptime]: 'Uptime',
    [ImportStep.downtime]: 'Planned downtime',
    [ImportStep.incidents]: 'Incidents',
    [ImportStep.templates]: 'Templates',
    [ImportStep.subscribers]: 'Subscribers',
  } satisfies Record<ImportStep, string>,
  states: { done: 'Here', now: 'Coming over', later: 'Not yet' },
  stoppedTitle: 'The import is not finished',
  stopped: 'It was stopped before its end.',
  stoppedText: 'What came over stays, and nothing is lost.',
  lacking:
    'The import from Statuspage stopped before all incidents were here, so your page may lack some.',
  readAfresh: 'If it stops again and again, read everything afresh from Statuspage.',
  goOnConsequence: 'It goes on from where it was. You need no key for that.',
  goOn: 'Go on',
};

/** Once it is done. */
const done = {
  title: (pageName: string): string => `${pageName} is imported`,
  imported: 'Imported.',
  importedText: 'Readers see it in about a minute. Nobody was sent anything.',
  problems: 'What to look at',
  carried: 'What came over',
  added: 'What is new',
  refreshed: 'What was refreshed',
  unchanged: 'Everything else is as it was.',
  nothingNew: 'Nothing is new since the last import.',
  remaining: 'What waits or stays at Statuspage',
  manyThings: (count: number): string => `${formatCount(count)} things`,
  next: 'What to do next',
  nextSteps: {
    look: 'Compare the two pages',
    lookText: 'Components, open incidents and uptime.',
    email: 'Prepare status updates by email',
    emailText:
      'Do it on the day you switch: once the test email has passed, subscribers get what you publish here. Until then they get nothing.',
    team: 'Let your team in',
    teamText: 'Statuspage does not say who they are.',
    again: 'Import from Statuspage again on the day you switch',
    againText: 'It adds what is new, and keeps what you changed here.',
    key: 'Delete the API key at Statuspage',
    keyText: 'Once you have imported for the last time.',
  },
  others: 'Other pages of your account',
  othersWill: 'We read the state of each. Nothing is on your page yet.',
  othersButton: 'Look them up',
  othersMore: (count: number): string =>
    `${formatCount(count)} more. They are offered here once these are on the list.`,
};

/** Every fixed word of the import (F50, design part 3 §13; appendix §D, screen 11). */
export const importScreenWords = {
  ...{ start, reading, choice, writing, done },
  menu: 'Import',
  title: (pageName: string): string => `Import ${pageName} from Statuspage`,
  note: 'Everything there is read. Nothing has changed here yet.',
  readAt: (time: string): string => `Read ${time}.`,
  readAgain: 'Read it again',
  carried: 'What comes over',
  waiting: 'What waits for a later release',
  left: 'What stays at Statuspage',
  never: 'What no import can bring',
  neverCount: (count: number): string => `${formatCount(count)} things`,
  later: 'A later release',
  unnamed: (count: number): string => `${String(count)} more`,
  notDone: 'That did not work.',
  failures: {
    noChoice: 'Nobody chose a page for ten minutes, so the key was dropped. Give it again.',
    signedOut: 'You signed out, so the key was dropped. Give it again.',
    unforeseen:
      'Something went wrong here, and the log of the server says what. Nothing is lost: try again, and it goes on from there.',
  },
  apply: {
    title: 'Import',
    question: 'What should happen to them?',
    questionOpen: 'Choose one of the two.',
    /** When the button belonged to the preview of an earlier reading. */
    replaced: {
      title: 'Nothing was imported.',
      text: 'Another reading has taken the place of the one you saw. This is what comes over now.',
    },
    choices: {
      [OldSubscriberChoice.keep]: 'Keep them',
      [OldSubscriberChoice.ask]: 'Ask them first',
    },
    consequence:
      'What comes over goes on your status page, for everybody to see. No status updates are sent.',
    button: 'Import',
  },
} as const;
