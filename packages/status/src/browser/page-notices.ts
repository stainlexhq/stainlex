import type { PageTrust } from './page-freshness.js';

/** How long after it was emptied the announcement is written: the same words twice are otherwise read once. */
const announceAfter = 100;

/** Formats a moment in the page's language and zone. */
function formatParts(time: number, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormatPart[] {
  const { lang, dataset } = document.documentElement;
  const format = new Intl.DateTimeFormat(lang, { timeZone: dataset.statusZone, ...options });
  return format.formatToParts(time);
}

/** @returns `28 Dec`, the way the page writes a day. */
function formatDay(time: number): string {
  const parts = formatParts(time, { day: 'numeric', month: 'short' });
  return ['day', 'month'].map((type) => parts.find((part) => part.type === type)?.value).join(' ');
}

/** @returns `09:44 EST`, or `28 Dec, 09:44 EST` when that was not today. */
function formatTime(time: number, now: number): string {
  const clock = formatParts(time, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  })
    .map(({ value }) => value)
    .join('');
  return formatDay(time) === formatDay(now) ? clock : `${formatDay(time)}, ${clock}`;
}

/** Takes a headline that nobody knows to be true any more out of the title of the tab, and puts it back. */
function showTitle(isOld: boolean): void {
  const { dataset } = document.querySelector('title') ?? document.documentElement;
  const { statusCurrent, statusOld } = dataset;
  if (isOld && statusOld !== undefined && statusCurrent === undefined) {
    dataset.statusCurrent = document.title;
    document.title = statusOld;
  } else if (!isOld && statusCurrent !== undefined) {
    document.title = statusCurrent;
    delete dataset.statusCurrent;
  }
}

/**
 * Shows the notice that fits, if any, and hides the other. While the page may be out of date it also shows no state of
 * another status page, since nobody knows those any more: what the page has to say instead is in its HTML.
 *
 * @param trust - what the page says about itself.
 * @param time - the time the notice names.
 * @param now - the present, to tell whether that was today.
 */
export function showNotice(trust: PageTrust, time: number, now: number): void {
  for (const notice of document.querySelectorAll<HTMLElement>('[data-status-notice]')) {
    const isWanted = notice.dataset.statusNotice === trust;
    const slot = notice.querySelector('[data-status-time]');
    if (isWanted && slot !== null) {
      const words = formatTime(time, now);
      // Written only when it changed, since a screen reader reads out every change.
      slot.textContent = slot.textContent === words ? slot.textContent : words;
    }
    notice.hidden = !isWanted;
  }
  showTitle(trust === 'old');
  for (const part of document.querySelectorAll<HTMLElement>('[data-status-when]')) {
    part.hidden = (part.dataset.statusWhen === 'old') !== (trust === 'old');
  }
}

/**
 * Marks planned work whose window has begun, until the window ends: whether the work is over, nobody has said.
 *
 * @param now - the server's time, since the device's clock may be wrong.
 */
export function markWindows(now: number): void {
  for (const plan of document.querySelectorAll<HTMLElement>('[data-status-starts]')) {
    const { statusStarts = '', statusEnds = '' } = plan.dataset;
    const isOpen = now >= Date.parse(statusStarts) && now < Date.parse(statusEnds);
    for (const label of plan.querySelectorAll<HTMLElement>('[data-status-window]')) {
      label.hidden = (label.dataset.statusWindow === 'now') !== isOpen;
    }
  }
}

/** Tells a screen reader that the page changed, with its headline, once it has finished what it is reading. */
export function announceChange(): void {
  const announcer = document.querySelector<HTMLElement>('[data-status-announce]');
  if (announcer === null) {
    return;
  }
  announcer.textContent = '';
  setTimeout(() => {
    // What stands hidden in the headline of a hub is not read out.
    const headline = document.querySelector('h1')?.innerText ?? '';
    announcer.textContent = `${announcer.dataset.statusAnnounce ?? ''} ${headline}`;
  }, announceAfter);
}
