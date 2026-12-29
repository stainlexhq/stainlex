import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replaceFileAtRevision, toFileRevision } from './conditional-file-write.function.js';

/** What other processes do just before the next rename of a claimed text over the file. */
const renameHook = vi.hoisted((): { before: (() => void) | null } => ({ before: null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof fsPromises>();
  return {
    ...original,
    rename: async (from: string, to: string): Promise<void> => {
      if (to.endsWith('.json')) {
        const { before } = renameHook;
        renameHook.before = null;
        before?.();
      }
      await original.rename(from, to);
    },
  };
});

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
    writeFileSync(join(claim, toFileRevision('one, dead')), 'one, dead');
    const outcome = await replaceFileAtRevision(path, 'one, mine', toFileRevision('one'));
    expect(outcome.isConflict).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('one, dead');
    const again = await replaceFileAtRevision(path, 'one, dead, mine', toFileRevision('one, dead'));
    expect(again.isWritten).toBe(true);
    expect(readdirSync(join(directory, 'days'))).toEqual(['a.json']);
  });

  it('puts no late writer’s text over a newer one when a third process finishes the first one’s write', async () => {
    await replaceFileAtRevision(path, 'one', null);
    const claim = `${path}.${toFileRevision('one')}.claim`;
    const claimText = (text: string): void => {
      mkdirSync(claim);
      writeFileSync(join(claim, toFileRevision(text)), text);
    };
    claimText('one, first');
    // The third process has seen the first one's claim and is about to rename it, when the first finishes on its own
    // and a late writer, which also read `one`, makes a claim of the same name.
    renameHook.before = (): void => {
      renameSync(join(claim, toFileRevision('one, first')), path);
      rmSync(claim, { recursive: true });
      claimText('one, late');
    };
    const third = await replaceFileAtRevision(path, 'one, third', toFileRevision('one'));
    expect(third.isConflict).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('one, first');
  });

  it.each([3, 5])(
    'loses no write of %i writers at once',
    async (writers) => {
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
      const marks = ['a', 'b', 'c', 'd', 'e']
        .slice(0, writers)
        .map((writer) => Array.from({ length: 3 }, (_, index) => `${writer}${index};`));
      await Promise.all(
        marks.map(async (own) => {
          for (const mark of own) {
            await write(mark);
          }
        }),
      );
      expect(readFileSync(path, 'utf8').match(/;/gu)).toHaveLength(writers * 3);
    },
    60_000,
  );

  it('answers a problem, never a conflict, when the folder cannot be made', async () => {
    writeFileSync(join(directory, 'days'), 'a file');
    expect(await replaceFileAtRevision(path, 'one', null)).toMatchObject({
      isWritten: false,
      isConflict: false,
    });
  });
});
