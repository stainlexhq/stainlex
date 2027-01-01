import { expect, it } from 'vitest';

import { PublishResult } from '../enums/publish-result.enum.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { type IStop, ProcessSwitch } from './process-switch.spec-support.js';
import {
  buildPass,
  changeEverything,
  changePage,
  type IPublishRig,
  type OpenRig,
  readFiles,
  readFrontModel,
  readLive,
  readManifest,
  renameIncident,
  requireText,
  setLastSerial,
} from './publish-pass-fixture.spec-support.js';

/**
 * The writes of a pass on the test's page: 2 notes in the database, 6 files, `publish.json`, `live.json`, and its file in
 * `passes/`, which is created and deleted.
 */
const writesOfFirstPass = 13;

/** The same for a page that was published before: its older model is deleted. */
const writesOfLaterPass = writesOfFirstPass + 1;

/** What a stop test does. */
interface IStopTest {
  /** Opens the page before the pass that is stopped. */
  open: OpenRig;
  /** How many writes that pass makes. */
  writeCount: number;
  /** Looks at the store after a stop, and runs the next pass. */
  recover: (rig: IPublishRig, stop: IStop) => Promise<void>;
}

/**
 * Stops a pass at its first write, its second and so on, until one gets to its end; first with that write not done, then
 * with it done and its answer lost.
 */
async function stopAtEveryWrite({ open, recover, writeCount }: IStopTest): Promise<void> {
  for (const isWritten of [false, true]) {
    let atWrite = 0;
    let isStopped = true;
    while (isStopped) {
      atWrite += 1;
      const rig = await open();
      const processSwitch = new ProcessSwitch({ atWrite, isWritten });
      const pass = buildPass(rig, processSwitch).publish();
      const isRejected = await pass.then(
        () => false,
        () => true,
      );
      isStopped = processSwitch.isStopped;
      expect(isRejected).toBe(isStopped);
      if (isStopped) await recover(rig, { atWrite, isWritten });
    }
    expect(atWrite - 1).toBe(writeCount);
  }
}

/**
 * Reads what counts of a store: the files `publish.json` lists, that file itself but for the tags and for what was dropped
 * on the way, and `live.json`. Checks on the way that every listed tag is the one the store has.
 */
async function readPublished(target: IPublishTarget): Promise<Map<string, string>> {
  const manifest = await readManifest(target);
  const storedTags = new Map((await target.list('')).map(({ entityTag, key }) => [key, entityTag]));
  for (const [key, file] of Object.entries(manifest.files)) {
    expect(`${key} ${file.entityTag}`).toBe(`${key} ${storedTags.get(key) ?? 'is not there'}`);
    file.entityTag = '';
  }
  const files = await readFiles(target, (key) => key in manifest.files || key === 'live.json');
  return files.set('publish.json', JSON.stringify({ ...manifest, dropped: {} }));
}

/** Expects that whatever a reader opens now is whole, and that nobody is sent to a page that is not there yet. */
async function expectWholePage(target: IPublishTarget): Promise<void> {
  const keys = (await target.list('')).map(({ key }) => key);
  for (const pageKey of ['index.html', 'history'].filter((key) => keys.includes(key))) {
    const [styleKey = ''] = /assets\/\S+/.exec(await requireText(target, pageKey)) ?? [];
    expect(keys).toContain(styleKey);
  }
  if (keys.includes('publish.json')) {
    const { files } = await readManifest(target);
    expect(keys).toEqual(expect.arrayContaining(Object.keys(files)));
  }
  if (keys.includes('live.json')) {
    const shownSerial = (await readFrontModel(target))?.serial ?? 0;
    expect((await readLive(target)).serial).toBeLessThanOrEqual(shownSerial);
  }
}

/** Makes a reader of what a pass that nobody stops leaves behind under a serial number; it runs one for each number. */
function rememberWanted(open: OpenRig): (serial: number) => Promise<Map<string, string>> {
  const wanted = new Map<number, Map<string, string>>();
  return async (serial) => {
    const known = wanted.get(serial);
    if (known !== undefined) return known;
    const rig = await open();
    await setLastSerial(rig.store, serial - 1);
    await buildPass(rig).publish();
    const files = await readPublished(rig.target);
    wanted.set(serial, files);
    return files;
  };
}

/**
 * Defines the tests that stop a pass at each of its writes, its notes in the database among them.
 *
 * @param openNew - opens a page whose public store is empty.
 * @param openPublished - opens a page that was published and has not changed since.
 */
export function defineStopTests(openNew: OpenRig, openPublished: OpenRig): void {
  const openChanged = async (): Promise<IPublishRig> => {
    const rig = await openPublished();
    await changeEverything(rig);
    return rig;
  };
  const openings = [
    { open: openNew, writeCount: writesOfFirstPass },
    { open: openChanged, writeCount: writesOfLaterPass },
  ];

  it('ends with the same files after a stop at every write', async () => {
    for (const opening of openings) {
      const readWanted = rememberWanted(opening.open);
      await stopAtEveryWrite({
        ...opening,
        recover: async (rig, { atWrite }) => {
          await expectWholePage(rig.target);
          const { serial } = await buildPass(rig).publish();
          expect(await readPublished(rig.target), `stopped at write ${String(atWrite)}`).toEqual(
            await readWanted(serial),
          );
        },
      });
    }
  });

  it('never gives a serial number a reader may have seen to another page', async () => {
    for (const opening of openings) {
      await stopAtEveryWrite({
        ...opening,
        recover: async (rig, { atWrite }) => {
          const seenSerial = (await readFrontModel(rig.target))?.serial ?? 0;
          await changePage(rig, 'later', renameIncident('outage000001', 'It is worse'));
          const { result, serial } = await buildPass(rig).publish();

          expect(result).toBe(PublishResult.published);
          expect(await requireText(rig.target, 'index.html')).toContain('It is worse');
          expect(serial, `stopped at write ${String(atWrite)}`).toBeGreaterThan(seenSerial);
          expect((await readLive(rig.target)).serial).toBe(serial);
        },
      });
    }
  });

  it('puts every file back when the change of a stopped pass is taken back', async () => {
    await stopAtEveryWrite({
      open: async () => {
        const rig = await openPublished();
        await changeEverything(rig);
        await changePage(rig, 'mistake', renameIncident('slowreports1', 'A mistake'));
        return rig;
      },
      writeCount: writesOfLaterPass,
      recover: async (rig) => {
        await changePage(rig, 'back', renameIncident('slowreports1', 'Reports are slow to load'));
        await buildPass(rig).publish();

        const texts = [...(await readPublished(rig.target)).values()];
        expect(texts.filter((text) => text.includes('A mistake'))).toEqual([]);
      },
    });
  });
}
