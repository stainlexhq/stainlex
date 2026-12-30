import { mailWords } from '../constants/mail-words.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { MailKind } from '../enums/mail-kind.enum.js';
import type { IMailFact } from '../interfaces/i-mail-fact.js';
import type { IMailUpdate } from '../interfaces/i-mail-update.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import type { PageTimeService } from './page-time.service.js';

/** The longest preheader, in characters: what a list of mail shows before it cuts. */
const preheaderLength = 110;

/** Characters of Markdown that mean nothing in a line of a list. */
const markdownMarks = /[*_`#>~|[\]]/g;

/**
 * Writes the facts under the title of a mail about an event (F50, task 1792), each with a day and a year: a mail is read later
 * than a page is.
 *
 * @param event - the event.
 * @param kind - which mail it is.
 * @param timeZone - the page's.
 * @param times - writes days and times as the page does.
 * @returns the facts.
 */
export function toEventFacts(
  event: ISiteEvent,
  kind: MailKind,
  timeZone: string,
  times: PageTimeService,
): IMailFact[] {
  const { facts } = mailWords;
  const isOver = kind === MailKind.resolved;
  const components: IMailFact = {
    label: facts.components,
    values: event.components.map(({ name, status }) =>
      event.kind === EventKind.incident && !isOver
        ? facts.component(name, pageWords.statuses[status].inSentence)
        : name,
    ),
  };
  const timed: IMailFact[] =
    event.kind === EventKind.maintenance
      ? [{ label: facts.window, values: [toWindowText(event, timeZone, times)] }]
      : [
          { label: facts.started, values: [times.formatFullMoment(event.startedAtMs, timeZone)] },
          ...(isOver && event.resolvedAtMs !== null
            ? [
                {
                  label: facts.ended,
                  values: [times.formatFullMoment(event.resolvedAtMs, timeZone)],
                },
              ]
            : []),
        ];
  return components.values.length === 0 ? timed : [...timed, components];
}

/** @returns a planned window with its weekday, its year and its zone, such as `Sunday 10 January 2027, 22:00 to 23:00 GMT`. */
function toWindowText(event: ISiteEvent, timeZone: string, times: PageTimeService): string {
  const start = event.scheduledForMs ?? event.startedAtMs;
  const toDay = (moment: number): string => {
    const day = times.toDay(moment, timeZone);
    return `${times.formatWeekday(day)} ${day.slice(0, 4)}, ${times.formatClock(moment, timeZone)}`;
  };
  const end = event.scheduledUntilMs;
  const window =
    end === null
      ? toDay(start)
      : times.toDay(start, timeZone) === times.toDay(end, timeZone)
        ? pageWords.events.window(toDay(start), times.formatClock(end, timeZone))
        : pageWords.events.window(toDay(start), toDay(end));
  return `${window} ${times.formatZone(end ?? start, timeZone)}`;
}

/** @returns what stands over the update the mail is about: its time, and "edited" if it was corrected. */
export function toNewestHeading(
  update: ISiteEventUpdate,
  timeZone: string,
  times: PageTimeService,
): string {
  const time = times.formatFullMoment(update.displayAtMs, timeZone);
  return update.editedAtMs === null ? time : `${time}, ${mailWords.updates.edited}`;
}

/** @returns an earlier update as the mail shows it: its state and time, beside the update the mail is about. */
export function toEarlierUpdate(
  update: ISiteEventUpdate,
  newest: ISiteEventUpdate,
  timeZone: string,
  times: PageTimeService,
): IMailUpdate {
  const time = times.formatClockBeside(update.displayAtMs, newest.displayAtMs, timeZone);
  const heading = mailWords.updates.heading(pageWords.eventStates[update.state], time);
  return {
    heading: update.editedAtMs === null ? heading : `${heading}, ${mailWords.updates.edited}`,
    text: update.text,
  };
}

/** @returns the first words of a text, without its Markdown, on one line. */
export function toPreheader(text: string): string {
  const line = text.replaceAll(markdownMarks, '').replaceAll(/\s+/g, ' ').trim();
  return Array.from(line).slice(0, preheaderLength).join('');
}
