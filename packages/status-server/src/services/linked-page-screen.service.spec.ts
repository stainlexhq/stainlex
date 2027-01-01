import { type ILinkedPage, LinkedPageState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { LinkedPageWorld } from '../test-support/linked-page-world.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';

const { list, one: words } = linkedPageWords;
const { refusals } = linkedPageWords.found;

/** The beginning of a PNG, by which its kind is told. */
const pngBytes = Uint8Array.from([
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d],
  ...[0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0],
]);

const saveMarker = 'name="address"';
const removeMarker = 'value="remove"';

let world: LinkedPageWorld;

beforeEach(async () => {
  world = await LinkedPageWorld.open({
    reportFailure: (line) => void world.logLines.push(line),
  });
  await world.addPages(2);
});

afterEach(async () => {
  vi.useRealTimers();
  const { logLines } = world;
  await world.screens.close();
  expect(logLines).toEqual([]);
});

/** @returns the first line of the list, and the address of its screen. */
async function findFirst(): Promise<{ readonly line: ILinkedPage; readonly path: string }> {
  const [line] = await world.listPages();
  if (line === undefined) throw new Error('the list is empty');
  return { line, path: `/status-hub/${line.id}` };
}

/** Fills in the form of an open screen, and sends it as a browser without the script does. */
function submit(
  html: string,
  changes: Readonly<Record<string, string | File | null>>,
  marker = saveMarker,
): Promise<Response> {
  const sent = readSentForm(html, marker);
  const form = new FormData();
  for (const [name, value] of sent.form) form.append(name, value);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) form.delete(name);
    else form.set(name, value);
  }
  return world.screens.send(sent.path, form);
}

/** Reads the list once, a minute after the last time. */
async function tick(): Promise<void> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  await world.tick();
  vi.useRealTimers();
}

/** @returns what a person reads of a screen. */
function readMain(html: string): string {
  return readWords(html.slice(html.indexOf('<main')));
}

describe('one page of the status hub (F50, task 1858)', () => {
  it('shows a logo from our own store and never from the other page', async () => {
    const { path } = await findFirst();
    const { publishTarget } = world.screens.access;
    const html = await world.screens.openScreen(path);
    const logoFile = new File([pngBytes], 'x.html', { type: 'text/html' });

    const saved = await world.screens.follow(await submit(html, { logoFile }));

    const { line } = await findFirst();
    expect(line.logoKey).toMatch(/^assets\/[\da-f]{32}\.png$/);
    expect(publishTarget.files.has(line.logoKey ?? '')).toBe(true);
    const images = [...saved.matchAll(/<img[^>]* src="([^"]*)"/g)].map(([, src]) => src);
    expect(images).toEqual([`/${line.logoKey ?? ''}`]);
    expect((await world.screens.request(images[0] ?? '')).headers.get('Content-Type')).toBe(
      'image/png',
    );
    expect(world.guardedFetch.requests).toEqual([]);

    await submit(saved, { removeLogo: 'on' });
    expect((await findFirst()).line.logoKey).toBeNull();
  });

  it('refuses a file that is no image, and keeps what was typed', async () => {
    const { path } = await findFirst();
    const html = await world.screens.openScreen(path);
    const logoFile = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.png');

    const answer = await submit(html, { logoFile, name: 'Typed' });
    const again = await answer.text();

    expect(answer.status).toBe(422);
    expect(readMain(again)).toContain('An SVG can carry scripts');
    expect(again).toContain('name="name" value="Typed"');
    expect((await findFirst()).line.name).toBe('Vendor 0');
  });

  it('forgets what was read when the address changes', async () => {
    await tick();
    const { path } = await findFirst();
    const html = await world.screens.openScreen(path);
    expect(readMain(html)).toMatch(/What we read State Operational, since \d\d:\d\d Last read \d/);

    const renamed = await world.screens.follow(await submit(html, { name: 'Other name' }));
    expect((await world.findRead('Other name'))?.state).toBe(LinkedPageState.operational);

    const moved = await world.screens.follow(
      await submit(renamed, { address: 'New.example.com/history' }),
    );
    expect((await findFirst()).line.url).toBe('https://new.example.com');
    expect(await world.findRead('Other name')).toBeUndefined();
    expect(readMain(moved)).toContain(list.notReadYet);
  });

  it('refuses an address of our own, of another line, and one that is none', async () => {
    const { path, line } = await findFirst();
    const html = await world.screens.openScreen(path);
    const reasons = new Map([
      ['https://status.example.com', refusals.thisPage],
      ['admin.example.com/people', refusals.admin],
      ['vendor1.example.com', refusals.taken],
      ['http://10.0.0.1', refusals.unusable],
      ['', refusals.unusable],
    ]);

    for (const [address, reason] of reasons) {
      const answer = await submit(html, { address });
      expect(answer.status).toBe(422);
      expect(readMain(await answer.text())).toContain(reason);
    }
    expect((await findFirst()).line).toEqual(line);
  });

  it('turns a page into a link without a state and back', async () => {
    await tick();
    const { path } = await findFirst();
    const html = await world.screens.openScreen(path);

    const link = await world.screens.follow(await submit(html, { isRead: null }));
    expect((await findFirst()).line.isRead).toBe(false);
    expect(readMain(link)).toContain(words.notRead);
    expect(readMain(link)).toContain(list.linkOnly);

    const back = await world.screens.follow(await submit(link, { isRead: 'on' }));
    expect((await findFirst()).line.isRead).toBe(true);
    expect(readMain(back)).toContain('Operational');
  });

  it('asks once before it removes a line', async () => {
    const { path } = await findFirst();
    const html = await world.screens.openScreen(path);
    const [, question = ''] = /<details class="confirm">(.*?)<\/details>/s.exec(html) ?? [];
    expect(readWords(question)).toContain('Remove Vendor 0?');

    const after = await world.screens.follow(await submit(html, {}, removeMarker));

    expect(readMain(after)).toContain(words.removedText);
    expect((await world.listPages()).map(({ name }) => name)).toEqual(['Vendor 1']);
    expect((await world.screens.request(path)).status).toBe(404);
  });

  it('shows both versions when somebody else was faster', async () => {
    const { path, line } = await findFirst();
    const { content } = world.screens;
    const html = await world.screens.openScreen(path);
    await content.linkedPages.change(world.screens.asMember('owner'), line.id, {
      groupName: 'Theirs',
    });

    const answer = await submit(html, { name: 'Mine' });
    const text = await answer.text();

    expect(answer.status).toBe(409);
    expect(text).toContain('name="name" value="Mine"');
    expect(text).toContain('name="group" value="Theirs"');
    await world.screens.follow(await submit(text, {}));
    expect((await findFirst()).line).toMatchObject({ name: 'Mine', groupName: 'Theirs' });
  });

  it('shows a viewer what is saved and no form', async () => {
    const { path } = await findFirst();
    const html = await world.screens.openScreen(path, MemberRole.viewer);

    expect(readMain(html)).toContain('https://vendor0.example.com');
    expect(html.slice(html.indexOf('<main'))).not.toContain('<form');
    const form = new FormData();
    form.set('action', 'remove');
    expect((await world.screens.send(path, form, MemberRole.viewer)).status).toBe(403);
  });
});
