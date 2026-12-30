import {
  type IDowntimeHeldNotice,
  type IDowntimeMissedNotice,
  type IDowntimeSoonNotice,
  type IOpenIncidentNotice,
  type IStepsWaitingNotice,
  joinNames,
  type TeamNotice,
  TeamNoticeKind,
} from '@stainlex/status';

import { teamNoticeWords } from '../constants/team-notice-words.constant.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import { describeDraftNotice, isDraftNotice } from './draft-notice-text.function.js';
import { formatMoment } from './format-moment.function.js';

const { steps: stepNames, waiting, soon, held, missed, open } = teamNoticeWords;
const hourMs = 3_600_000;

/** From how many hours on the days are counted. */
const hoursInWords = 48;

/** A title, and the lines under it. */
type AlertWords = Pick<ITeamAlert, 'title' | 'text'>;

/**
 * Writes a notice as a message to the team.
 *
 * @param notice - what there is to tell.
 * @param adminUrl - `adminUrl` of `status.yml`; `null` when it does not say.
 * @returns the message. It leads to the screen where the buttons are.
 */
export function toTeamAlert(notice: TeamNotice, adminUrl: string | null): ITeamAlert {
  const screen =
    notice.kind === TeamNoticeKind.incidentOpen || isDraftNotice(notice) ? 'incidents' : 'downtime';
  const link = adminUrl === null ? null : new URL(`/${screen}/${notice.incidentId}`, adminUrl).href;
  return { ...describeNotice(notice), link };
}

function describeNotice(notice: TeamNotice): AlertWords {
  if (isDraftNotice(notice)) return describeDraftNotice(notice);
  switch (notice.kind) {
    case TeamNoticeKind.stepsWaiting:
      return describeWaiting(notice);
    case TeamNoticeKind.downtimeSoon:
      return describeSoon(notice);
    case TeamNoticeKind.downtimeHeld:
      return describeHeld(notice);
    case TeamNoticeKind.downtimeMissed:
      return describeMissed(notice);
    case TeamNoticeKind.incidentOpen:
      return describeOpen(notice);
  }
}

function describeWaiting({ name, steps }: IStepsWaitingNotice): AlertWords {
  const lines = steps.map(({ step, dueAt }) => waiting.step(stepNames[step], formatMoment(dueAt)));
  return { title: waiting.title(name), text: [...lines, waiting.text].join('\n') };
}

function describeSoon(notice: IDowntimeSoonNotice): AlertWords {
  const { name, scheduledFor, scheduledUntil, isStartAutomatic } = notice;
  const window = soon.window(formatMoment(scheduledFor), formatMoment(scheduledUntil));
  const start = isStartAutomatic ? soon.automatic : soon.byHand;
  return { title: soon.title(name), text: `${window}\n${start}` };
}

function describeHeld({ name, failingNames, scheduledUntil }: IDowntimeHeldNotice): AlertWords {
  const write = failingNames.length === 1 ? held.text : held.textOfMany;
  const text = write(joinNames(failingNames), formatMoment(scheduledUntil));
  return { title: held.title(name), text: `${text}\n${held.choice}` };
}

function describeMissed({ name, steps, isNeverStarted }: IDowntimeMissedNotice): AlertWords {
  if (isNeverStarted) {
    const text = steps.map(({ dueAt }) => missed.neverStarted(formatMoment(dueAt))).join('\n');
    return { title: missed.neverStartedTitle(name), text };
  }
  const lines = steps.map(({ step, dueAt, takenAt }) =>
    missed.step(stepNames[step], formatMoment(dueAt), formatMoment(takenAt)),
  );
  return { title: missed.title(name), text: [...lines, missed.text].join('\n') };
}

function describeOpen({ name, openForMs, lastUpdateAt }: IOpenIncidentNotice): AlertWords {
  const hours = Math.floor(openForMs / hourMs);
  const length = hours < hoursInWords ? open.hours(hours) : open.days(Math.floor(hours / 24));
  const text = open.text(formatMoment(lastUpdateAt));
  return { title: open.title(length, name), text: `${text}\n${open.choice}` };
}
