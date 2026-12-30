import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FolderChangeService } from './folder-change.service.js';

const alwaysAllowed = (): Promise<boolean> => Promise.resolve(true);

/** @returns the text as a body. */
function toBody(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('FolderChangeService (F50, task 1731)', () => {
  let folder: string;
  let control: string;
  let file: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'folder-change-'));
    control = join(folder, '.stainlex-publish');
    file = join(folder, 'publish.json');
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  it('goes on after a writer that died in the middle of its write', async () => {
    await mkdir(join(control, 'turn'), { recursive: true });
    await writeFile(join(control, 'turn', 'write-dead01'), 'half');

    expect(await new FolderChangeService(folder).replace(file, toBody('text'), alwaysAllowed)).toBe(
      true,
    );

    expect(await readFile(file, 'utf8')).toBe('text');
    expect(await readdir(control)).toEqual([]);
  });

  it('goes on after a writer that died before it gave its turn back', async () => {
    await mkdir(join(control, 'turn'), { recursive: true });

    await new FolderChangeService(folder).replace(file, toBody('text'), alwaysAllowed);

    expect(await readFile(file, 'utf8')).toBe('text');
    expect(await readdir(control)).toEqual([]);
  });

  it('asks again when it lost its turn between the check and the rename', async () => {
    const otherWriter = new FolderChangeService(folder);
    await otherWriter.replace(file, toBody('serial 1'), alwaysAllowed);
    let checks = 0;

    const isReplaced = await new FolderChangeService(folder).replace(
      file,
      toBody('late'),
      async () => {
        checks += 1;
        const isUnchanged = (await readFile(file, 'utf8')) === 'serial 1';
        if (checks === 1) {
          // The other writer took this one for dead, took its turn away and wrote.
          const [marker = ''] = await readdir(join(control, 'turn'));
          await rm(join(control, 'turn', marker));
          await otherWriter.replace(file, toBody('serial 2'), alwaysAllowed);
        }
        return isUnchanged;
      },
    );

    expect(checks).toBe(2);
    expect(isReplaced).toBe(false);
    expect(await readFile(file, 'utf8')).toBe('serial 2');
  });

  it('keeps what is there, and its turn free, when a write fails', async () => {
    await mkdir(join(file, 'in-the-way'), { recursive: true });
    const changes = new FolderChangeService(folder);

    await expect(changes.replace(file, toBody('text'), alwaysAllowed)).rejects.toThrow();

    expect(await readdir(file)).toEqual(['in-the-way']);
    expect(await readdir(control)).toEqual([]);
  });

  it('gives its turn back when the check fails', async () => {
    const changes = new FolderChangeService(folder);

    await expect(
      changes.replace(file, toBody('text'), () => Promise.reject(new Error('cannot check'))),
    ).rejects.toThrow('cannot check');

    expect(await readdir(control)).toEqual([]);
    expect(await changes.replace(file, toBody('text'), alwaysAllowed)).toBe(true);
  });

  it('clears what a dead writer had prepared', async () => {
    const abandoned = join(control, 'write-dead01');
    await mkdir(abandoned, { recursive: true });
    await mkdir(join(control, 'write-alive1'));
    const twoHoursAgo = new Date(Date.now() - 7_200_000);
    await utimes(abandoned, twoHoursAgo, twoHoursAgo);

    await new FolderChangeService(folder).replace(file, toBody('text'), alwaysAllowed);

    expect(await readdir(control)).toEqual(['write-alive1']);
  });
});
