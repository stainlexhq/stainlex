import { ServerJob } from '../enums/server-job.enum.js';

/** What the team calls the jobs of the server, beside the parts of `status.yml`. */
export const serverJobLabels = [
  { part: ServerJob.clock, label: 'starting and ending downtime' },
] as const;

/** The words of the messages to the team (F50, design part 1 §2). */
export const teamAlertWords = {
  /** Before every title, so that a phone shows at a glance what is speaking. */
  source: 'Status page',
  /** Before the name of a part that stopped. */
  stopped: 'Not working',
  /** Before the name of a part that is back. */
  back: 'Working again',
  /** The text of the link in Slack. */
  openLink: 'Open the admin',
} as const;
