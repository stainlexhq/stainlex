import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { replaceFileAtRevision, toFileRevision } from './conditional-file-write.function.js';

let directory: string;
let path: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'monitor-conditional-write-'));
  path = join(directory, 'days', 'a.json');
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('replaceFileAtRevision (F50 task 1708)', () => {
  it('creates a missing file, replaces the revision read and refuses an older one', async () => {
    const created = await replaceFileAtRevision(path, 'one', null);
    expect(created).toMatchObject({ isWritten: true, revision: toFileRevision('one') });
    expect((await replaceFileAtRevision(path, 'two', null)).isConflict).toBe(true);
    expect((await replaceFileAtRevision(path, 'two', toFileRevision('one'))).isWritten).toBe(true);
    expect((await replaceFileAtRevision(path, 'three', toFileRevision('one'))).isConflict).toBe(
      true,
    );
    expect(readFileSync(path, 'utf8')).toBe('two');
    expect(readdirSync(join(directory, 'days'))).toEqual(['a.json']);
  });

  it('finishes the write of a process that died before its text was in place', async () => {
    await replaceFileAtRevision(path, 'one', null);
    const claim = `${path}.${toFileRevision('one')}.claim`;
    mkdirSync(claim);
    writeFileSync(join(claim, 'next'), 'one, dead');
    const outcome = await replaceFileAtRevision(path, 'one, mine', toFileRevision('one'));
    expect(outcome.isConflict).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('one, dead');
    const again = await replaceFileAtRevision(path, 'one, dead, mine', toFileRevision('one, dead'));
    expect(again.isWritten).toBe(true);
    expect(readdirSync(join(directory, 'days'))).toEqual(['a.json']);
  });

  it('loses no write of three writers at once', async () => {
    const write = async (mark: string): Promise<void> => {
      let outcome;
      do {
        let text: string | null = null;
        try {
          text = readFileSync(path, 'utf8');
        } catch {
          // The first writer has not made it yet.
        }
        if (text?.includes(mark) === true) {
          return;
        }
        const revision = text === null ? null : toFileRevision(text);
        outcome = await replaceFileAtRevision(path, `${text ?? ''}${mark}`, revision);
      } while (!outcome.isWritten);
    };
    const marks = ['a', 'b', 'c'].map((writer) =>
      Array.from({ length: 10 }, (_, index) => `${writer}${index};`),
    );
    await Promise.all(
      marks.map(async (own) => {
        for (const mark of own) {
          await write(mark);
        }
      }),
    );
    expect(readFileSync(path, 'utf8').match(/;/gu)).toHaveLength(30);
  }, 60_000);

  it('answers a problem, never a conflict, when the folder cannot be made', async () => {
    writeFileSync(join(directory, 'days'), 'a file');
    expect(await replaceFileAtRevision(path, 'one', null)).toMatchObject({
      isWritten: false,
      isConflict: false,
    });
  });
});
