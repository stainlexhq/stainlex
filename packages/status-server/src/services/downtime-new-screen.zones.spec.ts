import { createStatusModule } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemoryPublishTarget } from '../../../status/src/test-support/in-memory-publish-target.spec-support.js';
import {
  newDowntimeMarker,
  readDowntimeAt,
  sendDowntime,
} from '../test-support/downtime-screens.spec-support.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** @returns the words of the public front page as it is now. */
async function publish(): Promise<string> {
  const { server, parts } = screens.access;
  const target = new InMemoryPublishTarget();
  await createStatusModule(parts)
    .createPublishPass({
      ...{ store: server.store, target, isEmergencyFile: null },
      settings: { pageId: 'page', publicUrl: 'https://status.example.com/', generator: 'test' },
    })
    .publish();
  return readWords((await target.read('index.html'))?.text ?? '');
}

describe('new downtime across a clock change, typed in another zone than that of the page (F50, task 1814)', () => {
  it.each([
    {
      change: 'where the person is',
      zone: 'America/New_York',
      typed: { startDate: '14 Mar 2027', startTime: '01:30', length: '2 hours' },
      moments: ['2027-03-14T06:30:00.000Z', '2027-03-14T08:30:00.000Z'],
      shownToPerson: 'Sun 14 Mar, 01:30 to 04:30',
      shownToReaders: 'Sunday 14 March, 06:30 to 08:30',
    },
    {
      change: 'where the page is',
      zone: 'Asia/Calcutta',
      typed: { startDate: '28 Mar 2027', startTime: '06:00', length: '2 hours' },
      moments: ['2027-03-28T00:30:00.000Z', '2027-03-28T02:30:00.000Z'],
      shownToPerson: 'Sun 28 Mar, 06:00 to 08:00',
      shownToReaders: 'Sunday 28 March, 00:30 to 03:30',
    },
  ])(
    'has the right start and end for both when the clocks change $change',
    async ({ moments, shownToPerson, shownToReaders, typed, zone }) => {
      screens.zoneCookie = zone;
      const asked = await sendDowntime(screens, typed);
      const saved = await screens.submit(await asked.text(), newDowntimeMarker, {});

      expect(saved.status).toBe(303);
      const downtime = await readDowntimeAt(screens, saved.headers.get('Location') ?? '');
      expect(
        [downtime.scheduledFor, downtime.scheduledUntil].map((ms) => new Date(ms).toJSON()),
      ).toEqual(moments);
      expect(readWords(await screens.follow(saved))).toContain(shownToPerson);
      expect(await publish()).toContain(shownToReaders);
    },
  );
});
