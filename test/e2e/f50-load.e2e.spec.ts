import { setTimeout as pause } from 'node:timers/promises';

import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';

import { describeDurations, LoadStage } from '../benchmark/status-page-load.ts';
import { fullLoad } from '../benchmark/status-page-seed.ts';
import { environment } from './docs-site-e2e-support.ts';

/**
 * F50, task 1810: the numbers of design part 3 §18, with a page at full load, the real command, and the memory settings of the image.
 *
 * A pull request posts ten updates one right after the other, which is harder for the server than ten in an hour, and does not wait
 * for the emails. `pnpm benchmark:status` posts one each minute, sends more than twice as fast as the design says, and waits until the
 * last of 25,000 people has the newest one.
 *
 * That 256 MB are enough is a promise of the image, so only a server in a container of the image is held to it. CI builds the image
 * and gives the container 256 MB. The command line on this machine is another program: `pnpm build` leaves thousands of files that Node.js
 * loads one by one, where the image has a bundle, and it runs on the Node.js of this machine.
 */

const isLong = environment.F50_PACE === 'long';
const updateCount = 10;
const updateEveryMs = isLong ? 60_000 : 10_000;
const perSecond = isLong ? 25 : 10;
const testTimeoutMs = isLong ? 2_400_000 : 600_000;
const kilobyte = 1_000;
const megabyte = 1_000_000;

const {
  F50_STATUS_CPUS: cpus = '1',
  F50_STATUS_IMAGE: image = '',
  F50_STATUS_MEMORY: memory = '1g',
} = environment;

/** With `F50_STATUS_IMAGE` the server runs in a container of that image, as large as the smallest machine that we recommend. */
const container = image === '' ? undefined : { image, size: { cpus, memory } };

/** What `HEALTHCHECK` of the image allows for an answer. */
const healthLimitMs = 5_000;

/** Of the 268 MB of the container, 179 were held at most here and some 198 on GitHub, so 27 are to spare, and 43 stay for files. */
const heldLimit = 225 * megabyte;

/** Part 3 §18 has 60 to 70 seconds from the click to the reader, of which the CDN and the browser take 60. */
const publishLimitMs = 10_000;

/** Makes what notes a figure at its test, for the proof page. */
function createReport(
  annotate: TestContext['annotate'],
): (what: string, figure: unknown) => Promise<unknown> {
  return (what, figure) => annotate(`${what}: ${JSON.stringify(figure)}`);
}

describe('a page at full load (F50, task 1810)', () => {
  let stage: LoadStage;

  beforeAll(async () => {
    stage = await LoadStage.open(fullLoad, { container, perSecond });
  }, 900_000);

  afterAll(async () => {
    await stage.close();
  });

  it(
    'writes nothing but live.json in a quiet minute',
    async ({ annotate }) => {
      const reportFigure = createReport(annotate);
      await reportFigure('First publishing, ms', Math.round(stage.firstPublishMs));
      await reportFigure('The server after it', await stage.readFigures());
      const minutes = 3;
      const { calls } = stage.s3;
      // What the first pass left to do is done in the minute after it.
      await pause(70_000);
      const from = calls.length;
      const readFrom = stage.listedRequestCount;
      await pause(minutes * 60_000);
      const quiet = calls.slice(from);
      await reportFigure('Calls of the store in three quiet minutes', quiet);
      const writes = quiet.filter((call) => !call.includes(' GET '));
      expect(new Set(writes)).toEqual(new Set(['server PUT live.json']));
      expect(writes.length).toBeLessThanOrEqual(minutes + 1);
      // The other pages were read all the while.
      expect(stage.listedRequestCount - readFrom).toBeGreaterThanOrEqual(
        (minutes - 1) * fullLoad.linkedPages,
      );
    },
    testTimeoutMs,
  );

  it(
    'publishes ten updates in an hour while mail is going out',
    async ({ annotate }) => {
      const reportFigure = createReport(annotate);
      await stage.startWatching();
      const probing = new AbortController();
      const probes = [
        stage.probe('/healthz', 250, probing.signal),
        ...['/', '/subscribers', '/incidents'].map((path) =>
          stage.probe(path, 1_000, probing.signal),
        ),
      ];
      const id = await stage.mail.write({
        ...{ name: 'Everything is slow', status: 'investigating', body: 'We look into it.' },
        components: { part00000001: 'major_outage', part00000002: 'degraded_performance' },
      });
      const firstAt = performance.now();
      const updates: Array<{ callMs: number; publicMs: number }> = [];
      for (let number = 1; number <= updateCount; number += 1) {
        const startedAt = performance.now();
        updates.push(await stage.publishUpdate(id, `This is update ${String(number)}.`));
        await pause(Math.max(startedAt + updateEveryMs - performance.now(), 0));
      }
      const { provider } = stage.mail;
      await reportFigure('Emails that went out meanwhile', provider.takenCount);
      expect(provider.takenCount).toBeGreaterThan(0);
      if (isLong) await stage.mail.waitForQueue(testTimeoutMs);
      probing.abort();
      const answers = await Promise.all(probes);
      for (const answer of answers) await reportFigure(`Asked ${answer.path}`, answer);
      const { longestStall } = await stage.readFigures();
      await reportFigure('The longest time without an answer to anybody, ms', longestStall);
      const calls = describeDurations(updates.map(({ callMs }) => callMs));
      const publishing = describeDurations(updates.map(({ publicMs }) => publicMs));
      await reportFigure('The call of an update, ms', calls);
      await reportFigure('From the call to the page, ms', publishing);

      expect(answers.flatMap(({ failures }) => failures)).toEqual([]);
      expect(Math.max(...answers.map(({ longest }) => longest))).toBeLessThan(healthLimitMs);
      expect(longestStall).toBeLessThan(healthLimitMs);
      expect(publishing.longest).toBeLessThan(publishLimitMs);
      if (isLong) {
        const newest = provider.readMails().filter(({ text }) => text.includes('update 10.'));
        await reportFigure('Emails in all', provider.takenCount);
        await reportFigure(
          'Until the last had the newest, ms',
          Math.round(performance.now() - firstAt),
        );
        expect(newest.length).toBeGreaterThanOrEqual(fullLoad.people);
        expect(new Set(newest.map(({ to }) => to)).size).toBe(newest.length);
      }
    },
    testTimeoutMs,
  );

  it(
    'stays under 100 KB compressed and 256 MB with 1,100 components and 25,000 people',
    async ({ annotate }) => {
      const reportFigure = createReport(annotate);
      const files = await stage.measureFiles();
      const total = [...files.values()].reduce((sum, { raw }) => sum + raw, 0);
      await reportFigure('Public files', { count: files.size, bytes: total });
      for (const key of ['index.html', 'publish.json', 'live.json', 'api/v2/summary.json']) {
        await reportFigure(key, files.get(key));
      }
      const largest = [...files].toSorted(([, left], [, right]) => right.raw - left.raw);
      await reportFigure('The largest', largest.slice(0, 12));
      const { peak } = await stage.readFigures();
      await reportFigure('Memory at most', peak);
      const containerMemory = stage.readContainerMemory();
      await reportFigure('The container', containerMemory);

      const front = files.get('index.html');
      expect(front?.compressed).toBeLessThan(100 * kilobyte);
      expect(front?.raw).toBeLessThan(megabyte);
      if (containerMemory !== null) {
        expect(containerMemory.oomKills).toBe(0);
        expect(containerMemory.heldAtMost).toBeGreaterThan(0);
        expect(containerMemory.heldAtMost).toBeLessThan(heldLimit);
      }
      await stage.mail.expectNoAddress();
    },
    testTimeoutMs,
  );
});
