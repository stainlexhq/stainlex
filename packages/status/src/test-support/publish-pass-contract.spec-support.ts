import { afterEach, describe, expect, it } from 'vitest';

import { PublishResult } from '../enums/publish-result.enum.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { resolvePublishHeaders } from '../services/publish-headers.function.js';
import { findPrivateStrings } from './private-strings.spec-support.js';
import { ProcessSwitch } from './process-switch.spec-support.js';
import {
  buildPass,
  changeEverything,
  changePage,
  createRealDocumentSource,
  type IPublishRigSources,
  openPublishRig,
  type OpenRig,
  readFiles,
  readFrontModel,
  readLive,
  readManifest,
  renameIncident,
  serialBefore,
  setLastSerial,
  toBody,
} from './publish-pass-fixture.spec-support.js';
import { defineCleaningTests } from './publish-pass-cleaning.spec-support.js';
import { defineStopTests } from './publish-pass-stops.spec-support.js';

const minuteMs = 60_000;
const jsonHeaders = resolvePublishHeaders('publish.json');

/** @returns a store that refuses the writes of one file and does everything else. */
function refuseWritesOf(refusedKey: string, target: IPublishTarget): IPublishTarget {
  return {
    ...new ProcessSwitch().wrapTarget(target),
    write: (key, body, options) =>
      key === refusedKey
        ? Promise.reject(new Error('Access denied.'))
        : target.write(key, body, options),
  };
}

/** @returns a store in which somebody else replaces `publish.json` right before each commit. */
function overtakeCommits(target: IPublishTarget): IPublishTarget {
  let count = 0;
  return {
    ...new ProcessSwitch().wrapTarget(target),
    write: async (key, body, options): Promise<string | null> => {
      if (key === 'publish.json') {
        count += 1;
        await target.write(key, toBody(`{"other":${String(count)}}`), jsonHeaders);
      }
      return target.write(key, body, options);
    },
  };
}

/** Defines the tests of what a pass writes, and in which order. */
function defineOrderTests(openPublished: OpenRig): void {
  it('writes the front page last and live.json after the commit', async () => {
    const rig = await openPublished();
    await changeEverything(rig);
    const processSwitch = new ProcessSwitch();
    await buildPass(rig, processSwitch).publish();

    expect(processSwitch.writtenKeys).toEqual([
      `passes/${String(serialBefore + 2)}.json`,
      'assets/123456.css',
      'history',
      'history/2026-11',
      `site/${(await readManifest(rig.target)).site}.json`,
      'index.html',
      'api/v2/summary.json',
      'publish.json',
      'live.json',
    ]);
  });
}

/** Defines the tests of what makes a pass write, and what does not. */
function defineChangeTests(openPublished: OpenRig): void {
  it('writes only live.json when nothing changed', async () => {
    const rig = await openPublished();
    const filesBefore = await readFiles(rig.target, (key) => key !== 'live.json');
    rig.clock.nowMs += minuteMs;
    // The first write is the note that `emergency/` was read. A third one of any kind would end this process.
    const processSwitch = new ProcessSwitch({ atWrite: 3, isWritten: false });

    const outcome = await buildPass(rig, processSwitch).publish();

    expect(outcome).toEqual({
      ...{ result: PublishResult.unchanged, serial: serialBefore + 1, diagnostics: [] },
    });
    expect(processSwitch.calls).toEqual([
      ...['read publish.json', 'list ', 'read live.json', 'write live.json'],
    ]);
    expect(await readFiles(rig.target, (key) => key !== 'live.json')).toEqual(filesBefore);
    expect(await readLive(rig.target)).toEqual({
      serial: serialBefore + 1,
      checkedAt: rig.clock.now().toISOString(),
      writer: 'admin',
    });
  });

  it('writes only live.json when what changed is private', async () => {
    const rig = await openPublished();
    rig.clock.nowMs += minuteMs;
    await changePage(rig, 'draft', renameIncident('MarkedPrivateDraftIddraft', 'Another draft'));
    const processSwitch = new ProcessSwitch();
    await buildPass(rig, processSwitch).publish();

    expect(processSwitch.writtenKeys).toEqual(['live.json']);
  });

  it('leaves a past page alone that did not change, and still lists it', async () => {
    const rig = await openPublished();
    await changePage(rig, 'open', renameIncident('outage000001', 'It is worse'));
    const processSwitch = new ProcessSwitch();
    await buildPass(rig, processSwitch).publish();

    expect(processSwitch.writtenKeys).toContain('index.html');
    expect(processSwitch.writtenKeys).not.toContain('history/2026-11');
    expect((await readManifest(rig.target)).files).toHaveProperty(['history/2026-11']);
  });

  it('publishes again after an upgrade, and writes only what the new version draws in another way', async () => {
    const rig = await openPublished();
    const processSwitch = new ProcessSwitch();
    const outcome = await buildPass({ ...rig, generator: '10.0.0' }, processSwitch).publish();
    expect(outcome.result).toBe(PublishResult.published);
    expect(processSwitch.writtenKeys).not.toContain('history/2026-11');
    expect((await readManifest(rig.target)).generator).toBe('10.0.0');
  });

  it('says when the data changed, not when it was published', async () => {
    const rig = await openPublished();
    rig.clock.nowMs += minuteMs;
    const changedAtMs = rig.clock.nowMs;
    await changePage(rig, 'open', renameIncident('outage000001', 'It is worse'));
    rig.clock.nowMs += minuteMs;
    await buildPass(rig).publish();
    expect((await readFrontModel(rig.target))?.changedAtMs).toBe(changedAtMs);

    // A new day moves the 90 days of uptime, though nobody changed anything.
    rig.clock.nowMs += 24 * 60 * minuteMs;
    expect((await buildPass(rig).publish()).result).toBe(PublishResult.published);
    const model = await readFrontModel(rig.target);
    expect(model?.days.lastDay).toBe('2026-12-30');
    expect(model?.changedAtMs).toBe(changedAtMs);
  });
}

/** Lets the store refuse one file of a pass, and expects that readers keep a good page and the next pass publishes. */
async function expectRefusal(openChanged: OpenRig, refusedKey: string): Promise<void> {
  const rig = await openChanged();
  // An older model goes as soon as the next one counts.
  const before = await readFiles(rig.target, (key) => !key.startsWith('site/'));
  const target = refuseWritesOf(refusedKey, rig.target);
  const refusal: unknown = await buildPass({ ...rig, target })
    .publish()
    .catch((error: unknown) => error);

  expect(refusal).toBeInstanceOf(PublishFailedException);
  expect(refusal).toMatchObject({ code: 'Status/PublishFailed' });
  expect(String(refusal)).toContain(`could not write "${refusedKey}"`);
  expect(String(refusal)).toContain('Access denied.');
  const after = await readFiles(rig.target);
  // The refused file is as it was, no page is gone, and no open page is told of a new one.
  expect(after.get(refusedKey)).toBe(before.get(refusedKey));
  expect([...after.keys()]).toEqual(expect.arrayContaining([...before.keys()]));
  expect(after.get('live.json')).toBe(before.get('live.json'));

  const { serial } = await buildPass(rig).publish();
  expect((await readLive(rig.target)).serial).toBe(serial);
  expect((await readFrontModel(rig.target))?.serial).toBe(serial);
}

/** Defines the tests of a store that fails, is new, or was changed by somebody else. */
function defineStoreTests(openNew: OpenRig, openPublished: OpenRig): void {
  it('keeps the last good page when the store refuses a write', async () => {
    const openChanged: OpenRig = async () => {
      const rig = await openPublished();
      await changeEverything(rig);
      return rig;
    };
    const wholePass = new ProcessSwitch();
    await buildPass(await openChanged(), wholePass).publish();
    expect(wholePass.writtenKeys).toHaveLength(9);
    for (const refusedKey of wholePass.writtenKeys) await expectRefusal(openChanged, refusedKey);
  });

  it('tells no open page of a pass that somebody else overtook, and mends the store after it', async () => {
    const rig = await openPublished();
    await changeEverything(rig);

    const overtaken = await buildPass({ ...rig, target: overtakeCommits(rig.target) }).publish();
    // Five rounds, each with a number of its own.
    expect(overtaken).toMatchObject({ result: PublishResult.overtaken, serial: serialBefore + 6 });
    expect((await readLive(rig.target)).serial).toBe(serialBefore + 1);

    const next = await buildPass(rig).publish();
    expect(next).toMatchObject({ result: PublishResult.published, serial: serialBefore + 7 });
    expect((await readLive(rig.target)).serial).toBe(serialBefore + 7);
  });

  it('alerts after five rounds with PublishContended', async () => {
    const rig = await openPublished();
    await changeEverything(rig);
    const processSwitch = new ProcessSwitch();
    const target = overtakeCommits(rig.target);

    const { diagnostics, result } = await buildPass({ ...rig, target }, processSwitch).publish();
    expect(result).toBe(PublishResult.overtaken);
    expect(diagnostics).toMatchObject([{ code: 'Status/PublishContended', severity: 'warning' }]);
    expect(processSwitch.writtenKeys.filter((key) => key === 'publish.json')).toHaveLength(5);
  });

  it('mends a damaged publish.json, and leaves one of a newer stainlex alone', async () => {
    const rig = await openPublished();
    await rig.target.write('publish.json', toBody('{"serial":'), jsonHeaders);
    expect((await buildPass(rig).publish()).serial).toBe(serialBefore + 2);

    await rig.target.write('publish.json', toBody('{"schemaVersion":2}'), jsonHeaders);
    const processSwitch = new ProcessSwitch();
    await expect(buildPass(rig, processSwitch).publish()).rejects.toThrow(ModelTooNewException);
    expect(processSwitch.writtenKeys).toEqual([]);
  });

  it('names the emergency files it holds, and publishes nothing private', async () => {
    const rig = await openNew();
    for (const id of ['taken0000001', 'waiting00001']) {
      await rig.target.write(`emergency/${id}.json`, toBody('{}'), jsonHeaders);
    }
    await buildPass(rig).publish();

    expect((await readFrontModel(rig.target))?.emergencyIds).toEqual(['taken0000001']);
    const files = await readFiles(rig.target);
    expect(findPrivateStrings(JSON.stringify([...files]))).toEqual([]);
  });
}

/** Defines the tests of the serial number where a writer cannot see how far the numbers went. */
function defineSerialTests(openNew: OpenRig, openPublished: OpenRig): void {
  it('goes on counting when the store is replaced by an empty one', async () => {
    const rig = await openPublished();
    const { target } = await openNew();

    expect(await buildPass({ ...rig, target }).publish()).toEqual({
      result: PublishResult.published,
      serial: serialBefore + 2,
      diagnostics: [],
    });
    // Five files of the page, its model, publish.json and live.json.
    expect(await target.list('')).toHaveLength(8);
  });

  it('gives a higher number after the store was emptied and the database restored', async () => {
    const rig = await openPublished();
    const { serial: seenSerial } = await buildPass(rig).publish();
    const { target } = await openNew();
    // The backup is from long before, and no file is left that says how far the numbers went.
    await setLastSerial(rig.store, 3);
    rig.clock.nowMs += minuteMs;

    const { serial } = await buildPass({ ...rig, target }).publish();
    expect(serial).toBeGreaterThan(seenSerial);
    expect((await readLive(target)).serial).toBe(serial);
  });

  it('gives a higher number than a pass of another writer that died before its commit', async () => {
    const rig = await openPublished();
    await changeEverything(rig);
    // The ninth write is that of publish.json: every page is in the store by then.
    const processSwitch = new ProcessSwitch({ atWrite: 9, isWritten: false });
    await expect(buildPass(rig, processSwitch).publish()).rejects.toThrow('killed');
    expect((await readManifest(rig.target)).serial).toBe(serialBefore + 1);
    const seenSerial = (await readFrontModel(rig.target))?.serial ?? 0;
    expect(seenSerial).toBe(serialBefore + 2);

    // The other writer has a database of its own, which knows nothing of that pass.
    const other = { ...(await openNew()), target: rig.target };
    other.clock.nowMs += minuteMs;
    await changePage(other, 'other', renameIncident('outage000001', 'Told by another writer'));
    const { result, serial } = await buildPass(other).publish();

    expect(result).toBe(PublishResult.published);
    expect(serial).toBeGreaterThan(seenSerial);
    expect((await readFrontModel(rig.target))?.serial).toBe(serial);
    expect((await readLive(rig.target)).serial).toBe(serial);
  });
}

/** Defines the tests of the real page. */
function defineRealPageTests(openNew: OpenRig): void {
  const documentSource = createRealDocumentSource();

  it('publishes the real page whole, and leaves it alone when nothing changed', async () => {
    const rig = { ...(await openNew()), documentSource };
    const { serial } = await buildPass(rig).publish();

    const files = await readFiles(rig.target);
    const frontPage = files.get('index.html') ?? '';
    expect(frontPage).toContain(`data-status-serial="${String(serial)}"`);
    expect(frontPage).toContain('Some card payments are failing');
    // The full database names logos and an icon of the team, which only the admin puts in the store.
    const loadedKeys = [...frontPage.matchAll(/assets\/[\w.]+/g)].map(([key]) => key);
    const ownKeys = loadedKeys.filter((key) => !/logo1|logo2|icon1|supplier1/.test(key));
    // Our style, the one of the team, and the script.
    expect(ownKeys).toHaveLength(3);
    expect([...files.keys()]).toEqual(
      expect.arrayContaining([
        ...ownKeys,
        ...[
          '404.html',
          'history.atom',
          'history.rss',
          'history',
          'history/2026-12',
          'uptime',
          'incidents/outage000001',
        ],
        ...['api/v2/summary.json', 'api/v2/incidents/outage000001.json'],
      ]),
    );
    expect(findPrivateStrings(JSON.stringify([...files]))).toEqual([]);

    rig.clock.nowMs += minuteMs;
    const processSwitch = new ProcessSwitch();
    await buildPass(rig, processSwitch).publish();
    expect(processSwitch.writtenKeys).toEqual(['live.json']);
  });
}

/**
 * What a publishing pass must do on every public store (F50, design part 1 §5.1).
 *
 * @param targetName - the store under test, for the suite's title.
 * @param sources - open the databases and the stores.
 */
export function describePublishPassContract(targetName: string, sources: IPublishRigSources): void {
  describe(`a publishing pass to ${targetName} (F50, task 1735)`, () => {
    const closers: Array<() => Promise<void>> = [];

    afterEach(async () => {
      await Promise.all(closers.splice(0).map((close) => close()));
    });

    const openNew: OpenRig = async () => {
      const targetRig = await sources.openTarget();
      closers.push(() => targetRig.close());
      return openPublishRig(await sources.openDatabase(), targetRig.openWriter());
    };
    const openPublished: OpenRig = async () => {
      const rig = await openNew();
      await buildPass(rig).publish();
      return rig;
    };

    defineStopTests(openNew, openPublished);
    defineOrderTests(openPublished);
    defineChangeTests(openPublished);
    defineStoreTests(openNew, openPublished);
    defineSerialTests(openNew, openPublished);
    defineRealPageTests(openNew);
    defineCleaningTests(openNew, openPublished);
  });
}
