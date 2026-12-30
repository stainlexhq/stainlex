import {
  DraftHold,
  draftRules,
  type IAutomaticIncidentNotice,
  type IChecksPassingNotice,
  type IDraftWaitingNotice,
  type IDraftWithdrawnNotice,
  type IFailingComponent,
  joinNames,
  type TeamNotice,
  TeamNoticeKind,
} from '@stainlex/status';

import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import { teamNoticeWords } from '../constants/team-notice-words.constant.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import { formatMoment } from './format-moment.function.js';

const { automatic, draft, withdrawn, passing } = teamNoticeWords;

/** How many components a message lists. The draft has them all. */
const mostComponents = 5;

/** What the checks of the monitor bring about, for the team to hear (F50, design part 2 §6.5). */
type DraftNotice =
  IDraftWaitingNotice | IDraftWithdrawnNotice | IAutomaticIncidentNotice | IChecksPassingNotice;

const draftKinds: readonly TeamNoticeKind[] = [
  ...[TeamNoticeKind.draftWaiting, TeamNoticeKind.draftWithdrawn, TeamNoticeKind.checksPassing],
  TeamNoticeKind.automaticIncident,
];

/** A title, and the lines under it. */
type AlertWords = Pick<ITeamAlert, 'title' | 'text'>;

/** @returns whether a notice is about a draft, or about an incident whose checks pass again. */
export function isDraftNotice(notice: TeamNotice): notice is DraftNotice {
  return draftKinds.includes(notice.kind);
}

/**
 * Writes such a notice as a message to the team. It names the checks, which readers never see.
 *
 * @param notice - what there is to tell.
 * @returns the title and the text.
 */
export function describeDraftNotice(notice: DraftNotice): AlertWords {
  switch (notice.kind) {
    case TeamNoticeKind.draftWaiting:
      return describeDraft(notice);
    case TeamNoticeKind.draftWithdrawn:
      return describeWithdrawn(notice);
    case TeamNoticeKind.automaticIncident:
      return describeAutomatic(notice);
    case TeamNoticeKind.checksPassing:
      return describePassing(notice);
  }
}

function describeDraft(notice: IDraftWaitingNotice): AlertWords {
  const { name, isRepeated, failing } = notice;
  return {
    title: isRepeated ? draft.repeatedTitle(name) : draft.title(name),
    text: [...listFailing(failing), ...describeHold(notice), draft.choice].join('\n'),
  };
}

/** @returns why a draft of a component on automatic waits all the same; nothing for any other. */
function describeHold({ hold, limitedNames }: IDraftWaitingNotice): string[] {
  switch (hold) {
    case DraftHold.dayLimit: {
      const names = joinNames(limitedNames);
      return [draft.dayLimit(names, draftRules.automaticPerDay, limitedNames.length === 1)];
    }
    case DraftHold.catchUp:
      return [draft.catchUp];
    case null:
      return [];
  }
}

function describeAutomatic(notice: IAutomaticIncidentNotice): AlertWords {
  const { name, startedAt, resolvedAt, isReturned, failing } = notice;
  if (resolvedAt !== null) {
    const text = automatic.resolvedText(formatMoment(startedAt), formatMoment(resolvedAt));
    return { title: automatic.resolvedTitle(name), text };
  }
  return {
    title: isReturned ? automatic.returnedTitle(name) : automatic.title(name),
    text: [...listFailing(failing), automatic.choice].join('\n'),
  };
}

/** @returns a line for each component that fails, the first few of many. */
function listFailing(failing: readonly IFailingComponent[]): string[] {
  const lines = failing.slice(0, mostComponents).map(describeFailing);
  const rest = failing.length - lines.length;
  return rest > 0 ? [...lines, teamAlertWords.andMore(rest)] : lines;
}

/** @returns what the checks say of one component. */
function describeFailing({ name, checkNames, failingSince }: IFailingComponent): string {
  const time = formatMoment(failingSince);
  if (checkNames.length === 0) return draft.noCheck(name, time);
  const write = checkNames.length === 1 ? draft.check : draft.checks;
  return write(name, joinNames(checkNames), time);
}

function describeWithdrawn({ name, startedAt, endedAt }: IDraftWithdrawnNotice): AlertWords {
  const text = withdrawn.text(formatMoment(startedAt), formatMoment(endedAt));
  return { title: withdrawn.title(name), text: `${text}\n${withdrawn.choice}` };
}

function describePassing({ name, passingSince }: IChecksPassingNotice): AlertWords {
  const lines = passingSince === null ? [] : [passing.since(formatMoment(passingSince))];
  return { title: passing.title(name), text: [...lines, passing.choice].join('\n') };
}
