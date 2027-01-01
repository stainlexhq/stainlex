import { clockTimes, type PageTimeService } from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import type { IDowntimeStepsView } from '../interfaces/i-downtime-steps-view.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { steps: words } = downtimeWords;

/** @returns a line about telling people. It is there also while there is nothing to say, for the script to fill it in. */
function renderToldRow(name: 'now' | 'before', time: SafeHtml, text: string): SafeHtml {
  return safeHtml`<li data-told-row="${name}"${text === '' ? ' hidden' : ''}>${time}<span data-told="${name}">${text}</span></li>
`;
}

/** @returns one of two texts. Both are there, for the script to swap them. */
function renderEither(name: string, isYes: boolean, yes: string, no: string): SafeHtml {
  return safeHtml`<span data-${name}="yes"${isYes ? '' : ' hidden'}>${yes}</span><span data-${name}="no"${isYes ? ' hidden' : ''}>${no}</span>`;
}

/**
 * Works out when the team is told of downtime beforehand.
 *
 * @param pageTime - writes the time.
 * @param startMs - the planned start, in milliseconds since 1970.
 * @param zoneId - the person's zone.
 * @param nowMs - now.
 * @returns the time; empty when it has passed.
 */
export function formatTeamTime(
  pageTime: PageTimeService,
  startMs: number,
  zoneId: string,
  nowMs: number,
): string {
  const atMs = startMs - clockTimes.tellTeamBeforeMs;
  return atMs > nowMs ? pageTime.formatClock(atMs, zoneId) : '';
}

/**
 * Draws what happens next, and when (F50, look guide §6, `.steps`): what happens by itself, and what a person has to do.
 *
 * @param view - the times, and what is on.
 * @param hasTeamAlerts - whether the team is told on any channel. If not, the panel does not speak of it.
 * @returns the panel.
 */
export function renderSteps(view: IDowntimeStepsView, hasTeamAlerts: boolean): SafeHtml {
  const { start, end, team, isStarting, isEnding, isReleasing, zoneText, isNew } = view;
  const { before, told } = view;
  const first = isNew
    ? safeHtml`<li><time>${words.now}</time><span>${words.nowText}</span></li>
${renderToldRow('now', safeHtml`<time></time>`, told.now)}`
    : '';
  const teamRow = hasTeamAlerts
    ? safeHtml`<li data-team${team === '' ? ' hidden' : ''}><time data-time="team">${team}</time><span>${words.team}</span></li>
`
    : '';
  const beforeRow = renderToldRow(
    'before',
    safeHtml`<time data-time="before">${before}</time>`,
    told.before,
  );
  const startText = renderEither('starting', isStarting, words.starts, words.startsByHand);
  const endText = renderEither('ending', isEnding, words.ends, words.endsByHand);
  const release = renderEither('releasing', isReleasing, words.released, words.kept);
  return safeHtml`<section class="panel" data-steps${start === '' ? ' hidden' : ''}><div class="panel-header"><h2 class="panel-title">${words.title}</h2><span class="small muted">${zoneText}</span></div>
<ol class="panel-body steps">
${first}${teamRow}${beforeRow}<li><time data-time="start">${start}</time><span>${startText} ${words.claimed} <span data-told="start">${told.start}</span></span></li>
<li><time data-time="end">${end}</time><span>${endText} ${release} <span data-told="end">${told.end}</span></span></li>
</ol></section>`;
}
