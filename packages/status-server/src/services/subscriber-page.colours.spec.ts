import { writeBrandStyle } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readerAddress, SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';

let world: SubscriberWorld;

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

/** Sets the colour of the page as the settings do. */
async function setColour(accentColour: string): Promise<void> {
  await world.access.server.database.writeBatch([
    {
      sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.accentColour', ?1)",
      values: [accentColour],
    },
  ]);
}

/** @returns the pages to confirm, change and leave, one to ask for a link, and one that says no. */
async function openPages(): Promise<string[]> {
  const token = await world.subscribe(readerAddress);
  const paths = [`/confirm/${token}`, `/manage/${token}`, `/leave/${token}`, '/nothing-here'];
  const pages: string[] = [];
  for (const path of paths) pages.push(await (await world.send({ path })).text());
  return pages;
}

/** @returns the stylesheets of a page, in their order. */
function listStyles(html: string): string[] {
  return [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(([, path = '']) => path);
}

describe("the pages to confirm, change and leave in the team's colour (F50, task 1798)", () => {
  it('loads the colours of the public page after its own style, on every page', async () => {
    await setColour('#1F4FD6');

    for (const page of await openPages()) {
      const styles = listStyles(page);
      expect(styles).toHaveLength(2);
      expect(styles[1]).toBe('/brand/1f4fd6.css');
      const [, icon = ''] =
        /rel="icon" href="data:image\/svg\+xml;base64,([^"]+)"/.exec(page) ?? [];
      expect(atob(icon)).toContain('fill="#1f4fd6"');
    }
    const answer = await world.send({ path: '/brand/1f4fd6.css' });
    expect(answer.headers.get('Content-Type')).toBe('text/css; charset=utf-8');
    expect(await answer.text()).toBe(writeBrandStyle('#1f4fd6'));
  });

  it('is as it was approved without a colour, and with a text that is none', async () => {
    for (const page of await openPages()) expect(listStyles(page)).toHaveLength(1);
    await setColour('red;}');
    const page = await (await world.send({ path: '/nothing-here' })).text();
    expect(listStyles(page)).toHaveLength(1);
  });

  it('writes a style for a colour and for nothing else', async () => {
    for (const path of ['/brand/red.css', '/brand/1f4fd6.js', '/brand/1f4fd6;}.css']) {
      expect((await world.send({ path })).status).toBe(404);
    }
  });
});
