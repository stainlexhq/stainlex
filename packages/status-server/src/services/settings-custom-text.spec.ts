import { readFileSync } from 'node:fs';

import { ChangeTargetKind, createStatusModule, type IPublishOutcome } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { customStyleHelp } from '../constants/custom-style-help.constant.js';
import { ComponentScreens } from '../test-support/component-screens.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';
import { SettingsForm } from '../test-support/settings-form.spec-support.js';

const owner = 'owner';
const hourMs = 60 * 60_000;

/** The other brand of the approved mockups. */
const otherBrand = readFileSync(
  new URL(
    '../../../../wiki/07-implementation/phase-4/f50-status-page-mockups-v1/overrides.css',
    import.meta.url,
  ),
  'utf8',
);

let screens: ComponentScreens;
let settings: SettingsForm;

beforeEach(async () => {
  screens = await ComponentScreens.open();
  settings = new SettingsForm(screens);
});

afterEach(async () => {
  await screens.close();
});

/** Publishes the page, as the server does after a change. */
function publish(): Promise<IPublishOutcome> {
  const { parts, publishTarget: target, server } = screens.access;
  return createStatusModule(parts)
    .createPublishPass({
      store: server.store,
      target,
      settings: { pageId: 'page', publicUrl: 'https://status.example.com', generator: '1' },
    })
    .publish();
}

/** @returns the text of a file readers get. */
async function readPublic(key: string): Promise<string> {
  return (await screens.access.publishTarget.read(key))?.text ?? '';
}

/** @returns the key of the last stylesheet of the published front page. */
async function readLastStyleKey(): Promise<string> {
  const links = (await readPublic('index.html')).matchAll(
    /<link rel="stylesheet" href="\/([^"]+)">/g,
  );
  return [...links].at(-1)?.[1] ?? '';
}

/** @returns the last stylesheet of a page that holds its files itself. */
function readInlineStyle(html: string): string {
  const links = html.matchAll(/<link rel="stylesheet" href="data:text\/css;base64,([^"]+)">/g);
  return Buffer.from([...links].at(-1)?.[1] ?? '', 'base64').toString();
}

describe("the team's own CSS on the settings screen (F50, task 1781)", () => {
  it('publishes it as it was typed, and logs the old text', async () => {
    const first = '\n  .panel { color: red; }\n';
    await settings.save({ customCss: first.replaceAll('\n', '\r\n') });
    expect((await settings.readSettings()).customCss).toBe(first);
    await publish();
    const firstKey = await readLastStyleKey();
    expect(await readPublic(firstKey)).toBe(first);

    await settings.save({ customCss: otherBrand });
    await publish();

    const nextKey = await readLastStyleKey();
    expect(await readPublic(nextKey)).toBe(otherBrand);
    // Copies of the page that are still about load the old style, so it stays for its day.
    const manifest = JSON.parse(await readPublic('publish.json')) as object;
    expect(manifest).toMatchObject({ files: { [nextKey]: {} } });
    expect(manifest).toHaveProperty(['dropped', firstKey]);
    expect(await readPublic(firstKey)).toBe(first);
    const query = { targetKinds: [ChangeTargetKind.page], limit: 1 };
    const [change] = await screens.content.changeLog.list('page', query);
    expect(change?.replacedTexts).toContainEqual({ name: 'customCss', text: first });
  });

  it('keeps the admin unchanged by the page style', async () => {
    const open = async (): Promise<string[]> => {
      const pages = [
        await screens.openScreen('/components', owner),
        await (await (await screens.access.openAdmin())({ path: '/sign-in' })).text(),
      ];
      return pages.map((page) => /<head>.*<\/head>/s.exec(page)?.[0] ?? '');
    };
    const before = await open();

    await settings.save({ customCss: otherBrand });

    expect(await open()).toEqual(before);
    const page = await screens.openScreen('/settings', owner);
    expect(page.match(/<link rel="stylesheet"/g)).toHaveLength(
      before[0]?.match(/<link rel="stylesheet"/g)?.length ?? 0,
    );
    expect(page).not.toMatch(/<style|style=/);
  });

  it('lets only an owner change it', async () => {
    const open = await screens.openScreen('/settings', owner);
    for (const role of ['reader', 'editor']) {
      const [, formToken = ''] =
        / name="formToken" value="([^"]+)"/.exec(await screens.openScreen('/components', role)) ??
        [];
      const answer = await settings.submit(open, { customCss: '.panel {}', formToken }, role);
      expect(answer.status).toBe(403);
    }
    screens.access.clock.advance(hourMs + 1000);
    expect((await settings.submit(open, { customCss: '.panel {}' })).status).toBe(401);
    expect((await settings.readSettings()).customCss).toBeNull();
  });

  it('shows it in the preview before it is saved, and after', async () => {
    const preview = await (
      await settings.save({ customCss: otherBrand, showPreview: 'yes' })
    ).text();

    expect((await settings.readSettings()).customCss).toBeNull();
    expect(readInlineStyle(await (await settings.openFrame(preview)).text())).toBe(otherBrand);
    expect(readSentForm(preview, 'name="linkUrl"').form.get('customCss')).toBe(otherBrand);
    expect((await settings.submit(preview, {})).status).toBe(303);
    const saved = await screens.openScreen('/settings', owner);
    expect(readInlineStyle(await (await settings.openFrame(saved)).text())).toBe(otherBrand);
  });

  it('says so when the store does not keep the preview, and keeps the form', async () => {
    screens.access.publishTarget.write = (): Promise<never> =>
      Promise.reject(new Error('the key is wrong'));

    const page = await (await settings.save({ customCss: '.panel {}', showPreview: 'yes' })).text();

    expect(readWords(page)).toContain('The preview could not be made just now.');
    expect(page).not.toMatch(/<iframe|the key is wrong/);
    expect(readSentForm(page, 'name="linkUrl"').form.get('customCss')).toBe('.panel {}');
  });

  it('refuses what cannot be on the page with its place, and changes nothing of it', async () => {
    const css = '.panel {}\n.part { background: url(https://cdn.example.com/a.png); }';

    const answer = await settings.save({ customCss: css });

    expect(answer.status).toBe(422);
    const page = await answer.text();
    expect(readWords(page)).toContain(
      'Line 2, character 21: "https://cdn.example.com/a.png" is on another host, and the page loads nothing from there.',
    );
    expect(page).toMatch(/<details class="form-more" open><summary>.*Your own CSS/);
    expect(readSentForm(page, 'name="linkUrl"').form.get('customCss')).toBe(css);
    expect((await settings.readSettings()).customCss).toBeNull();

    const long = await settings.save({ customCss: 'a'.repeat(100 * 1024 + 1) });
    expect(readWords(await long.text())).toContain('This is longer than 100 KB. Shorten it.');
    // Whatever door it comes through.
    await expect(
      screens.content.pageSettings.change(screens.asMember(owner), { customCss: css }),
    ).rejects.toThrow('loads a file from another host');
  });

  it('shows an example that works when it is pasted, and only names the page has', async () => {
    const screen = await screens.openScreen('/settings', owner);
    expect(screen).toMatch(/<details class="form-more"><summary>/);
    expect(readWords(screen)).toContain('stainlex status publish --plain');
    expect((await settings.save({ customCss: customStyleHelp.example })).status).toBe(303);

    await publish();
    const page = await readPublic('index.html');
    const [ourKey = ''] = /assets\/[\da-f]{32}\.css/.exec(page) ?? [];
    const style = await readPublic(ourKey);
    for (const property of customStyleHelp.properties) {
      expect(style).toContain(`${property}: `);
    }
    for (const name of customStyleHelp.classes) {
      expect(style).toMatch(new RegExp(String.raw`\.${name}[\s,:>{]`));
    }
  });
});
