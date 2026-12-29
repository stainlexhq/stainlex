import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { describePublishTargetContract } from '@stainlex/status/test-support/publish-target-contract';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildLambdaRuntime } from '../../../monitor-runners/tools/bundle-monitor-runtimes.mjs';
import { PublishKeyInvalidException } from '../exceptions/publish-key-invalid.exception.js';
import { FolderPublishTarget } from './folder.publish-target.js';

const options = { contentType: 'text/html; charset=utf-8', cacheControl: 'no-store' };
const removal = { recursive: true, force: true, maxRetries: 10, retryDelay: 50 };

/** @returns the text as a body. */
function toBody(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describePublishTargetContract('a folder', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'publish-folder-'));
  return {
    // The folder itself is not there yet: the first write makes it.
    openWriter: (): FolderPublishTarget => new FolderPublishTarget(join(directory, 'page')),
    close: (): Promise<void> => rm(directory, removal),
  };
});

describe('FolderPublishTarget (F50, task 1731)', () => {
  let directory: string;
  let folder: string;
  let target: FolderPublishTarget;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'publish-folder-'));
    folder = join(directory, 'page');
    target = new FolderPublishTarget(folder);
  });

  afterEach(async () => {
    await rm(directory, removal);
  });

  it('writes a page as a folder with an index, and a file under its own name', async () => {
    await target.write('incidents/k3j9x2m1q8zp', toBody('page'), options);
    await target.write('index.html', toBody('front'), options);

    const pagePath = join(folder, 'incidents', 'k3j9x2m1q8zp', 'index.html');
    expect(await readFile(pagePath, 'utf8')).toBe('page');
    expect(await readFile(join(folder, 'index.html'), 'utf8')).toBe('front');
  });

  it('leaves no empty folder where a page was', async () => {
    await target.write('incidents/k3j9x2m1q8zp', toBody('page'), options);
    await target.delete('incidents/k3j9x2m1q8zp');

    expect(existsSync(join(folder, 'incidents'))).toBe(false);
    expect(existsSync(folder)).toBe(true);
  });

  it('replaces a file whole, never half', async () => {
    const texts = ['a', 'b'].map((letter) => letter.repeat(2_000_000));
    await target.write('index.html', toBody(texts[0] ?? ''), options);
    const writing = new AbortController();
    const writes = (async (): Promise<void> => {
      for (let round = 1; round <= 20; round += 1) {
        await target.write('index.html', toBody(texts[round % 2] ?? ''), options);
      }
    })().finally(() => {
      writing.abort();
    });

    // The plain reads of a web server, which knows nothing of the target; -1 is a text that is neither.
    const seen = new Set<number>();
    while (!writing.signal.aborted) {
      seen.add(texts.indexOf(await readFile(join(folder, 'index.html'), 'utf8')));
    }
    await writes;

    expect([...seen].sort()).toEqual([0, 1]);
  });

  it.each([
    '../secret.json',
    'a/../../secret.json',
    '..',
    '.',
    '',
    '/etc/secret.json',
    'C:/secret.json',
    'C:secret.json',
    '\\\\server\\share\\secret.json',
    '..\\secret.json',
    'a//b.json',
    'a/',
    './a.json',
    '.stainlex-publish/turn',
    '.htaccess',
    'a.json:stream',
    'a.json.',
    'a.json ',
    'a.json\n',
    'a\0.json',
    '%2e%2e/secret.json',
    'nul',
    'CON.json',
    'history/index.html',
    'a.b/c.json',
  ])('refuses the key %j in a read, a write and a delete', async (key) => {
    await writeFile(join(directory, 'secret.json'), 'secret');

    await expect(target.read(key)).rejects.toThrow(PublishKeyInvalidException);
    await expect(target.write(key, toBody('text'), options)).rejects.toThrow(
      PublishKeyInvalidException,
    );
    await expect(target.delete(key)).rejects.toThrow(PublishKeyInvalidException);

    expect(await readdir(directory)).toEqual(['secret.json']);
    expect(await readFile(join(directory, 'secret.json'), 'utf8')).toBe('secret');
  });

  it('lists nothing outside the folder', async () => {
    await writeFile(join(directory, 'secret.json'), 'secret');
    await target.write('live.json', toBody('text'), options);
    await symlink(directory, join(folder, 'linked'), 'junction');

    for (const prefix of ['../', '..', '/', 'linked/', '.stainlex-publish/']) {
      expect(await target.list(prefix)).toEqual([]);
    }
    expect((await target.list('')).map(({ key }) => key)).toEqual(['live.json']);
  });

  it('leaves out files that no key can name', async () => {
    await target.write('live.json', toBody('text'), options);
    await writeFile(join(folder, '.htaccess'), 'text');
    await writeFile(join(folder, 'LICENSE'), 'text');
    await mkdir(join(folder, '.well-known'));
    await writeFile(join(folder, '.well-known', 'security.txt'), 'text');

    expect((await target.list('')).map(({ key }) => key)).toEqual(['live.json']);
  });

  it('gives a changed file another tag, whatever its time says', async () => {
    const entityTag = await target.write('live.json', toBody('ours'), options);
    const [listed] = await target.list('');
    const listedAt = listed?.modifiedAt ?? new Date(0);
    await writeFile(join(folder, 'live.json'), 'them');
    await utimes(join(folder, 'live.json'), listedAt, listedAt);

    expect((await target.list(''))[0]?.entityTag).not.toBe(entityTag);
  });

  it('says when a file was written', async () => {
    await target.write('live.json', toBody('text'), options);
    const writtenAt = new Date('2026-12-01T10:00:00.000Z');
    await utimes(join(folder, 'live.json'), writtenAt, writtenAt);

    expect((await target.list(''))[0]?.modifiedAt).toEqual(writtenAt);
  });

  it('loses no update between processes', async () => {
    const script = join(directory, 'folder-counter.mjs');
    const entry = fileURLToPath(new URL('../fixtures/folder-counter.entry.ts', import.meta.url));
    await buildLambdaRuntime(entry, script);
    await target.write('publish.json', toBody('0'), options);

    await Promise.all(
      Array.from({ length: 3 }, () =>
        promisify(execFile)(process.execPath, [script, folder, '25']),
      ),
    );

    expect((await target.read('publish.json'))?.text).toBe('75');
    expect(await readdir(join(folder, '.stainlex-publish'))).toEqual([]);
  });
});
