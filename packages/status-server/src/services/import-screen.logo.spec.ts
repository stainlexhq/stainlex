import { afterEach, describe, expect, it, vi } from 'vitest';

import { importRules } from '../constants/import-rules.constant.js';
import { statuspageLogo } from '../constants/statuspage-logo.constant.js';
import {
  createOtherPage,
  importForms,
  ImportScreens,
  statuspageStartPath,
} from '../test-support/import-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import {
  readRecordedAccount,
  standInKey,
} from '../test-support/statuspage-stand-in.spec-support.js';
import type * as pauseFile from './pause.function.js';

// Nobody waits for Statuspage here. The look whether a page is chosen comes again and again, so it takes a moment.
vi.mock('./pause.function.js', async (importOriginal) => {
  const { pause } = await importOriginal<typeof pauseFile>();
  return {
    pause: (durationMs: number, signal: AbortSignal): Promise<void> =>
      pause(durationMs === importRules.choiceLookMs ? 20 : 0, signal),
  };
});

let screens: ImportScreens;

afterEach(() => screens.close());

/** @returns the words after each mark on a screen, with the few before it. */
function listMarked(html: string): string[] {
  const words = readWords(html.replaceAll(statuspageLogo.toString(), '[mark]'));
  return [...words.matchAll(/(?:\S+ ){0,2}\[mark\]\s*\S+/gu)].map(([marked]) =>
    marked.replace(/\]\s*/u, ']'),
  );
}

describe('the mark of Statuspage (F50, task 1808)', () => {
  it('stands beside its name where a person starts, chooses, reads and looks over an import', async () => {
    const otherPages = [createOtherPage('Second')];
    screens = await ImportScreens.start({ ...readRecordedAccount(), otherPages });
    expect(listMarked(await screens.readHtml('/set-up'))).toEqual(['it from [mark]Statuspage']);
    const start = await screens.readHtml(statuspageStartPath);
    expect(listMarked(start)).toEqual(['Import from [mark]Statuspage']);
    expect(start).toContain('<title>Import from Statuspage |');

    await screens.readAccount();
    expect(listMarked(await screens.readHtml())).toEqual(['page? Your [mark]Statuspage']);
    const unchosen = await screens.post(importForms.choose, { page: '' });
    expect(listMarked(await unchosen.text())).toEqual(['page? Your [mark]Statuspage']);

    const readings: Array<Promise<string>> = [];
    screens.onRequest = (path): void => {
      if (path.includes('/components')) readings.push(screens.readHtml());
    };
    await screens.post(importForms.choose, { page: readRecordedAccount().page.id });
    await screens.finishWork();
    expect(listMarked((await readings[0]) ?? '')).toEqual(['page at [mark]Statuspage']);
    expect(listMarked(await screens.readHtml())).toEqual(['Larkmoor from [mark]Statuspage']);
  }, 60_000);

  it('stands where an import stopped and where one starts again, and on no other screen', async () => {
    screens = await ImportScreens.start();
    await screens.readAccount(standInKey);
    const { database } = screens.access.server;
    await database.writeBatch([
      {
        sql: "CREATE TRIGGER broken BEFORE INSERT ON incident BEGIN SELECT RAISE(ABORT, 'broken'); END",
        values: [],
      },
    ]);
    await screens.apply();
    expect(listMarked(await screens.readHtml())).toEqual([
      'import from [mark]Statuspage',
      'afresh from [mark]Statuspage',
    ]);

    await database.writeBatch([{ sql: 'DROP TRIGGER broken', values: [] }]);
    await screens.post(importForms.goOn);
    await screens.finishWork();
    const done = await screens.readHtml();
    expect(readWords(done)).toContain('Larkmoor is imported');
    expect(listMarked(done)).toEqual(['Import from [mark]Statuspage']);
    for (const path of ['/', '/components', '/settings', '/people']) {
      expect(listMarked(await screens.readHtml(path)), path).toEqual([]);
    }
  }, 60_000);
});
