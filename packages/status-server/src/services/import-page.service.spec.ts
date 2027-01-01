import { ChangeActorKind } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import type { IImportedPage } from '../interfaces/i-import-writing.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import { readRecordedAccount } from '../test-support/statuspage-stand-in.spec-support.js';

/** The host that has the images of the tests. */
const imageHost = 'images.example.com';

/** An image that is a text too, as the stand-in for the fetch needs it: how every WebP begins. */
const imageText = 'RIFF0000WEBPVP8 ';

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** Reads the recorded account with other settings of the page, and brings the page over. */
async function bringPage(fields: Partial<IStatuspagePage>): Promise<IImportedPage> {
  const account = readRecordedAccount();
  await world.close();
  world = await ImportWorld.open({ ...account, page: { ...account.page, ...fields } });
  world.images.rules.set(imageHost, (path) => {
    if (path === '/icon.svg') return { text: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' };
    return path === '/logo.png' ? { text: imageText } : { status: 404, text: imageText };
  });
  const { importId } = await world.read();
  return world.importer.pages.write(importId);
}

describe('ImportPageService (F50, task 1803)', () => {
  it('makes the page under its old id, with its words, links and zone', async () => {
    const { pageId, problems } = await bringPage({
      ...{ headline: ' All about our services <!-- x -->', page_description: 'What we run.<!--y' },
      ...{ url: 'www.example.com', support_url: 'help@example.com' },
      ...{ time_zone: 'Eastern Time (US & Canada)', hidden_from_search: true },
    });

    expect({ pageId, problems }).toEqual({ pageId: 'page00000001', problems: [] });
    expect(await world.contents.pageSettings.read(pageId)).toMatchObject({
      ...{ name: 'Larkmoor', timeZone: 'America/New_York', isHiddenFromSearch: true },
      ...{ headline: 'All about our services', description: 'What we run.' },
      links: [
        { label: 'Website', url: 'https://www.example.com' },
        { label: 'Support', url: 'mailto:help@example.com' },
      ],
    });
  });

  it('takes the link colour as the one colour, and names the eleven it leaves', async () => {
    const { pageId } = await bringPage({ css_link_color: 'FFF00A' });
    const { importId } = await world.read();
    const report = await world.importer.previews.createReport(importId);

    // On a light page nobody could read it. It is taken all the same, and links get a shade of their own.
    expect(await world.contents.pageSettings.read(pageId)).toMatchObject({
      accentColour: '#fff00a',
    });
    const left = report?.lines.find(({ subject }) => subject === ImportSubject.otherColours);
    expect(left).toMatchObject({ outcome: ImportOutcome.left, count: 11 });
    for (const name of ['background', 'light text', 'orange', 'borders', 'days without data']) {
      expect(left?.text).toContain(name);
    }
  });

  it('keeps the images it can, and names the others with the reason', async () => {
    const image = readRecordedAccount().page.favicon_logo;
    const { pageId, problems } = await bringPage({
      transactional_logo: { ...image, original_url: `https://${imageHost}/logo.png` },
      favicon_logo: { ...image, url: `https://${imageHost}/icon.svg` },
      hero_cover: { ...image, original_url: `https://${imageHost}/cover.png` },
    });

    const { faviconKey, logoKey } = await world.contents.pageSettings.read(pageId);
    expect(logoKey).toMatch(/^assets\/[\da-f]{32}\.webp$/);
    expect(await world.access.publishTarget.readBytes(logoKey ?? '')).not.toBeNull();
    expect(faviconKey).toBeNull();
    expect(problems).toHaveLength(1);
    expect(problems[0]?.name).toBe("Icon in the browser's tab");
    expect(problems[0]?.text).toContain('SVG');
    expect(world.images.requests.map(({ address }) => address)).toEqual([
      ...[`https://${imageHost}/logo.png`, `https://${imageHost}/icon.svg`],
    ]);
  });

  it('writes to the page that is there, and changes nothing that was set on it', async () => {
    const { importId } = await world.read();
    const { pageId } = await world.importer.pages.write(importId);
    const actor = { kind: ChangeActorKind.member, id: 'anna' };
    await world.contents.pageSettings.change(
      { seenRevision: null, change: { id: 'here', pageId, actor } },
      { headline: 'Typed here', timeZone: 'Europe/London' },
    );

    const again = await world.importer.pages.write(importId);

    expect(again).toEqual({
      pageId,
      problems: [{ name: 'Time zone', text: 'It was set here, so it stays as it is.' }],
    });
    expect(await world.contents.pageSettings.read(pageId)).toMatchObject({
      ...{ headline: 'Typed here', timeZone: 'Europe/London' },
    });
  });

  it('keeps its own zone when nobody knows the name, and names a link that no reader could open', async () => {
    const { pageId, problems } = await bringPage({
      ...{ time_zone: 'Nowhere (Somewhere)', url: 'javascript:alert(1)' },
    });

    expect(await world.contents.pageSettings.read(pageId)).toMatchObject({
      ...{ timeZone: 'UTC', links: [] },
    });
    expect(problems.map(({ name }) => name)).toEqual(['Website']);
  });

  it('leaves out a text that the settings here would not take, and names it', async () => {
    const { pageId, problems } = await bringPage({
      ...{ page_description: 'x'.repeat(5_000), headline: 'y'.repeat(256) },
    });

    expect(await world.contents.pageSettings.read(pageId)).toMatchObject({
      ...{ headline: null, description: null },
    });
    expect(problems).toEqual([
      {
        name: 'Headline',
        text: 'It has 256 characters, and 255 is the most. Add a shorter one in the settings.',
      },
      {
        name: 'Description',
        text: 'It has 5,000 characters, and 1,000 is the most. Add a shorter one in the settings.',
      },
    ]);
  });

  it('refuses a page that only some people may read, and writes nothing', async () => {
    await expect(bringPage({ ip_restrictions: '192.0.2.0/24' })).rejects.toMatchObject({
      code: 'importRefused',
    });

    const pages = await world.access.server.store.reader.readAll<object>({
      ...{ sql: 'SELECT id FROM page', values: [] },
    });
    expect(pages).toEqual([]);
  });
});
