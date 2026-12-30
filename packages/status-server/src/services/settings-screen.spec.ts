import { createStatusModule, type PageFields } from '@stainlex/status';
import { PublishTargetFault } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ComponentScreens } from '../test-support/component-screens.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';
import { type SettingsChanges, SettingsForm } from '../test-support/settings-form.spec-support.js';

const png = Uint8Array.from([
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d],
  ...[0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0],
]);
const otherPng = Uint8Array.from([...png, 1]);
const icon = Uint8Array.from([0, 0, 1, 0, 1, 0, ...Array<number>(20).fill(7)]);
const svg = new TextEncoder().encode('<?xml version="1.0"?><svg onload="alert(1)"></svg>');
const owner = 'owner';
const hourMs = 60 * 60_000;

let screens: ComponentScreens;
let settings: SettingsForm;

beforeEach(async () => {
  screens = await ComponentScreens.open();
  settings = new SettingsForm(screens);
});

afterEach(async () => {
  await screens.close();
});

/** @returns a file as a browser sends it, with whatever name and type the sender likes. */
function createFile(bytes: Uint8Array<ArrayBuffer>, name = 'logo.png', type = 'image/png'): File {
  return new File([bytes], name, { type });
}

/** Fills in the form of an open page, and sends it as a browser without the script does. */
const submit = (html: string, changes: SettingsChanges): Promise<Response> =>
  settings.submit(html, changes);

/** Opens the screen, fills in its form and sends it. */
const save = (changes: SettingsChanges): Promise<Response> => settings.save(changes);

const readSettings = (): Promise<PageFields> => settings.readSettings();

/** @returns the keys of the images in the public store. */
async function listStoredKeys(): Promise<string[]> {
  return (await screens.access.publishTarget.list('assets/')).map(({ key }) => key);
}

/** @returns the page in the frame of an open screen. */
const openFrame = (html: string): Promise<Response> => settings.openFrame(html);

describe('the screen "Look and settings" (F50, task 1753)', () => {
  it('saves the name, the words, the links and the look, and logs it', async () => {
    const answer = await save({
      name: ' Tidewick ',
      headline: 'We are here day and night.',
      theme: 'auto',
      accentColour: '#3B2FB8',
      timeZone: 'Asia/Kolkata',
      linkLabel: 'Help',
      linkUrl: 'help@example.com',
    });

    expect(answer.headers.get('Location')).toBe('/settings?done=saved');
    const page = await screens.openScreen('/settings?done=saved', owner);
    expect(readWords(page)).toContain('Saved. It is on the page in about a minute.');
    expect(page).toContain('<html lang="en" data-theme="auto">');
    expect(await readSettings()).toEqual({
      name: 'Tidewick',
      headline: 'We are here day and night.',
      description: null,
      links: [{ label: 'Help', url: 'mailto:help@example.com' }],
      timeZone: 'Asia/Kolkata',
      theme: 'auto',
      accentColour: '#3b2fb8',
      logoKey: null,
      darkLogoKey: null,
      isNameInLogo: false,
      isPoweredByHidden: false,
      faviconKey: null,
      isHiddenFromSearch: false,
      linkedPagesTitle: null,
      customCss: null,
      customHeaderHtml: null,
      customFooterHtml: null,
    });
    const [change] = await screens.access.server.store.reader.readAll<{ detailJson: string }>({
      sql: 'SELECT detailJson FROM change ORDER BY rowid DESC LIMIT 1',
      values: [],
    });
    expect(change?.detailJson).toContain('Help mailto:help@example.com');
  });

  it('leaves the settings it does not know as they are', async () => {
    const { store } = screens.access.server;
    await screens.access.server.database.writeBatch([
      {
        sql: 'UPDATE page SET settingsJson = \'{"reminderHours":[3],"linkedPagesTitle":"Our suppliers"}\'',
        values: [],
      },
    ]);

    await save({ headline: 'Hello' });

    const [row] = await store.reader.readAll<{ settingsJson: string }>({
      sql: 'SELECT settingsJson FROM page',
      values: [],
    });
    expect(JSON.parse(row?.settingsJson ?? '')).toMatchObject({
      reminderHours: [3],
      linkedPagesTitle: 'Our suppliers',
      headline: 'Hello',
    });
  });

  it('refuses an accent colour that is hard to read, and says why', async () => {
    const dark = await save({ accentColour: '#1a1a80' });

    expect(dark.status).toBe(422);
    const page = await dark.text();
    expect(readWords(page)).toMatch(
      /#1a1a80 is hard to read on a dark page: its contrast is 1\.\d to 1, and links need 4\.5 to 1\. The nearest shade that works is #[\da-f]{6}\./,
    );
    expect(page).toContain('value="#1a1a80"');
    expect((await readSettings()).accentColour).toBeNull();

    const nearest = /shade that works is (#[\da-f]{6})/.exec(page)?.[1] ?? '';
    expect((await save({ accentColour: nearest })).status).toBe(303);
    expect((await save({ accentColour: '#1a1a80', theme: 'light' })).status).toBe(303);
    expect((await save({ accentColour: 'red;}' })).status).toBe(422);
  });

  it('refuses a pair that is hard to read and names the nearest that passes', async () => {
    const refused = await (await save({ accentColour: '#1a1a80' })).text();
    const nearest = /The nearest shade that works is (#[\da-f]{6})\./.exec(refused)?.[1] ?? '';
    expect(refused).toMatch(
      new RegExp(`<button [^>]*name="takeNearestColour"[^>]*>.*Use ${nearest}</`),
    );

    // One press takes it over and shows it. Nothing is on the page before Save.
    const taken = await submit(refused, { takeNearestColour: 'yes' });
    const page = await taken.text();
    expect(taken.status).toBe(200);
    expect(page).toContain(`value="${nearest}"`);
    expect(page).not.toContain('takeNearestColour');
    expect((await readSettings()).accentColour).toBeNull();
    expect((await submit(page, {})).status).toBe(303);
    expect((await readSettings()).accentColour).toBe(nearest);
  });

  it('takes no other colour for one that was typed since, and offers none for what is no colour', async () => {
    const refused = await (await save({ accentColour: '#1a1a80' })).text();
    const typed = await submit(refused, { accentColour: '#ffd400', takeNearestColour: 'yes' });
    expect(await typed.text()).toContain('name="accentColour" value="#ffd400"');

    const wrong = await (await save({ accentColour: 'red' })).text();
    expect(wrong).not.toContain('takeNearestColour');
  });

  it('hides the line "Powered by stainlex" when told so, in the preview first', async () => {
    const preview = await save({ isPoweredByHidden: 'on', showPreview: 'yes' });
    const page = await preview.text();
    expect(await (await openFrame(page)).text()).not.toContain('Powered by');
    expect((await submit(page, {})).status).toBe(303);

    expect((await readSettings()).isPoweredByHidden).toBe(true);
    await save({ isPoweredByHidden: null });
    expect((await readSettings()).isPoweredByHidden).toBe(false);
  });

  it('refuses an SVG by its bytes, whatever its name says', async () => {
    for (const field of ['logoFile', 'darkLogoFile', 'faviconFile']) {
      const answer = await save({ [field]: createFile(svg) });

      expect(answer.status).toBe(422);
      expect(readWords(await answer.text())).toContain(
        'An SVG can carry scripts, so it is not taken.',
      );
    }
    expect(await listStoredKeys()).toEqual([]);
  });

  it('refuses an image over 1 MB', async () => {
    const large = new Uint8Array(1024 * 1024 + 1);
    large.set(png);

    const answer = await save({ name: 'Tidewick', logoFile: createFile(large) });

    expect(answer.status).toBe(422);
    const page = await answer.text();
    expect(readWords(page)).toContain('This image has 1.1 MB, and 1 MB is the most.');
    expect(page).toContain('value="Tidewick"');
    expect(await listStoredKeys()).toEqual([]);
    expect((await save({ logoFile: createFile(large.subarray(0, 1024 * 1024)) })).status).toBe(303);
  });

  it('takes a body with images only from somebody who is signed in, and never more than three of them', async () => {
    const send = await screens.access.openAdmin();
    const form = new FormData();
    form.set('logoFile', createFile(new Uint8Array(300 * 1024)));
    const stranger = await send({ method: 'POST', path: '/settings', form });
    expect(stranger.status).toBe(413);
    expect(readWords(await stranger.text())).toContain('You are signed out by now');

    const flood = await save({ logoFile: createFile(new Uint8Array(4 * 1024 * 1024)) });
    expect(flood.status).toBe(413);
    expect(readWords(await flood.text())).toContain('An image can have 1 MB at most.');
  });

  it('shows the preview in a frame that cannot reach the admin', async () => {
    const answer = await save({
      name: 'Tidewick',
      logoFile: createFile(png),
      showPreview: 'yes',
    });

    expect(answer.status).toBe(200);
    const page = await answer.text();
    expect(page).toMatch(/<iframe [^>]*sandbox=""/);
    const frame = await openFrame(page);
    const policy = frame.headers.get('Content-Security-Policy')?.split('; ') ?? [];
    expect(policy).toContain('sandbox');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'self'");
    expect(frame.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
    const drawn = await frame.text();
    expect(drawn).toContain('<span class="status-name">Tidewick status</span>');
    expect(drawn).toContain('<base target="_blank">');
    expect(drawn).not.toContain('<script');
    const loaded = [...drawn.matchAll(/<(?:link|img|source)[^>]* (?:href|src|srcset)="([^"]*)"/g)];
    expect(loaded.length).toBeGreaterThan(2);
    for (const [, address] of loaded) {
      expect(address).toMatch(/^data:/);
    }
  });

  it('opens a preview only in the frame, for an owner, and at an address of its own making', async () => {
    const page = await screens.openScreen('/settings', owner);
    const path = /<iframe[^>]* src="([^"]+)"/.exec(page)?.[1] ?? '';

    expect((await screens.request(path, owner)).status).toBe(404);
    const asEditor = await screens.request(path, 'editor', { 'Sec-Fetch-Dest': 'iframe' });
    expect(asEditor.status).toBe(403);
    for (const key of ['x', btoa('{}'), btoa('null'), `${path.split('/').at(-1) ?? ''}x`]) {
      const answer = await screens.request(`/settings/preview/${key}`, owner, {
        'Sec-Fetch-Dest': 'iframe',
      });
      expect(answer.status).toBe(404);
      expect(answer.headers.get('X-Frame-Options')).toBe('DENY');
    }
  });

  it('changes nothing on the page before it is saved, and keeps the chosen image for the save', async () => {
    const before = await readSettings();

    const preview = await save({ name: 'Tidewick', logoFile: createFile(png), showPreview: 'yes' });

    expect(await readSettings()).toEqual(before);
    const [key = ''] = await listStoredKeys();
    expect(key).toMatch(/^assets\/[\da-f]{32}\.png$/);
    expect((await submit(await preview.text(), {})).status).toBe(303);
    expect(await readSettings()).toMatchObject({ name: 'Tidewick', logoKey: key });
  });

  it('says so when a chosen image is gone, and refuses a key that names something else', async () => {
    const preview = await save({ logoFile: createFile(png), showPreview: 'yes' });
    const [key = ''] = await listStoredKeys();
    await screens.access.publishTarget.delete(key);

    const answer = await submit(await preview.text(), {});

    expect(answer.status).toBe(422);
    expect(readWords(await answer.text())).toContain('gone. Choose it again.');
    for (const otherKey of ['publish.json', 'assets/../publish.json', `${key}.html`]) {
      expect((await save({ logoKey: otherKey })).status).toBe(400);
    }
  });

  it('stores a chosen image once more when it is saved, so that the sweep spares it', async () => {
    const preview = await save({ logoFile: createFile(png), showPreview: 'yes' });
    const { publishTarget } = screens.access;
    const [key = ''] = await listStoredKeys();
    const callsBefore = publishTarget.calls.length;

    expect((await submit(await preview.text(), {})).status).toBe(303);

    expect(publishTarget.calls.slice(callsBefore)).toContainEqual({ operation: 'write', key });
    expect(publishTarget.files.get(key)?.contentType).toBe('image/png');
  });

  it('keeps the form and the chosen image when the store is down at the save', async () => {
    const preview = await save({ name: 'Tidewick', logoFile: createFile(png), showPreview: 'yes' });
    const [key = ''] = await listStoredKeys();
    screens.access.publishTarget.fault = PublishTargetFault.refuseAll;

    const answer = await submit(await preview.text(), {});
    const page = await answer.text();

    expect(answer.status).toBe(422);
    expect(readWords(page)).toContain('The image could not be stored just now.');
    const { form } = readSentForm(page, 'name="linkUrl"');
    expect([form.get('name'), form.get('logoKey')]).toEqual(['Tidewick', key]);
    expect((await readSettings()).name).not.toBe('Tidewick');

    screens.access.publishTarget.fault = null;
    expect((await submit(page, {})).status).toBe(303);
    expect((await readSettings()).logoKey).toBe(key);
  });

  it('serves an image with our own name and type, whatever came with it', async () => {
    await save({ logoFile: createFile(png, 'x.html', 'text/html') });
    const { logoKey } = await readSettings();

    const answer = await screens.request(`/${logoKey ?? ''}`, owner);

    expect(answer.headers.get('Content-Type')).toBe('image/png');
    expect(answer.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(png);
    expect(await screens.access.publishTarget.readBytes(logoKey ?? '')).toEqual(png);
  });

  it("puts the team's own logo and name on every page of the admin, and never our mark", async () => {
    const send = await screens.access.openAdmin();
    const openAll = async (): Promise<string[]> => [
      await screens.openScreen('/components', owner),
      await screens.openScreen('/settings', 'editor'),
      await (await send({ path: '/sign-in' })).text(),
      await (await send({ path: '/nothing-here' })).text(),
    ];
    for (const page of await openAll()) {
      expect(page).toContain('<span class="status-name">Larkmoor status</span>');
      expect(page).not.toMatch(/<img|viewBox="217 241|stainlex\.dev/);
    }

    await save({ logoFile: createFile(png), darkLogoFile: createFile(otherPng) });

    const { darkLogoKey } = await readSettings();
    for (const page of await openAll()) {
      expect(page).toContain(`<img src="/${darkLogoKey ?? ''}" alt="" height="28"><span class`);
    }
  });

  it('shows the first letter of the name in the tab until there is an icon, and takes one only there', async () => {
    expect(await (await screens.request('/favicon.ico', owner)).text()).toContain('>L</text>');
    const wrong = await save({ logoFile: createFile(icon) });
    expect(readWords(await wrong.text())).toContain('An ICO file is only for the tab.');

    await save({ faviconFile: createFile(icon) });

    const answer = await screens.request('/favicon.ico', owner);
    expect(answer.headers.get('Content-Type')).toBe('image/x-icon');
    expect(await screens.openScreen('/components', owner)).toMatch(
      /<link rel="icon" href="\/assets\/[\da-f]{32}\.ico">/,
    );
  });

  it('hides the name beside a logo that shows it, and gives it back with the logo gone', async () => {
    expect(await screens.openScreen('/settings', owner)).not.toContain('name="isNameInLogo"');
    await save({ logoFile: createFile(png), isNameInLogo: 'on' });
    const send = await screens.access.openAdmin();
    const openAll = async (): Promise<string[]> => [
      await screens.openScreen('/components', owner),
      await (await send({ path: '/sign-in' })).text(),
      await (await send({ path: '/nothing-here' })).text(),
      await (await openFrame(await screens.openScreen('/settings', owner))).text(),
    ];
    for (const page of await openAll()) {
      expect(page).toMatch(/<img src="[^"]+" alt="Larkmoor status" height="28">/);
      expect(page).not.toContain('class="status-name"');
    }

    await save({ removeLogo: 'on' });

    expect((await readSettings()).isNameInLogo).toBe(false);
    for (const page of await openAll()) {
      expect(page).toContain('<span class="status-name">Larkmoor status</span>');
    }
  });

  it('takes an image away', async () => {
    await save({ logoFile: createFile(png) });

    await save({ removeLogo: 'on' });

    expect((await readSettings()).logoKey).toBeNull();
  });

  it('asks search engines to stay away when told so', async () => {
    await save({ isHiddenFromSearch: 'on' });

    expect((await readSettings()).isHiddenFromSearch).toBe(true);
    const { parts, publishTarget: target, server } = screens.access;
    const { store } = server;
    const settings = { pageId: 'page', publicUrl: 'https://status.example.com', generator: '1' };
    const pass = { store, target, settings, isEmergencyFile: null };
    await createStatusModule(parts).createPublishPass(pass).publish();
    expect((await target.read('index.html'))?.text).toContain(
      '<meta name="robots" content="noindex">',
    );
  });

  it('refuses a link that could run in the page, and gives an address its beginning', async () => {
    const wrong = await save({ linkLabel: 'Help', linkUrl: 'javascript:alert(1)' });
    expect(wrong.status).toBe(422);
    expect(readWords(await wrong.text())).toContain('is not an address a reader can open.');

    await save({ linkLabel: 'Site', linkUrl: 'example.com' });

    expect((await readSettings()).links).toEqual([{ label: 'Site', url: 'https://example.com' }]);
  });

  it('shows both versions, also when the preview was looked at in between', async () => {
    const open = await screens.openScreen('/settings', owner);
    const request = screens.asMember('editor');
    await screens.content.pageSettings.change(request, { name: 'Haverstock', headline: 'New' });

    const preview = await submit(open, { name: 'Tidewick', showPreview: 'yes' });
    const answer = await submit(await preview.text(), {});

    expect(answer.status).toBe(409);
    const page = await answer.text();
    expect(readWords(page)).toContain('The editor changed the page while you were looking at it.');
    const { form } = readSentForm(page, 'name="linkUrl"');
    expect(form.get('name')).toBe('Tidewick');
    expect(form.get('headline')).toBe('New');
    expect((await submit(page, {})).status).toBe(303);
    expect(await readSettings()).toMatchObject({ name: 'Tidewick', headline: 'New' });
  });

  it('shows no form an hour after the sign-in, and takes none', async () => {
    const open = await screens.openScreen('/settings', owner);
    screens.access.clock.advance(hourMs + 1000);

    const page = await screens.openScreen('/settings', owner);

    expect(readWords(page)).toContain('Sign in again to change anything here.');
    expect(page).not.toContain('name="linkUrl"');
    expect((await submit(open, { name: 'Tidewick' })).status).toBe(401);
  });

  it('keeps what was written over a sign-in, with the name and the logo on the page', async () => {
    await save({ logoFile: createFile(png) });
    const { logoKey } = await readSettings();
    const send = await screens.access.openAdmin();
    const form = new FormData();
    form.set('name', 'Tidewick Payments');
    const signedOut = await (await send({ method: 'POST', path: '/settings', form })).text();
    expect(readWords(signedOut)).toContain('Sign in to go on');
    expect(signedOut).toContain('name="name" value="Tidewick Payments"');

    screens.access.clock.advance(hourMs + 1000);
    const tooOld = await screens.send('/settings', form, owner);
    const missing = await screens.request('/nothing-here', owner);
    for (const page of [signedOut, await tooOld.text(), await missing.text()]) {
      expect(page).toContain(`<img src="/${logoKey ?? ''}" alt="" height="28">`);
      expect(page).toContain('<span class="status-name">Larkmoor status</span>');
    }
  });

  it('keeps the form when the store does not take an image', async () => {
    screens.access.publishTarget.write = (): Promise<never> =>
      Promise.reject(new Error('the key is wrong'));

    const answer = await save({ name: 'Tidewick', logoFile: createFile(png) });

    expect(answer.status).toBe(422);
    const page = await answer.text();
    expect(readWords(page)).toContain('The image could not be stored just now.');
    expect(page).toContain('value="Tidewick"');
    expect(page).not.toContain('the key is wrong');
  });

  it('writes what a person typed as text, never as markup', async () => {
    const answer = await save({ name: '"><b>x', headline: '<i>', showPreview: 'yes' });
    const page = await answer.text();

    expect(page).not.toMatch(/<b>x|<i>/);
    expect(await (await openFrame(page)).text()).not.toMatch(/<b>x|<i>/);
  });
});
