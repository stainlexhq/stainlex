import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { IPublishManifest } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusEmergencyPublishJsonReport } from '../interfaces/i-status-emergency-publish-json-report.js';
import { AbandonedPage } from './status-without-admin.spec-support.js';

let page: AbandonedPage;
let publicSite: Server;
/** The files the public address answers for with an error. */
let brokenKeys: Set<string>;

/** Moves the page to a folder, and reads the JSON document. */
async function move(
  ...args: readonly string[]
): Promise<[ExitCode, IStatusEmergencyPublishJsonReport]> {
  const [exitCode, { stderr, stdout }] = await page.run(
    ...['publish', '--without-admin', '--to', './new', '--format', 'json', ...args],
  );
  expect(stderr).toBe('');
  return [exitCode, JSON.parse(stdout) as IStatusEmergencyPublishJsonReport];
}

/** Reads a published file as a web server over the folder does. */
async function readPublished(key: string): Promise<Buffer | null> {
  const path = join(page.folder, 'page', key);
  return readFile(path)
    .catch(() => readFile(join(path, 'index.html')))
    .catch(() => null);
}

beforeEach(async () => {
  brokenKeys = new Set();
  publicSite = createServer((request, response) => {
    const key = (request.url ?? '').slice(1);
    void readPublished(key).then((body) => {
      const isBroken = body === null || brokenKeys.has(key);
      response.writeHead(isBroken ? 404 : 200).end(isBroken ? '' : body);
    });
  });
  await new Promise<void>((resolve) => {
    publicSite.listen(0, '127.0.0.1', resolve);
  });
  const publicUrl = `http://127.0.0.1:${String((publicSite.address() as AddressInfo).port)}`;
  page = await AbandonedPage.open(publicUrl);
  await writeFile(
    join(page.folder, 'status.yml'),
    `publicUrl: ${publicUrl}\npublishTo: ./page\nadminUrl: 7\n`,
  );
});

afterEach(async () => {
  await new Promise((resolve) => publicSite.close(resolve));
  await page.close();
});

describe('stainlex status publish --without-admin (F50, task 1741)', () => {
  it('moves the page to a new store from its public address, with the changes the admin lacks', async () => {
    await page.runWithoutAdmin('incident', 'open', 'Card payments fail');
    const loadServerModule = vi.spyOn(await page.core.loadStatus(), 'loadServerModule');
    const before = await page.readFolder();
    const [exitCode, report] = await move();

    expect(exitCode).toBe(ExitCode.success);
    expect(report).toMatchObject({ missingKeys: [], diagnostics: [], plannedChanges: null });
    const moved = await page.readFolder('new');
    // An older model stays behind, and the marks of time differ.
    const listPages = (files: Map<string, string>): string[] =>
      [...files.keys()].filter((key) => !/^(live\.json|passes\/|site\/)/.test(key));
    expect(listPages(moved)).toEqual(listPages(before));
    expect([...moved.keys()].filter((key) => key.startsWith('emergency/'))).toHaveLength(1);
    expect((await page.readModel('new')).events).toEqual((await page.readModel()).events);
    expect(await page.readFolder()).toEqual(before);
    expect(loadServerModule).not.toHaveBeenCalled();

    // The new store takes the next change.
    const [nextCode] = await page.run(
      ...['incident', 'resolve', '--without-admin', '--store', './new'],
    );
    expect(nextCode).toBe(ExitCode.success);
    expect((await page.readModel('new')).events[0]?.state).toBe('resolved');
  });

  it('draws what it cannot copy, warns of an old page that is missing, and copies it the second time', async () => {
    const oldKey = 'history/2025-03';
    const manifestPath = join(page.folder, 'page', 'publish.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as IPublishManifest;
    const front = manifest.files['index.html'];
    // An old month, with the bytes of a page that is there.
    await writeFile(join(page.folder, 'page', 'old.txt'), '');
    manifest.files[oldKey] = { sha256: front?.sha256 ?? '', entityTag: 'any' };
    await writeFile(manifestPath, JSON.stringify(manifest));
    await rename(join(page.folder, 'page', 'index.html'), join(page.folder, 'index.html'));
    brokenKeys = new Set(['index.html']);
    const [exitCode, report] = await move();

    expect(exitCode).toBe(ExitCode.success);
    expect(report.missingKeys).toEqual([oldKey]);
    expect(report.diagnostics).toMatchObject([{ code: 'Status/OldPagesMissing' }]);
    expect((await page.readFolder('new')).get('index.html')).toContain('Acme');
  });

  it('writes nothing with --dry-run, and says what is missing without publicUrl and publishTo', async () => {
    const [exitCode, report] = await move('--dry-run');
    expect(exitCode).toBe(ExitCode.success);
    expect(report.plannedChanges?.writtenKeys).toContain('index.html');
    expect(await page.readFolder('new')).toEqual(new Map());

    await writeFile(join(page.folder, 'status.yml'), 'adminUrl: 7\n');
    const [refusedCode, { stderr }] = await page.run('publish', '--without-admin', '--to', './new');
    expect(refusedCode).toBe(ExitCode.usage);
    expect(stderr).toContain('publicUrl');
  });

  it('moves the page from its old store when the public address does not answer', async () => {
    // The connection broke after the change was on record: no reader sees it yet.
    await page.blockFolder('passes');
    const [openCode] = await page.runWithoutAdmin('incident', 'open', 'Card payments fail');
    await page.freeFolder('passes');
    expect(openCode).toBe(ExitCode.failed);
    brokenKeys = new Set(['publish.json']);
    const [exitCode, report] = await move();

    expect(exitCode).toBe(ExitCode.success);
    expect(report.diagnostics).toMatchObject([{ code: 'Status/OldPagesMissing' }]);
    expect(report.diagnostics[0]?.message).toContain(
      'was not checked whether readers have a newer',
    );
    expect((await page.readModel('new')).events).toMatchObject([{ name: 'Card payments fail' }]);
    const changeKeys = [...(await page.readFolder('new')).keys()].filter((key) =>
      key.startsWith('emergency/'),
    );
    expect(changeKeys).toHaveLength(1);
  });

  it('moves the page from its public address when the old store cannot be read, and says what is left behind', async () => {
    const { publicUrl } = page;
    await writeFile(
      join(page.folder, 'status.yml'),
      `publicUrl: ${publicUrl}\npublishTo: ./gone\n`,
    );
    const [exitCode, { stderr, stdout }] = await page.run(
      ...['publish', '--without-admin', '--to', './new'],
    );

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain(`files were copied from ${publicUrl}.`);
    expect(stderr).toContain('The old store ./gone could not be read');
    expect(stderr).toContain('were not taken along');
    expect(stderr).toContain('"stainlex status publish --without-admin --store ./gone"');
    expect((await page.readFolder('new')).get('index.html')).toContain('Acme');
  });

  it('fails with the next step when neither place gives the page, unless the new store has it', async () => {
    const toNew = ['publish', '--without-admin', '--to', './new'];
    await move();
    await rm(join(page.folder, 'page'), { recursive: true });
    const [secondCode, second] = await page.run(...toNew);
    expect(secondCode).toBe(ExitCode.success);
    expect(second.stderr).toContain('The old store ./page could not be read');

    await rm(join(page.folder, 'new'), { recursive: true });
    const [exitCode, { stderr, stdout }] = await page.run(...toNew);
    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    expect(stderr).toContain('stainlex status publish --to ./new --state');
    expect(await page.readFolder('new')).toEqual(new Map());
  });

  it('leaves the record of a drill in the new store', async () => {
    const [exitCode, report] = await move('--drill');
    expect(exitCode).toBe(ExitCode.success);
    expect(report.plannedChanges?.writtenKeys).toContain('index.html');
    expect([...(await page.readFolder('new')).keys()]).toEqual(['drill.json']);
  });
});
