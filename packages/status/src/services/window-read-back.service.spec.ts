import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import { YearlessDay } from '../enums/yearless-day.enum.js';
import type { ITypedWindow } from '../interfaces/i-typed-window.js';
import { LocalTimeService } from './local-time.service.js';
import { TypedWindowService } from './typed-window.service.js';
import { WindowReadBackService } from './window-read-back.service.js';

const clock: IClock = { now: () => new Date('2024-12-29T14:16:00.000Z') };
const windows = new TypedWindowService(clock, new LocalTimeService(clock));
const readBacks = new WindowReadBackService();
const pageZoneId = 'America/New_York';

/** Reads what was typed and writes it back, as the form does. */
function readBack(
  [dateText, timeText, lengthText]: readonly [string, string, string],
  zoneId = 'Europe/London',
  pageZone = pageZoneId,
  language = 'en',
): string {
  const typed: ITypedWindow = {
    start: { dateText, timeText, isSecond: false },
    end: { lengthText },
    zoneId,
    language,
  };
  const reading = windows.read(typed);
  if (reading.outcome !== TypedWindowOutcome.window) throw new Error(JSON.stringify(reading));
  return readBacks.buildReadBack(reading, pageZone, language);
}

describe('WindowReadBackService', () => {
  it('says what was understood, in UTC and in the zone of the page', () => {
    expect(readBack(['10 Jan 2027', '22:00', '1 hour'])).toBe(
      "Sunday 10 January 2027, 22:00 to 23:00. 22:00 UTC. 17:00 in New York, the page's time.",
    );
  });

  it('leaves out the zone of the page when it is the zone of the reader', () => {
    expect(readBack(['10 Jan 2025', '22:00', '1 hour'], pageZoneId)).toBe(
      'Friday 10 January 2025, 22:00 to 23:00. 03:00 UTC on Saturday.',
    );
    expect(readBack(['10 Jan 2025', '22:00', '1 hour'], 'Asia/Calcutta', 'Asia/Kolkata')).toBe(
      'Friday 10 January 2025, 22:00 to 23:00. 16:30 UTC.',
    );
  });

  it('says UTC once when that is the zone of the page', () => {
    expect(readBack(['10 Jan 2025', '22:00', '1 hour'], 'Europe/Berlin', 'UTC')).toBe(
      "Friday 10 January 2025, 22:00 to 23:00. 21:00 UTC, the page's time.",
    );
  });

  it('names the other day where the day differs', () => {
    expect(readBack(['10 Jan 2025', '2:00', '1 hour'], 'Asia/Kolkata')).toBe(
      "Friday 10 January 2025, 02:00 to 03:00. 20:30 UTC on Thursday. 15:30 on Thursday in New York, the page's time.",
    );
    expect(readBack(['10 Jan 2025', '22:00', '3 hours'])).toBe(
      "Friday 10 January 2025, 22:00 to 01:00 on Saturday 11 January. 22:00 UTC. 17:00 in New York, the page's time.",
    );
  });

  it('names the day of an end that is a week later, and its year when that differs', () => {
    expect(readBack(['10 Jan 2025', '22:00', '7 days'])).toContain(
      '22:00 to 22:00 on Friday 17 January.',
    );
    expect(readBack(['31 Dec 2024', '23:00', '2 hours'])).toContain(
      'Tuesday 31 December 2024, 23:00 to 01:00 on Wednesday 1 January 2025.',
    );
  });

  it('shows both offsets when the clocks change inside the window', () => {
    // London 2025-10-26: 02:00 goes back to 01:00. Lord Howe 2025-10-05: 02:00 jumps to 02:30.
    expect(readBack(['26 Oct 2025', '1:30', '1 hour'])).toBe(
      "Sunday 26 October 2025, 01:30 (UTC+1) to 01:30 (UTC+0). 00:30 UTC. 20:30 on Saturday in New York, the page's time.",
    );
    expect(readBack(['5 Oct 2025', '1:30', '1 hour'], 'Australia/Lord_Howe')).toContain(
      '01:30 (UTC+10:30) to 03:00 (UTC+11).',
    );
    expect(readBack(['2 Nov 2025', '0:30', '3 hours'], pageZoneId)).toContain(
      '00:30 (UTC-4) to 02:30 (UTC-5).',
    );
  });

  it('shows both offsets when the start was moved forward', () => {
    expect(readBack(['30 Mar 2025', '1:30', '1 hour'])).toBe(
      "Sunday 30 March 2025, 02:30 (UTC+1) to 03:30 (UTC+1). 01:30 UTC. 21:30 on Saturday in New York, the page's time.",
    );
  });

  it('writes one language, English, until the words exist in the language of the admin', () => {
    expect(
      readBack(['10. Januar 2025', '22:00', '1 Stunde'], 'Europe/London', pageZoneId, 'de'),
    ).toBe(
      "Friday 10 January 2025, 22:00 to 23:00. 22:00 UTC. 17:00 in New York, the page's time.",
    );
  });

  it('says one moment, in UTC and in the zone of the page', () => {
    const typed = { dateText: '28 Dec', timeText: '14:12', isSecond: false };
    const context = { zoneId: 'Europe/London', language: 'en', yearlessDay: YearlessDay.latest };
    const reading = windows.readMoment(typed, context);
    if (reading.outcome !== TypedWindowOutcome.moment) throw new Error(JSON.stringify(reading));

    expect(readBacks.buildMomentReadBack(reading, 'Europe/London', 'en')).toBe(
      'Saturday 28 December 2024, 14:12. 14:12 UTC.',
    );
    expect(readBacks.buildMomentReadBack(reading, pageZoneId, 'en')).toBe(
      "Saturday 28 December 2024, 14:12. 14:12 UTC. 09:12 in New York, the page's time.",
    );
  });
});
