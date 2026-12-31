import { afterEach, describe, expect, it } from 'vitest';

import { describeImportReport, describeImportResult } from './describe-import.function.js';
import { importForms, ImportScreens } from '../test-support/import-screens.spec-support.js';
import { createPeople, ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';

let closing: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(closing.map((close) => close()));
  closing = [];
});

/** @returns the recorded account with people about whom the one question is. */
function readAccountWithQuestion(): IStandInAccount {
  const account = readRecordedAccount();
  const old = createPeople(2, { created_at: '2023-05-01T10:00:00Z' });
  return { ...account, active: [...account.active, ...old] };
}

/** @returns a screen without what each session and each file has of its own. */
function maskScreen(html: string): string {
  return html
    .replaceAll(/(name="formToken" value=")[^"]*/g, '$1…')
    .replaceAll(/(nonce=")[^"]*/g, '$1…');
}

describe('an import knows its service (F50, task 1906)', () => {
  it('says word for word what it said before', async () => {
    const world = await ImportWorld.open(readAccountWithQuestion());
    closing.push(() => world.close());
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    if (report === null) throw new Error('There is no report.');
    expect({ ...report, importId: '' }).toMatchSnapshot('report');
    expect(describeImportReport(report)).toMatchSnapshot('report as text');

    const screens = await ImportScreens.start(readAccountWithQuestion());
    closing.push(() => screens.close());
    expect(maskScreen(await screens.readHtml())).toMatchSnapshot('start');
    expect(maskScreen(await screens.readHtml('/set-up'))).toMatchSnapshot('set-up');
    await screens.readAccount('wrongKey');
    expect(await screens.readText()).toMatchSnapshot('refused key');
    await screens.readAccount();
    expect(screens.statuspage.urls).toMatchSnapshot('addresses');
    expect(maskScreen(await screens.readHtml())).toMatchSnapshot('preview');
    await screens.post(importForms.apply, { oldSubscribers: 'keep' });
    await screens.finishWork();
    expect(maskScreen(await screens.readHtml())).toMatchSnapshot('result');
    const { result } = await screens.readStanding();
    if (result === null) throw new Error('There is no result.');
    expect(result).toMatchSnapshot('result row');
    expect(describeImportResult(result)).toMatchSnapshot('result as text');
  });
});
