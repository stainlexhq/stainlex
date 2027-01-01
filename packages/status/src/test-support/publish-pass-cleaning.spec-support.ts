import { expect, it } from 'vitest';

import { PublishResult } from '../enums/publish-result.enum.js';
import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { resolvePublishHeaders } from '../services/publish-headers.function.js';
import { type IStop, ProcessSwitch } from './process-switch.spec-support.js';
import {
  buildPass,
  changePage,
  deleteIncident,
  type IPublishRig,
  type OpenRig,
  readFiles,
  readFrontModel,
  readLive,
  readManifest,
  renameIncident,
  toBody,
} from './publish-pass-fixture.spec-support.js';

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

/** The incident a test deletes. */
const deletedId = 'slowreports1';

/** Draws a small page on which an incident is in many files, and has two of its own. */
const recordDocumentSource: ISiteDocumentSource = {
  createDocuments: (model: ISiteModel): Promise<IPublishDocument[]> => {
    const { front, pages } = PublishStage;
    const events = toBody(JSON.stringify(model.events));
    return Promise.resolve([
      ...model.events.flatMap((event) =>
        [`incidents/${event.id}`, `api/v2/incidents/${event.id}.json`].map((key) => ({
          ...{ key, stage: pages, body: toBody(JSON.stringify(event)) },
        })),
      ),
      { key: 'history', stage: pages, body: events },
      { key: 'history/2026-12', stage: pages, body: events },
      { key: 'index.html', stage: front, body: toBody(` ${JSON.stringify(model)}`) },
    ]);
  },
  createOldDocuments: () => Promise.resolve([]),
};

/** Writes a file past every pass. */
async function plant(target: IPublishTarget, key: string, text = '{}'): Promise<void> {
  await target.write(key, toBody(text), resolvePublishHeaders(key));
}

/** Lets time pass, counted from the newest file: the clock of a real store is not that of the test. */
async function waitSinceNewestFile({ clock, target }: IPublishRig, waitMs: number): Promise<void> {
  const times = (await target.list('')).map(({ modifiedAt }) => modifiedAt.getTime());
  clock.nowMs = Math.max(clock.nowMs, ...times) + waitMs;
}

/** Expects that the store holds what `publish.json` lists, in the versions it lists, and that no tab stays behind. */
async function expectAsListed(target: IPublishTarget): Promise<void> {
  const { files, serial } = await readManifest(target);
  const storedTags = new Map((await target.list('')).map(({ entityTag, key }) => [key, entityTag]));
  for (const [key, { entityTag }] of Object.entries(files)) {
    expect(`${key} ${storedTags.get(key) ?? 'is gone'}`).toBe(`${key} ${entityTag}`);
  }
  expect((await readFrontModel(target))?.serial).toBe(serial);
  expect((await readLive(target)).serial).toBe(serial);
}

/** Lists the files that name the deleted incident, the older models among them. */
async function listFilesWithDeleted(target: IPublishTarget): Promise<string[]> {
  return [...(await readFiles(target))]
    .filter(([key, text]) => `${key} ${text}`.includes(deletedId))
    .map(([key]) => key);
}

/** Runs a pass that may be killed. */
async function runUntilStopped(rig: IPublishRig, processSwitch: ProcessSwitch): Promise<void> {
  await buildPass(rig, processSwitch)
    .publish()
    .catch((error: unknown) => {
      if (!processSwitch.isStopped) throw error;
    });
}

/**
 * Stops at the first write, the second and so on, first with that write not done, then with it done and its answer lost.
 *
 * @param runStopped - runs one test, and says whether the pass was stopped or got to its end.
 */
async function stopEveryWrite(runStopped: (stop: IStop) => Promise<boolean>): Promise<void> {
  for (const isWritten of [false, true]) {
    let atWrite = 1;
    while (await runStopped({ atWrite, isWritten })) atWrite += 1;
    expect(atWrite).toBeGreaterThan(10);
  }
}

/** Defines the tests of what a pass deletes. */
function defineDeleteTests(openNew: OpenRig): void {
  const openDeleted = async (): Promise<IPublishRig> => {
    const rig = { ...(await openNew()), documentSource: recordDocumentSource };
    await buildPass(rig).publish();
    await changePage(rig, 'other', renameIncident('outage000001', 'It is worse'));
    await buildPass(rig).publish();
    // Six files name it: its own two, both history pages, the front page and the model; publish.json lists the two.
    expect(await listFilesWithDeleted(rig.target)).toHaveLength(7);
    await deleteIncident(rig, deletedId);
    return rig;
  };

  it('removes a deleted incident from every file in one pass', async () => {
    const wholeRig = await openDeleted();
    const wholePass = new ProcessSwitch();
    await buildPass(wholeRig, wholePass).publish();
    expect(await listFilesWithDeleted(wholeRig.target)).toEqual([]);
    expect(wholePass.calls.filter((call) => call.startsWith('delete ')).slice(0, 2)).toEqual([
      `delete api/v2/incidents/${deletedId}.json`,
      `delete incidents/${deletedId}`,
    ]);

    await stopEveryWrite(async (stop) => {
      const rig = await openDeleted();
      const processSwitch = new ProcessSwitch(stop);
      await runUntilStopped(rig, processSwitch);
      await waitSinceNewestFile(rig, 2 * minuteMs);
      await buildPass(rig).publish();
      const place = `stopped at ${String(stop.atWrite)}`;
      expect(await listFilesWithDeleted(rig.target), place).toEqual([]);
      await expectAsListed(rig.target);
      return processSwitch.isStopped;
    });
  });
}

/** Defines the test of a text that was corrected. */
function defineCorrectionTest(openNew: OpenRig): void {
  const wrongWords = 'The order of Ada Example fails';

  const openCorrected = async (): Promise<IPublishRig> => {
    const rig = { ...(await openNew()), documentSource: recordDocumentSource };
    await changePage(rig, 'wrong', renameIncident('outage000001', wrongWords));
    await buildPass(rig).publish();
    await changePage(rig, 'right', renameIncident('outage000001', 'Some orders fail'));
    return rig;
  };
  const listWrongFiles = async ({ target }: IPublishRig): Promise<string[]> =>
    [...(await readFiles(target))]
      .filter(([, text]) => text.includes(wrongWords))
      .map(([key]) => key);

  it('takes a corrected text out of every public file in one pass, stopped after every write', async () => {
    const wholeRig = await openCorrected();
    expect(await listWrongFiles(wholeRig)).not.toEqual([]);
    await buildPass(wholeRig).publish();
    expect(await listWrongFiles(wholeRig)).toEqual([]);

    await stopEveryWrite(async (stop) => {
      const rig = await openCorrected();
      const processSwitch = new ProcessSwitch(stop);
      await runUntilStopped(rig, processSwitch);
      // Whatever it got to, the live list names a model that is there.
      const { site } = await readManifest(rig.target);
      const place = `stopped at ${String(stop.atWrite)}`;
      expect(await rig.target.read(`site/${site}.json`), place).not.toBeNull();
      await waitSinceNewestFile(rig, 2 * minuteMs);
      await buildPass(rig).publish();
      expect(await listWrongFiles(rig), place).toEqual([]);
      await expectAsListed(rig.target);
      return processSwitch.isStopped;
    });
  });
}

/** Defines the test of a page that no `publish.json` ever listed. */
function defineUnlistedTest(openNew: OpenRig): void {
  it('removes the page of a deleted incident that only a stopped pass wrote', async () => {
    const rig = { ...(await openNew()), documentSource: recordDocumentSource };
    // It stops at its commit: every page is in the store by then.
    const target: IPublishTarget = {
      ...new ProcessSwitch().wrapTarget(rig.target),
      write: (key, body, options) =>
        key === 'publish.json'
          ? Promise.reject(new Error('The process was killed.'))
          : rig.target.write(key, body, options),
    };
    await expect(buildPass({ ...rig, target }).publish()).rejects.toThrow('killed');
    expect(await rig.target.read(`incidents/${deletedId}`)).not.toBeNull();

    await deleteIncident(rig, deletedId);
    // Its model could be that of a laptop that is only slow, so it goes after a day.
    await waitSinceNewestFile(rig, dayMs + minuteMs);
    await buildPass(rig).publish();
    expect(await listFilesWithDeleted(rig.target)).toEqual([]);
  });
}

/** Defines the tests of files that were changed or left behind by somebody else. */
function defineOthersTests(openPublished: OpenRig): void {
  it('puts a foreign change back and reports ForeignFile', async () => {
    const rig = await openPublished();
    const before = await readFiles(rig.target);
    await plant(rig.target, 'index.html', 'Buy cheap things here');
    await plant(rig.target, 'history/2026-11', 'and here');
    await rig.target.delete('api/v2/summary.json');

    const { diagnostics, result } = await buildPass(rig).publish();
    expect(result).toBe(PublishResult.published);
    expect(diagnostics).toMatchObject([{ code: 'Status/ForeignFile', severity: 'warning' }]);
    expect(diagnostics[0]?.message).toContain(
      'They were put back. If nobody of your team did it, give the store of publishTo a new key. The files: api/v2/summary.json, history/2026-11, index.html.',
    );
    await expectAsListed(rig.target);
    const after = await readFiles(rig.target);
    expect(after.get('history/2026-11')).toBe(before.get('history/2026-11'));
    expect(after.get('index.html')).toContain('Some card payments are failing');

    const next = await buildPass(rig).publish();
    expect(next).toMatchObject({ result: PublishResult.unchanged, diagnostics: [] });
  });

  it('never deletes from emergency/ in a sweep', async () => {
    const rig = await openPublished();
    const spared = [
      'emergency/k3j9x2m1q8zp.json',
      'robots.txt',
      'assets/logo1.png',
      'google1.html',
    ];
    const strays = [`assets/${'a'.repeat(32)}.css`, `site/${'b'.repeat(64)}.json`, 'api/v2/x.json'];
    for (const key of [...spared, ...strays]) await plant(rig.target, key);

    // What a stopped pass left in passes/ goes too.
    await plant(rig.target, 'passes/1700000000.json');
    await waitSinceNewestFile(rig, dayMs + minuteMs);
    await buildPass(rig).publish();
    const keys = (await rig.target.list('')).map(({ key }) => key);
    expect(keys).toEqual(expect.arrayContaining(spared));
    expect(keys.filter((key) => strays.includes(key) || key.startsWith('passes/'))).toEqual([]);
  });
}

/** Defines the test of a writer that is not heard of again. */
function defineDeadWriterTest(openNew: OpenRig, openPublished: OpenRig): void {
  const otherName = 'Told by another writer';

  /** Lets a writer with a database of its own publish until it dies. */
  const publishAsOther = async (rig: IPublishRig, processSwitch: ProcessSwitch): Promise<void> => {
    const other = { ...(await openNew()), target: rig.target };
    other.clock.nowMs = rig.clock.nowMs;
    await changePage(other, 'other', renameIncident('outage000001', otherName));
    await changePage(other, 'past', renameIncident(deletedId, otherName));
    await runUntilStopped(other, processSwitch);
    // As after a restore that has taken back what the other one published.
    const { adminChangeMark } = await readManifest(rig.target);
    await rig.store.outsideWrites.write([
      { sql: 'UPDATE publication SET takenBackChangeMark = ?1', values: [adminChangeMark] },
    ]);
  };

  it('starts from a clean base when another writer died halfway', async () => {
    await stopEveryWrite(async (stop) => {
      const rig = await openPublished();
      const processSwitch = new ProcessSwitch(stop);
      await publishAsOther(rig, processSwitch);
      const seenSerial = (await readFrontModel(rig.target))?.serial ?? 0;

      await waitSinceNewestFile(rig, 2 * minuteMs);
      const { diagnostics, serial } = await buildPass(rig).publish();
      const place = `stopped at ${String(stop.atWrite)}`;
      expect(diagnostics, place).toEqual([]);
      expect(serial, place).toBeGreaterThanOrEqual(seenSerial);
      await expectAsListed(rig.target);
      const { files } = await readManifest(rig.target);
      const texts = await readFiles(rig.target, (key) => key in files);
      expect(JSON.stringify([...texts]), place).not.toContain(otherName);
      return processSwitch.isStopped;
    });
  });
}

/** Defines the test of a pass that outlives its lease: one of its writes hangs, and lands on top of a later pass. */
function defineLateWriteTest(openPublished: OpenRig): void {
  /** Publishes while one write hangs, lets another pass publish a change meanwhile, and then lets the write land. */
  const landLate = async (rig: IPublishRig, lateKey: string, isDead: boolean): Promise<void> => {
    let land: () => void = () => undefined;
    const isLanding = new Promise<void>((resolve) => {
      land = resolve;
    });
    let noteHanging: () => void = () => undefined;
    const isHanging = new Promise<void>((resolve) => {
      noteHanging = resolve;
    });
    const target: IPublishTarget = {
      ...new ProcessSwitch().wrapTarget(rig.target),
      write: async (key, body, options): Promise<string | null> => {
        if (key !== lateKey) return rig.target.write(key, body, options);
        noteHanging();
        await isLanding;
        const entityTag = await rig.target.write(key, body, options);
        if (isDead) throw new Error('The process was killed.');
        return entityTag;
      },
    };
    const hanging = buildPass({ ...rig, target })
      .publish()
      .catch(() => null);
    await isHanging;
    await waitSinceNewestFile(rig, 3 * minuteMs);
    await changePage(rig, 'newer', renameIncident('outage000001', 'The newest words'));
    await changePage(rig, 'undone', renameIncident(deletedId, 'The right words'));
    expect((await buildPass(rig).publish()).result).toBe(PublishResult.published);
    land();
    await hanging;
  };

  it('puts right what a write that was held up brings back, its writer alive or dead', async () => {
    for (const lateKey of ['index.html', 'history/2026-11']) {
      for (const isDead of [true, false]) {
        const rig = await openPublished();
        await changePage(rig, 'old', renameIncident('outage000001', 'Old words'));
        await changePage(rig, 'mistake', renameIncident(deletedId, 'Old words'));
        await landLate(rig, lateKey, isDead);
        await waitSinceNewestFile(rig, minuteMs);
        await buildPass(rig).publish();

        await expectAsListed(rig.target);
        const { files } = await readManifest(rig.target);
        const texts = await readFiles(rig.target, (key) => key in files);
        expect(JSON.stringify([...texts]), `${lateKey} ${String(isDead)}`).not.toContain(
          'Old words',
        );
        expect(texts.get('index.html')).toContain('The newest words');
        expect(texts.get('history/2026-11')).toContain('The right words');
      }
    }
  });
}

/**
 * Defines the tests of what a pass deletes, puts back and leaves alone (F50, task 1736).
 *
 * @param openNew - opens a page whose public store is empty.
 * @param openPublished - opens a page that was published and has not changed since.
 */
export function defineCleaningTests(openNew: OpenRig, openPublished: OpenRig): void {
  defineDeleteTests(openNew);
  defineCorrectionTest(openNew);
  defineUnlistedTest(openNew);
  defineOthersTests(openPublished);
  defineDeadWriterTest(openNew, openPublished);
  defineLateWriteTest(openPublished);
}
