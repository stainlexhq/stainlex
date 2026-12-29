import type { IDateTimeWords } from '../interfaces/i-date-time-words.js';

/** Puts what was typed in front of the words, unless nothing was typed. */
const quote = (text: string, problem: string, example: string): string =>
  text.trim() === '' ? example : `"${text.trim()}" ${problem} ${example}`;

/** The weekday behind a time in UTC, when it is another day. */
const onWeekday = (weekday: string | null): string => (weekday === null ? '' : ` on ${weekday}`);

/** The words in English, as the look guide §8.1 has them. */
export const englishDateTimeWords: IDateTimeWords = {
  language: 'en-GB',
  day: ({ dayOfMonth, month, year }) => `${dayOfMonth} ${month} ${year}`,
  weekdayAndDay: ({ weekday, dayOfMonth, month, year }) =>
    `${weekday} ${dayOfMonth} ${month} ${year}`,
  weekdayAndDayOfSameYear: ({ weekday, dayOfMonth, month }) => `${weekday} ${dayOfMonth} ${month}`,
  dayOfSameYear: ({ dayOfMonth, month }) => `${dayOfMonth} ${month}`,
  timeWithOffset: (time, offset) => `${time} (${offset})`,
  timeOnDay: (time, day) => `${time} on ${day}`,
  moment: (day, time) => `${day}, ${time}.`,
  window: (day, start, end) => `${day}, ${start} to ${end}.`,
  startInUtc: (time, weekday) => `${time} UTC${onWeekday(weekday)}.`,
  startInUtcOfPage: (time, weekday) => `${time} UTC${onWeekday(weekday)}, the page's time.`,
  startInPageZone: (time, city) => `${time} in ${city}, the page's time.`,
  unreadableDate: (text) => quote(text, 'is not a date we can read.', 'Write it like 10 Jan 2027.'),
  unreadableTime: (text) => quote(text, 'is not a time we can read.', 'Write it like 22:00.'),
  unreadableLength: (text) => quote(text, 'is not a length we can read.', 'Write it like 1 hour.'),
  whichDay: (text) => `Which day is ${text.trim()}?`,
  twoReadings: 'This date can be read in two ways.',
  skippedTime: (time, day) => `${time} does not exist on ${day}.`,
  movedStart: (from, to, start) =>
    `The clocks go from ${from} to ${to} that night, so the start moved to ${start}.`,
  repeatedTime: (time, day) => `${time} happens twice on ${day}. Which one?`,
  firstOfTwo: (time) => `The first ${time}, before the clocks go back`,
  secondOfTwo: (time, minutesLater) =>
    `The second ${time}, ${minutesLater === 60 ? 'an hour' : `${minutesLater} minutes`} later`,
  endNotAfterStart: 'The end is not after the start.',
  unknownZone: (zoneId) => `"${zoneId}" is not a time zone we know.`,
};

/** The words by primary language subtag. A language without words here is answered in English. */
export const dateTimeWordsByLanguage: ReadonlyMap<string, IDateTimeWords> = new Map([
  ['en', englishDateTimeWords],
]);
