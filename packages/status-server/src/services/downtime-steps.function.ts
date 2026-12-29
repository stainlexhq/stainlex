import { downtimeWords } from '../constants/downtime-words.constant.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { steps: words } = downtimeWords;

/** When the steps are, in the person's time; empty while the window cannot be read. */
interface IStepTimes {
  start: string;
  end: string;
}

/** @returns what a person does at the end of a downtime. Both texts are there, for the script to swap them. */
function renderEndText(isReleasing: boolean): SafeHtml {
  return safeHtml`<span data-releasing="yes"${isReleasing ? '' : ' hidden'}>${words.released}</span><span data-releasing="no"${isReleasing ? ' hidden' : ''}>${words.kept}</span>`;
}

/**
 * Draws what happens next, and when (F50, look guide §6, `.steps`). A person starts and finishes downtime.
 *
 * @param times - when it starts and ends.
 * @param isReleasing - whether its components go back to working at the end.
 * @param zoneText - whose time it is, such as `London time`.
 * @param isNew - whether it is not on the page yet.
 * @returns the panel.
 */
export function renderSteps(
  { start, end }: IStepTimes,
  isReleasing: boolean,
  zoneText: string,
  isNew: boolean,
): SafeHtml {
  const first = isNew
    ? safeHtml`<li><time>${words.now}</time><span>${words.nowText}</span></li>
`
    : '';
  return safeHtml`<section class="panel" data-steps${start === '' ? ' hidden' : ''}><div class="panel-header"><h2 class="panel-title">${words.title}</h2><span class="small muted">${zoneText}</span></div>
<ol class="panel-body steps">
${first}<li><time data-time="start">${start}</time><span>${words.start}</span></li>
<li><time data-time="end">${end}</time>${renderEndText(isReleasing)}</li>
</ol></section>`;
}
