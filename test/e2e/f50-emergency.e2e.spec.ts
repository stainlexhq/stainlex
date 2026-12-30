import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EmergencyAction, type ISiteEvent, resolvePublishHeaders } from '@stainlex/status';
import { findPrivateStrings } from '@stainlex/status/test-support/private-strings';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { IStatusChangeJsonReport } from '../../apps/cli/src/interfaces/i-status-change-json-report.js';
import type { TestProcess } from './f50-cli-process.ts';
import { apiKey, plannedDowntimeName, seededPageId } from './f50-page-seed.ts';
import { PublicAddress } from './f50-page-store.ts';
import type { IHeldCall } from './f50-s3-store.ts';
import { expectSuccess, readChange, StatusStage, type StoreKind } from './f50-support.ts';

/**
 * F50, task 1743: a page that is run without its admin, on every pull request (design part 3 §19). The server is killed and not
 * stopped, and every command is a process of its own from the built command line, with the key of the store as its only secret.
 *
 * Which orders of two writers matter is found by the searches over every order in `packages/status-runners`. Here the ones with a
 * name are made with real processes. A test holds back one call of one of them, so no order hangs on a clock.
 */

const testTimeoutMs = 300_000;
const incidentName = 'Card payments are failing';
const openIncident = ['incident', 'open', incidentName, '--component', 'payments=major'];

/** What the database has of an incident or a downtime. */
interface IIncidentRow {
  id: string;
  name: string;
  state: string;
  origin: string;
  updateCount: number;
}

/** A command that waits at a call the test holds back. */
interface IHeldProcess {
  process: TestProcess;
  /** Lets the call go on. */
  release: () => Promise<void>;
}

let address: PublicAddress;
/** A published page of each kind, whose server is dead. The tests work on copies. */
const published = new Map<StoreKind, StatusStage>();
let stage: StatusStage;

/** Opens a page that readers have, and whose server was killed. */
async function openAbandoned(kind: StoreKind): Promise<StatusStage> {
  const source = published.get(kind);
  if (source === undefined) throw new Error(`There is no page in ${kind}.`);
  stage = await StatusStage.copy(source);
  return stage;
}

/** Reads what the database has under a name. */
function readIncidents(name: string): IIncidentRow[] {
  return stage.readRows<IIncidentRow>(
    `SELECT id, name, state, origin, (SELECT count(*) FROM incidentUpdate WHERE incidentId = incident.id) AS updateCount
  FROM incident WHERE name = ?`,
    name,
  );
}

/** Reads what readers see under a name. */
async function readEvents(name: string): Promise<ISiteEvent[]> {
  return (await stage.fetchModel()).events.filter((event) => event.name === name);
}

/** Starts the server again, and checks that each change is once in the database and once on the page, under the address it had. */
async function expectTakenInOnce(changes: readonly IStatusChangeJsonReport[]): Promise<void> {
  await stage.serve();
  await stage.waitForCatchUp(changes.map(({ change }) => change.id));
  for (const { change, event, publicAddress } of changes) {
    const name = event?.name ?? '';
    const [row, ...otherRows] = readIncidents(name);
    const [shown, ...otherShown] = await readEvents(name);
    expect([otherRows, otherShown]).toEqual([[], []]);
    expect([row?.id, shown?.id]).toEqual([change.incidentId, change.incidentId]);
    expect(shown?.updates).toHaveLength(row?.updateCount ?? 0);
    expect(await stage.fetchText(publicAddress.slice(address.url.length + 1))).toContain(name);
    expect(await stage.fetchText('index.html')).toContain(name);
  }
  await stage.expectWholePage();
}

/** Opens an incident through the API of the admin, with private data of the team's own. */
async function openThroughAdmin(admin: string, name: string): Promise<void> {
  const answer = await fetch(`${admin}/v1/pages/${seededPageId}/incidents`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'MarkedPrivateIdempotencyKey',
    },
    body: JSON.stringify({
      incident: {
        ...{ name, status: 'investigating', body: 'We look into it.' },
        metadata: { note: { text: 'MarkedPrivateMetadata' } },
      },
    }),
  });
  expect(answer.status).toBe(201);
}

/** Holds back a call of a laptop from now on, and starts a change on it. */
async function startHeld(call: IHeldCall, ...args: readonly string[]): Promise<IHeldProcess> {
  const hold = stage.s3.hold(call);
  const process = stage.startChange(call.owner, ...args);
  await process.reach(hold);
  return { process, release: () => hold.release() };
}

beforeAll(async () => {
  address = await PublicAddress.open();
  for (const kind of ['a folder', 'an S3 store'] as const) {
    const source = await StatusStage.open(kind, address);
    published.set(kind, source);
    await source.serve();
    await source.waitForCatchUp();
    await source.killServer();
  }
}, testTimeoutMs);

afterEach(async () => {
  await stage.expectNothingPrivate();
  await stage.close();
});

afterAll(async () => {
  for (const source of published.values()) await source.close();
  await address.close();
});

describe.each(['a folder', 'an S3 store'] as const)(
  'a page in %s without its admin (F50, task 1743)',
  { timeout: testTimeoutMs },
  (kind) => {
    it('puts an incident on the page while the server is dead and once in the database after', async () => {
      await openAbandoned(kind);
      const opened = await stage.change(...openIncident);
      expect(opened.publicAddress).toBe(`${address.url}/incidents/${opened.event?.id ?? ''}`);
      expect(await stage.fetchText('index.html')).toContain(incidentName);
      await stage.change('incident', 'update', '--state', 'identified', '--message', 'Our bank.');
      await stage.expectWholePage();
      expect(readIncidents(incidentName)).toEqual([]);

      await expectTakenInOnce([opened]);
      expect(readIncidents(incidentName)).toMatchObject([
        { state: 'identified', origin: 'emergency', updateCount: 2 },
      ]);
      expect(await stage.listEmergencyIds()).toEqual([]);

      // Another start finds nothing left to take in, and the next change goes the usual way.
      await stage.killServer();
      await expectTakenInOnce([opened]);
      expect(readIncidents(incidentName)).toMatchObject([{ updateCount: 2 }]);
    });

    it('serves every file from the store with nothing else running', async () => {
      await openAbandoned(kind);
      await stage.change(...openIncident);

      const seen = new Set<string>();
      const waiting = ['/'];
      for (let path = waiting.pop(); path !== undefined; path = waiting.pop()) {
        if (seen.has(path)) continue;
        seen.add(path);
        const response = await fetch(`${address.url}${path}`);
        const { contentType } = resolvePublishHeaders(path === '/' ? 'index.html' : path.slice(1));
        expect([path, response.status, response.headers.get('Content-Type')]).toEqual([
          ...[path, 200, contentType],
        ]);
        const text = await response.text();
        if (!contentType.startsWith('text/html')) continue;
        const links = [...text.matchAll(/\s(?:href|src)="([^"]+)"/gu)].map(([, link = '']) => link);
        waiting.push(
          ...links
            .map((link) => new URL(link.replaceAll('&amp;', '&'), `${address.url}${path}`))
            .filter(({ origin }) => origin === address.url)
            .map(({ pathname }) => pathname),
        );
      }
      // The front page, the history, the incident, the downtime, the style and the script at the least.
      expect(seen.size).toBeGreaterThan(8);
      await stage.expectWholePage();
    });

    it('cancels a planned downtime for good, also when its time has come before the admin is back', async () => {
      await openAbandoned(kind);
      const cancelled = await stage.change('downtime', 'cancel');
      expect(cancelled.event).toMatchObject({ name: plannedDowntimeName, state: 'cancelled' });
      // The planned start passes while nobody is there.
      stage.writeRows(
        'UPDATE incident SET scheduledFor = ?, scheduledUntil = ? WHERE name = ?',
        ...[Date.now() - 60_000, Date.now() + 3_600_000, plannedDowntimeName],
      );
      await stage.serve();
      await stage.waitForCatchUp([cancelled.change.id]);
      expect(readIncidents(plannedDowntimeName)).toMatchObject([{ state: 'cancelled' }]);
      expect(await readEvents(plannedDowntimeName)).toMatchObject([{ state: 'cancelled' }]);
    });

    it('holds no private text in any file, emergency/, drill.json and publish.json included', async () => {
      stage = await StatusStage.open(kind, address);
      const admin = await stage.serve();
      await openThroughAdmin(admin, 'Exports are late');
      await stage.waitForCatchUp();
      await stage.killServer();
      const opened = await stage.change(...openIncident);
      const drill = ['incident', 'open', 'Drill', '--drill', '--without-admin'];
      await expectSuccess(stage.startOnLaptop([...drill, '--store', stage.store.address]));

      const paths = await stage.expectNothingPrivate();
      expect(paths).toEqual(
        expect.arrayContaining([
          ...[`emergency/${opened.change.id}.json`, 'drill.json', 'publish.json', 'live.json'],
        ]),
      );
      expect(await stage.fetchText('index.html')).toContain('Exports are late');
      // The scan is worth something: what it looks for is in the database, and it is told apart.
      const kept = stage
        .readRows<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .map(({ name }) => JSON.stringify(stage.readRows(`SELECT * FROM "${name}"`)));
      const marks = findPrivateStrings(kept.join('\n')).join(' ');
      for (const mark of ['xmemberxname', 'xmemberxemail', 'xsessionxtokenHash', 'xfeedSource']) {
        expect(marks).toContain(mark);
      }
      for (const mark of ['Note', 'DraftName', 'DraftText', 'Metadata', 'KeyName', 'Check']) {
        expect(marks).toContain(`MarkedPrivate${mark}`);
      }
      expect(marks).toContain('MarkedPrivateIdempotencyKey');

      await expectTakenInOnce([opened]);
    });
  },
);

describe('a page in a folder and two laptops (F50, task 1743)', { timeout: testTimeoutMs }, () => {
  it('does the same with two CLIs in every order: the first has only put its change on record', async () => {
    await openAbandoned('a folder');
    const repair = await stage.store.breakPasses();
    const first = await stage.startChange('one', ...openIncident).ended;
    expect(first.exitCode).toBe(1);
    const recorded = JSON.parse(first.stdout) as IStatusChangeJsonReport;
    expect(recorded).toMatchObject({ isRecorded: true, isPublished: false });
    expect(await readEvents(incidentName)).toEqual([]);
    await repair();

    const second = await stage.change('incident', 'open', 'Webhooks are late');
    expect(await readEvents(incidentName)).toHaveLength(1);
    const [event = null] = await readEvents(incidentName);
    await expectTakenInOnce([{ ...recorded, event }, second]);
  });
});

describe(
  'a page in an S3 store and two laptops (F50, task 1743)',
  { timeout: testTimeoutMs },
  () => {
    const otherName = 'Webhooks are late';
    const openOther = ['incident', 'open', otherName, '--component', 'webhooks=partial'];
    const readsManifest = { method: 'GET', target: /^publish\.json$/u } as const;
    const listsChanges = { method: 'GET', target: /^list:emergency\/$/u } as const;
    const readsModel = { method: 'GET', target: /^site\//u } as const;

    /** Holds a laptop back at its last look at the page before it puts its change on record. */
    async function startBeforeRecording(
      owner: string,
      ...args: readonly string[]
    ): Promise<IHeldProcess> {
      // The first read is for what was typed, the second one for the change itself.
      const held = await startHeld({ owner, ...readsModel }, ...args);
      const lastLook = stage.s3.hold({ owner, ...readsModel });
      await held.release();
      await held.process.reach(lastLook);
      return { process: held.process, release: () => lastLook.release() };
    }

    /** Holds a laptop back just before it writes the page: it has read that nobody published, and has its number. */
    async function startBeforeWriting(
      owner: string,
      ...args: readonly string[]
    ): Promise<IHeldProcess> {
      const held = await startHeld({ owner, ...listsChanges }, ...args);
      const hold = stage.s3.hold({ owner, ...readsManifest });
      const numbered = stage.s3.hold({ owner, ...readsManifest });
      await held.release();
      // The first read begins the round, the second one follows the number.
      await held.process.reach(hold);
      await hold.release();
      await held.process.reach(numbered);
      return { process: held.process, release: () => numbered.release() };
    }

    it('does the same with two CLIs in every order: the second publishes between the first one’s last look and its pages', async () => {
      await openAbandoned('an S3 store');
      const first = await startBeforeWriting('one', ...openIncident);
      const second = await readChange(stage.startChange('two', ...openOther));
      await first.release();
      await expectTakenInOnce([await readChange(first.process), second]);
    });

    it('does the same with two CLIs in every order: the second records its change while the first publishes', async () => {
      await openAbandoned('an S3 store');
      const first = await startBeforeWriting('one', ...openIncident);
      const second = await startHeld({ owner: 'two', ...listsChanges }, ...openOther);
      await first.release();
      const opened = await readChange(first.process);
      // The first one looked again after it had published, so the page has the change of the second one already.
      expect(await readEvents(otherName)).toHaveLength(1);
      await second.release();
      await expectTakenInOnce([opened, await readChange(second.process)]);
    });

    it('does the same with two CLIs in every order: the second records its change after the first has looked for the last time', async () => {
      await openAbandoned('an S3 store');
      const first = await startBeforeWriting('one', ...openIncident);
      const lastLook = stage.s3.hold({ owner: 'one', ...listsChanges });
      await first.release();
      await first.process.reach(lastLook);
      const second = await readChange(stage.startChange('two', ...openOther));
      await lastLook.release();
      await expectTakenInOnce([await readChange(first.process), second]);
    });

    it('does the same with two CLIs in every order: the first dies with its change on record', async () => {
      await openAbandoned('an S3 store');
      const first = await startHeld({ owner: 'one', ...listsChanges }, ...openIncident);
      await first.process.kill();
      expect(await readEvents(incidentName)).toEqual([]);
      const second = await readChange(stage.startChange('two', ...openOther));
      const [event = null] = await readEvents(incidentName);
      expect(event).not.toBeNull();
      const [id = ''] = (await stage.listEmergencyIds()).filter((one) => one !== second.change.id);
      const recorded = {
        ...second,
        ...{ event, publicAddress: `${address.url}/incidents/${event?.id ?? ''}` },
        change: { ...second.change, id, incidentId: event?.id ?? '' },
      } as IStatusChangeJsonReport;
      await expectTakenInOnce([recorded, second]);
    });

    it('does the same with two CLIs in every order: the first dies among the pages, and its last write lands late', async () => {
      await openAbandoned('an S3 store');
      const first = await startHeld(
        { owner: 'one', method: 'PUT', target: /^index\.html$/u },
        ...openIncident,
      );
      await first.process.kill();
      const second = await readChange(stage.startChange('two', ...openOther));
      expect(await stage.fetchText('index.html')).toContain(otherName);
      await first.release();
      // Readers have the front page of an edition that never was. For a minute it could be a command that is still at work;
      // after that whoever publishes next puts it right.
      expect(await stage.fetchText('index.html')).not.toContain(otherName);
      stage.s3.agePasses('acme-status');
      await expectSuccess(
        stage.startOnLaptop(['publish', '--without-admin', '--store', stage.store.address]),
      );
      expect(await stage.fetchText('index.html')).toContain(otherName);
      expect(await readEvents(incidentName)).toHaveLength(1);
      await expectTakenInOnce([second]);
      expect(readIncidents(incidentName)).toHaveLength(1);
    });

    it.each([
      {
        first: 'cancel',
        second: 'start',
        state: 'cancelled',
        waiting: [EmergencyAction.startDowntime],
      },
      { first: 'start', second: 'cancel', state: 'cancelled', waiting: [] },
    ] as const)(
      'does the same with two CLIs in every order: one planned downtime, $first before $second',
      async ({ first, second, state, waiting }) => {
        await openAbandoned('an S3 store');
        // Both have read the page before either writes.
        const one = await startBeforeRecording('one', 'downtime', first);
        const two = await startBeforeRecording('two', 'downtime', second);
        await one.release();
        const made = await readChange(one.process);
        await two.release();
        const { stdout } = await two.process.ended;
        const other = JSON.parse(stdout) as IStatusChangeJsonReport;
        expect(other.isRecorded).toBe(true);
        expect(await readEvents(plannedDowntimeName)).toMatchObject([{ state }]);

        await stage.serve();
        await stage.waitForCatchUp([made.change.id, other.change.id]);
        expect(await readEvents(plannedDowntimeName)).toMatchObject([{ state }]);
        expect(readIncidents(plannedDowntimeName)).toMatchObject([{ state }]);
        // What did not fit is not lost: it waits for a person.
        const conflicts = stage.readRows<{ documentJson: string }>(
          "SELECT documentJson FROM emergencyEntry WHERE state = 'conflict'",
        );
        const actions = conflicts.map(({ documentJson }) => /"action":"(\w+)"/u.exec(documentJson));
        expect(actions.map((action) => action?.[1])).toEqual(waiting);
        await stage.expectWholePage();
      },
    );

    it('does the same with a laptop and the server that is back, whoever is first', async () => {
      await openAbandoned('an S3 store');
      const laptop = await startBeforeWriting('one', ...openIncident);
      const recordedIds = await stage.listEmergencyIds();
      await stage.serve();
      await stage.waitForCatchUp(recordedIds);
      await laptop.release();
      const opened = await readChange(laptop.process);

      await stage.killServer();
      const second = await stage.change(...openOther);
      const hold = stage.s3.hold({ owner: 'server', ...readsManifest });
      await stage.serve();
      await stage.serverProcess.reach(hold);
      const third = await readChange(stage.startChange('two', 'incident', 'open', 'Exports fail'));
      await hold.release();
      await stage.waitForCatchUp([second.change.id, third.change.id]);
      await stage.killServer();
      await expectTakenInOnce([opened, second, third]);
    });

    it('loses nothing when the server is killed in the middle of publishing', async () => {
      await openAbandoned('an S3 store');
      const admin = await stage.serve();
      await stage.waitForCatchUp();
      const hold = stage.s3.hold({ owner: 'server', method: 'PUT', target: /^index\.html$/u });
      await openThroughAdmin(admin, 'Exports are late');
      await stage.serverProcess.reach(hold);
      await stage.killServer();

      const opened = await stage.change(...openIncident);
      expect(await stage.fetchText('index.html')).toContain(incidentName);
      // The write that was on its way lands now, on top of the page of the laptop.
      await hold.release();
      expect(await stage.fetchText('index.html')).not.toContain(incidentName);
      await expectTakenInOnce([opened]);
      expect(await readEvents('Exports are late')).toHaveLength(1);
    });

    it('refuses a store that ignores the conditions of a write', async () => {
      await openAbandoned('an S3 store');
      stage.s3.carelessBuckets.add('acme-careless');
      await writeFile(
        join(stage.laptopFolder, 'status.yml'),
        `publicUrl: ${address.url}
`,
      );
      const move = ['publish', '--without-admin', '--to', 's3://acme-careless'];
      const { exitCode, stderr } = await stage.startOnLaptop(move).ended;
      expect(exitCode).toBe(1);
      expect(stderr).toContain('s3://acme-careless');
    });
  },
);
