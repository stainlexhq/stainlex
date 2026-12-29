import { LeaseName, logLine, type TeamNotice, TeamNoticeKind, toSafeText } from '@stainlex/status';

import { ServerJob } from '../enums/server-job.enum.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import type { ITimePartParts } from '../interfaces/i-time-part-parts.js';
import { readPage } from './read-page.function.js';
import { toTeamAlert } from './team-notice-text.function.js';

/**
 * Does once a minute what only the time asks for (F50, design part 2 §7 and §8.2): it starts and ends downtime, and tells the
 * team what it should hear of downtime and of open incidents.
 *
 * @remarks
 * Messages to the team are not public, so they do not wait for the gate; the steps do.
 */
export class TimePartService implements ITickPart {
  readonly leaseName = LeaseName.time;

  readonly configPart = ServerJob.clock;

  /** After a stop, the last states of the checks are old: they are read before downtime is ended over them. */
  readonly runsAfter = LeaseName.feed;

  /** @param parts - what changes the page, and what tells the team. */
  constructor(private readonly parts: ITimePartParts) {}

  /** Takes the steps, then tells the team, also when a step failed. Before the set-up there is no page, and nothing to do. */
  async run(): Promise<void> {
    const page = await readPage(this.parts.reader);
    if (page === null) return;
    try {
      await this.parts.clockServices.timeSteps.takeDueSteps(page.id);
    } finally {
      await this.tellTeam(page.id);
    }
  }

  /** Keeps nothing: the log and the team have it, and the next run looks at everything again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** Tells the team each thing once. */
  private async tellTeam(pageId: string): Promise<void> {
    const { waitingSteps, downtimeNotices, incidentReminders } = this.parts.clockServices;
    const lists = [
      (): Promise<TeamNotice[]> => waitingSteps.listNotices(pageId),
      (): Promise<TeamNotice[]> => downtimeNotices.listSoon(pageId),
      (): Promise<TeamNotice[]> => downtimeNotices.listHeld(pageId),
      (): Promise<TeamNotice[]> => downtimeNotices.listMissed(pageId),
      (): Promise<TeamNotice[]> => incidentReminders.listNotices(pageId),
    ];
    // One after the other: a notice remembers all that was told of the same incident before it.
    for (const list of lists) {
      for (const notice of await list()) await this.tell(notice);
    }
  }

  /** Tells one thing, unless another server does. What nobody could be told is told again in a minute. */
  private async tell(notice: TeamNotice): Promise<void> {
    const { alerts, adminUrl, clockServices, reportFailure } = this.parts;
    const { teamReminders } = clockServices;
    if (!(await teamReminders.claim(notice))) return;
    const alert = toTeamAlert(notice, adminUrl);
    if (notice.kind === TeamNoticeKind.stepsWaiting) {
      reportFailure(
        logLine`Status/NotCaughtUp: ${toSafeText(`${alert.title}. ${alert.text}`.replace(/\s+/g, ' '))}`,
      );
    }
    const isHeard = await alerts.tell(alert);
    if (!isHeard && alerts.hasChannels) await teamReminders.giveBack(notice);
  }
}
