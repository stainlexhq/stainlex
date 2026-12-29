import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';

/** One empty store, as the contract suite needs it. */
export interface IPublishTargetRig {
  /** @returns a new target on the same store: another publisher, which shares nothing but the files. */
  openWriter(): IPublishTarget;
  /** Removes the store. */
  close(): Promise<void>;
}

/** The two writers of one test; each test gets new ones on an empty store. */
interface IContractWriters {
  target: IPublishTarget;
  otherWriter: IPublishTarget;
}

const jsonOptions: IPublishOptions = {
  contentType: 'application/json',
  cacheControl: 'public, max-age=30, stale-if-error=86400',
};
const createOnly: IPublishOptions = { ...jsonOptions, ifNoneMatch: '*' };
const pageOptions: IPublishOptions = { ...jsonOptions, contentType: 'text/html; charset=utf-8' };

/** The text each of several writers writes at once. */
const writerTexts = Array.from({ length: 8 }, (_, index) => `writer ${index}`);

/** @returns the options of a replace of the version with that tag. */
function buildReplaceOptions(entityTag: string): IPublishOptions {
  return { ...jsonOptions, ifMatch: entityTag };
}

/** @returns the text as a body. */
function toBody(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** @returns the text under a key; `null` when there is no file. */
async function readText(target: IPublishTarget, key: string): Promise<string | null> {
  return (await target.read(key))?.text ?? null;
}

/** @returns the keys under a prefix, sorted. */
async function listKeys(target: IPublishTarget, prefix: string): Promise<string[]> {
  return (await target.list(prefix)).map(({ key }) => key).sort();
}

/** Writes a file without a condition, and returns its tag. */
async function requireWrite(target: IPublishTarget, key: string, text: string): Promise<string> {
  const entityTag = await target.write(key, toBody(text), jsonOptions);
  if (entityTag === null) {
    throw new Error(`The write of ${key} had no condition and was refused.`);
  }
  return entityTag;
}

/** Adds one to the number in a file, reading again until its replace is accepted, as a publisher commits. */
async function addOne(target: IPublishTarget, key: string): Promise<void> {
  let isWritten = false;
  while (!isWritten) {
    const current = await target.read(key);
    const next = toBody(String(Number(current?.text) + 1));
    const options = buildReplaceOptions(current?.entityTag ?? '');
    isWritten = (await target.write(key, next, options)) !== null;
  }
}

/**
 * Lets several writes of `publish.json` with one condition run at once, from two writers in turn, and expects that one
 * of them, and only one, took effect.
 */
async function expectOneWinner(
  writers: readonly [IPublishTarget, IPublishTarget],
  options: IPublishOptions,
): Promise<void> {
  const tags = await Promise.all(
    writerTexts.map((text, index) =>
      writers[index % 2 === 0 ? 0 : 1].write('publish.json', toBody(text), options),
    ),
  );

  const winner = tags.findIndex((tag) => tag !== null);
  expect(tags.filter((tag) => tag !== null)).toHaveLength(1);
  expect(await writers[0].read('publish.json')).toEqual({
    text: writerTexts[winner],
    entityTag: tags[winner],
  });
}

/** Tests what a write keeps and a read gives. */
function registerFileRules(writers: IContractWriters): void {
  it('has nothing in an empty store', async () => {
    const { target } = writers;
    expect(await target.read('publish.json')).toBeNull();
    expect(await target.list('')).toEqual([]);
    expect(await target.list('emergency/')).toEqual([]);
  });

  it('reads back what another writer wrote, under the same tag', async () => {
    const { target, otherWriter } = writers;
    const entityTag = await requireWrite(target, 'site/a1.json', '{"name":"Grüße, 世界"}');

    expect(await otherWriter.read('site/a1.json')).toEqual({
      text: '{"name":"Grüße, 世界"}',
      entityTag,
    });
  });

  it('replaces a file without a condition and gives it another tag', async () => {
    const { target, otherWriter } = writers;
    const firstTag = await requireWrite(target, 'live.json', 'a longer first text');
    const secondTag = await requireWrite(otherWriter, 'live.json', 'second');

    expect(secondTag).not.toBe(firstTag);
    expect(await target.read('live.json')).toEqual({ text: 'second', entityTag: secondTag });
  });

  it('keeps an empty file apart from a missing one', async () => {
    const { target } = writers;
    await requireWrite(target, 'live.json', '');

    expect(await readText(target, 'live.json')).toBe('');
  });

  it('keeps pages and files apart when one key begins with another', async () => {
    const { target } = writers;
    const pageKeys = ['history', 'history/2026-11', 'history/2026-12', 'incidents/k3j9x2m1q8zp'];
    const fileKeys = [
      '404.html',
      'api/v2/incidents.json',
      'api/v2/incidents/k3j9x2m1q8zp.json',
      'api/v2/incidents/unresolved.json',
      'history.rss',
      'index.html',
    ];
    const keys = [...fileKeys, ...pageKeys].sort();
    for (const key of keys) {
      const options = pageKeys.includes(key) ? pageOptions : jsonOptions;
      await target.write(key, toBody(`text of ${key}`), options);
    }

    expect(await listKeys(target, '')).toEqual(keys);
    for (const key of keys) {
      expect(await readText(target, key)).toBe(`text of ${key}`);
    }
  });
}

/** Tests the conditions of a write. */
function registerConditionRules(writers: IContractWriters): void {
  it('creates a file only when there is none', async () => {
    const { target, otherWriter } = writers;
    const entityTag = await target.write('emergency/e1.json', toBody('first'), createOnly);

    expect(entityTag).not.toBeNull();
    expect(await otherWriter.write('emergency/e1.json', toBody('second'), createOnly)).toBeNull();
    expect(await target.read('emergency/e1.json')).toEqual({ text: 'first', entityTag });
  });

  it('replaces a file only under the tag that was read', async () => {
    const { target, otherWriter } = writers;
    await requireWrite(target, 'publish.json', 'serial 1');
    const read = await target.read('publish.json');
    const options = buildReplaceOptions(read?.entityTag ?? '');

    const secondTag = await otherWriter.write('publish.json', toBody('serial 2'), options);
    const lateTag = await target.write('publish.json', toBody('late'), options);

    expect(secondTag).not.toBeNull();
    expect(lateTag).toBeNull();
    expect(await target.read('publish.json')).toEqual({
      text: 'serial 2',
      entityTag: secondTag,
    });
  });

  it('refuses a replace of a file that is gone, and creates nothing', async () => {
    const { target, otherWriter } = writers;
    const entityTag = await requireWrite(target, 'publish.json', 'serial 1');
    const options = buildReplaceOptions(entityTag);
    await otherWriter.delete('publish.json');

    expect(await target.write('publish.json', toBody('serial 2'), options)).toBeNull();
    expect(await target.read('publish.json')).toBeNull();
    expect(await target.list('')).toEqual([]);
  });

  it('creates a file again after its delete', async () => {
    const { target, otherWriter } = writers;
    await requireWrite(target, 'emergency/e1.json', 'first');
    await target.delete('emergency/e1.json');

    const entityTag = await otherWriter.write('emergency/e1.json', toBody('second'), createOnly);

    expect(entityTag).not.toBeNull();
    expect(await readText(target, 'emergency/e1.json')).toBe('second');
  });
}

/** Tests what holds when two writers write at once. */
function registerRaceRules(writers: IContractWriters): void {
  it('lets one of several creates through', async () => {
    const { target, otherWriter } = writers;
    await expectOneWinner([target, otherWriter], createOnly);
  });

  it('lets one of several replaces of one version through', async () => {
    const { target, otherWriter } = writers;
    const entityTag = await requireWrite(target, 'publish.json', 'serial 1');

    await expectOneWinner([target, otherWriter], buildReplaceOptions(entityTag));
  });

  it('loses no update when both read, change and replace', async () => {
    const { target, otherWriter } = writers;
    await requireWrite(target, 'publish.json', '0');

    await Promise.all(
      [target, otherWriter].map(async (writer) => {
        for (let update = 0; update < 10; update += 1) {
          await addOne(writer, 'publish.json');
        }
      }),
    );

    expect(await readText(target, 'publish.json')).toBe('20');
  });

  it('keeps every file when both write different ones', async () => {
    const { target, otherWriter } = writers;
    const keys = Array.from({ length: 20 }, (_, index) => `emergency/e${index}.json`).sort();

    await Promise.all(
      keys.map((key, index) =>
        (index % 2 === 0 ? target : otherWriter).write(key, toBody(key), createOnly),
      ),
    );

    expect(await listKeys(target, 'emergency/')).toEqual(keys);
  });
}

/** Tests what a delete does. */
function registerDeleteRules(writers: IContractWriters): void {
  it('takes a missing key as deleted', async () => {
    const { target, otherWriter } = writers;
    await expect(target.delete('incidents/k3j9x2m1q8zp')).resolves.toBeUndefined();
    await requireWrite(target, 'live.json', 'text');
    await otherWriter.delete('live.json');
    await expect(target.delete('live.json')).resolves.toBeUndefined();
  });

  it('deletes that key and no other', async () => {
    const { target } = writers;
    for (const key of ['history', 'history/2026-11', 'history/2026-12', 'history.rss']) {
      await requireWrite(target, key, key);
    }

    await target.delete('history');
    await target.delete('history/2026-11');

    expect(await target.read('history')).toBeNull();
    expect(await listKeys(target, '')).toEqual(['history.rss', 'history/2026-12']);
  });
}

/** Tests that a file which is no text comes back as it was. */
function registerByteRules(writers: IContractWriters): void {
  it('gives the bytes of an image back as they were written', async () => {
    const { target, otherWriter } = writers;
    const image = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe, 0x0d, 0x0a]);
    await target.write('assets/0f3a.png', image, { ...jsonOptions, contentType: 'image/png' });

    const bytes = await otherWriter.readBytes('assets/0f3a.png');

    expect([...(bytes ?? [])]).toEqual([...image]);
    expect(await target.readBytes('assets/0f3b.png')).toBeNull();
  });
}

/** Tests what a listing gives. */
function registerListRules(writers: IContractWriters): void {
  it('gives each file the tag of its last write, when that was, and its size', async () => {
    const { target, otherWriter } = writers;
    const logo = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const logoTag = await target.write('assets/0f3a.png', logo, jsonOptions);
    await requireWrite(target, 'publish.json', 'serial 1');
    const manifestTag = await requireWrite(target, 'publish.json', 'serial 2');

    const files = await otherWriter.list('');

    expect(new Map(files.map(({ key, entityTag }) => [key, entityTag]))).toEqual(
      new Map([
        ['assets/0f3a.png', logoTag],
        ['publish.json', manifestTag],
      ]),
    );
    for (const { modifiedAt } of files) {
      expect(modifiedAt.getTime()).toBeGreaterThan(0);
    }
    expect(files.map(({ sizeBytes }) => sizeBytes)).toEqual([6, 8]);
  });

  it('lists the keys that begin with the prefix', async () => {
    const { target } = writers;
    const emergencyKeys = ['emergency/e1.json', 'emergency/e2.json'];
    for (const key of [...emergencyKeys, 'embed.js', 'site/a1.json']) {
      await requireWrite(target, key, key);
    }

    expect(await listKeys(target, 'emergency/')).toEqual(emergencyKeys);
    expect(await listKeys(target, 'emergency/e2')).toEqual(['emergency/e2.json']);
    expect(await listKeys(target, 'em')).toEqual(['embed.js', ...emergencyKeys]);
    expect(await listKeys(target, 'assets/')).toEqual([]);
  });
}

/**
 * The contract every `IPublishTarget` keeps (F50, design part 1 §5.1 and §5.4, appendix §E): what a publishing pass, two
 * publishers at once and writing without the admin rely on. The spec of each adapter calls it.
 *
 * @param targetName - the adapter, for the suite's name.
 * @param openRig - opens a new, empty store before each test.
 */
export function describePublishTargetContract(
  targetName: string,
  openRig: () => Promise<IPublishTargetRig>,
): void {
  describe(`the publish target contract: ${targetName}`, () => {
    let rig: IPublishTargetRig;
    const writers = {} as IContractWriters;

    beforeEach(async () => {
      rig = await openRig();
      writers.target = rig.openWriter();
      writers.otherWriter = rig.openWriter();
    });

    afterEach(async () => {
      await rig.close();
    });

    registerFileRules(writers);
    registerConditionRules(writers);
    registerRaceRules(writers);
    registerDeleteRules(writers);
    registerByteRules(writers);
    registerListRules(writers);
  });
}
