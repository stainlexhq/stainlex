import { ServerJob } from '../enums/server-job.enum.js';

/** What the team calls the jobs of the server, beside the parts of `status.yml`. */
export const serverJobLabels: Readonly<Record<ServerJob, string>> = {
  [ServerJob.clock]: 'starting and ending downtime',
  [ServerJob.linkedPages]: 'reading the listed status pages',
  [ServerJob.linkedPageTrouble]: 'watching for listed status pages without a state',
  [ServerJob.conflictTrouble]: 'watching for changes made without the admin that did not fit',
  [ServerJob.retention]: 'deleting old rows of the database',
  [ServerJob.importQuestions]: 'asking imported subscribers to confirm',
};

/** The words of the messages to the team (F50, design part 1 §2). */
export const teamAlertWords = {
  /** Before every title, so that a phone shows at a glance what is speaking. */
  source: 'Status page',
  /** Before the name of a part that stopped. */
  stopped: 'Not working',
  /** Before the name of a part that is back. */
  back: 'Working again',
  /** Before the name of a part that works, but not all of it. */
  troubled: 'Look at this',
  /** Before the name of such a part, when some of that is over. */
  untroubled: 'Over',
  /** That nothing goes to subscribers for now. */
  mailPaused: {
    subject: 'emails to subscribers',
    text: (reason: string): string =>
      `They wait, and are tried again by themselves. The provider says: ${reason}`,
  },
  /** That messages to subscribers were given up, by the cause. */
  mailLost: {
    untested: {
      subject: 'emails to subscribers that were never sent, without a test',
      text: (count: number): string =>
        `${String(count)} waited for four hours and were given up: no test email has passed for the sender that is in status.yml now. Send one in the settings.`,
    },
    refused: {
      subject: 'emails to subscribers that were never sent',
      text: (count: number, reason: string): string =>
        `${String(count)} waited for four hours and were given up. Of one of them we know: ${reason}`,
    },
  },
  /** The last line of a message with many lines. */
  andMore: (count: number): string => `And ${count} more.`,
  /** The text of the link in Slack. */
  openLink: 'Open the admin',
} as const;
