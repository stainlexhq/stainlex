#!/usr/bin/env node
// Prepares the walk with a keyboard and a screen reader (F50, task 1776): a status page and its admin on this machine, with
// everything on them that the list of the walk goes through. Whoever sits beside the walker runs it, not the walker.
// The list is in wiki/07-implementation/phase-4/f50-accessibility-proof-v1.md.
//
// It works through the built command line, in a new folder below the system's temporary one, and deletes that at the end.
// It has two stages. Press Enter to go from the first to the second, and again to end:
//
//   1. a page that was set up, with three components, a check of the monitor, and a change that did not fit on the log;
//   2. the same page after a backup was put back, which only an owner may open again.
//
// Usage, after `pnpm build`: node tools/prepare-status-walk.mjs

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const commandLine = resolve(fileURLToPath(import.meta.url), '../../apps/cli/dist/main.js');
// The two addresses of `status init --store ./page`.
const admin = 'http://localhost:8480';
const page = 'http://localhost:8490';
const walker = 'walker@example.com';

const folder = mkdtempSync(join(tmpdir(), 'stainlex-walk-'));
const pageFolder = join(folder, 'page');
const children = new Set();

/** Starts a command of stainlex in the folder. */
function start(...args) {
  const child = spawn(process.execPath, [commandLine, ...args], {
    cwd: folder,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}

/** Runs a command to its end. @returns what it printed. */
async function run(...args) {
  const child = start(...args);
  let printed = '';
  child.stdout.on('data', (chunk) => (printed += chunk));
  const [exitCode] = await once(child, 'close');
  if (exitCode !== 0) throw new Error(`stainlex ${args.join(' ')} ended with ${String(exitCode)}.`);
  return printed;
}

/** Waits until something is there. */
async function waitFor(what, isThere) {
  for (let tries = 0; tries < 240; tries++) {
    if (await isThere()) return;
    await sleep(500);
  }
  throw new Error(`Waited two minutes for ${what}.`);
}

const answers = (address) =>
  fetch(address).then(
    ({ ok }) => ok,
    () => false,
  );

/** Serves the folder of the page as a web server does: `/history` is a file without an ending. */
const site = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', page).pathname).slice(1);
  const types = {
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
  };
  const isInside = resolve(pageFolder, path).startsWith(pageFolder);
  try {
    if (!isInside) throw new Error('outside the page');
    const type = types[extname(path)] ?? 'text/html; charset=utf-8';
    const content = readFileSync(resolve(pageFolder, path || 'index.html'));
    response.writeHead(200, { 'Content-Type': type }).end(content);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end('Not found');
  }
});

async function startServer() {
  const server = start('status', 'serve', '--state', './status.sqlite', '--admin-port', '8480');
  server.stdout.resume();
  await waitFor('the admin', () => answers(`${admin}/healthz`));
  return server;
}

/** @returns a new link for the owner; it works once, for 15 minutes. */
const makeLink = async (email) =>
  (await run('status', 'sign-in-link', '--email', email, '--state', './status.sqlite'))
    .trim()
    .split('\n')
    .at(-1);

/** Signs in and sends the form of the set-up, as a browser does. */
async function setUp() {
  const link = await makeLink(walker);
  const signedIn = await fetch(link, {
    method: 'POST',
    headers: { Origin: admin },
    redirect: 'manual',
  });
  const cookie = signedIn.headers
    .getSetCookie()
    .map((one) => one.split(';')[0])
    .join('; ');
  const form = await (await fetch(`${admin}/set-up`, { headers: { Cookie: cookie } })).text();
  const readField = (name) =>
    new RegExp(`name="${name}" value="([^"]*)"`, 'u').exec(form)?.[1] ?? '';
  const sent = await fetch(`${admin}/set-up`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: admin },
    body: new URLSearchParams({
      formToken: readField('formToken'),
      pageId: readField('pageId'),
      name: 'Larkmoor',
      components: 'Website\nPayments API\nWebhooks',
      timeZone: 'UTC',
    }),
    redirect: 'manual',
  });
  if (sent.status !== 303) throw new Error(`The set-up answered ${String(sent.status)}.`);
}

/** Puts a change on record that was made without the admin and is about an incident that is not there. */
function plantConflict() {
  const { page: published } = JSON.parse(
    readFileSync(join(pageFolder, 'api/v2/summary.json'), 'utf8'),
  );
  const id = 'walkconflict';
  const file = {
    ...{ schemaVersion: 1, id, at: new Date().toISOString(), generator: 'the walk' },
    ...{ pageId: published.id, incidentId: 'notherenothe', action: 'addUpdate' },
    fields: { message: 'The bank has answered. We are testing.' },
  };
  mkdirSync(join(pageFolder, 'emergency'), { recursive: true });
  writeFileSync(join(pageFolder, 'emergency', `${id}.json`), JSON.stringify(file));
}

async function stop(child) {
  const ended = once(child, 'exit');
  child.kill();
  await ended;
}

const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  site.listen(8490, '127.0.0.1');
  await once(site, 'listening');
  await run('status', 'init', '--store', './page');
  mkdirSync(join(folder, 'history'));
  const settings = readFileSync(join(folder, 'status.yml'), 'utf8').replace(
    /^trustedProxies:.*$/mu,
    'trustedProxies: 0',
  );
  writeFileSync(
    join(folder, 'status.yml'),
    `${settings}monitorHistory: ./history\nbackupTo: ./backups\n`,
  );
  let server = await startServer();
  start('monitor', 'daemon', '--history', './history').stdout.resume();
  await setUp();
  await waitFor('the page', () => answers(`${page}/api/v2/summary.json`));
  await run('status', 'backup', '--state', './status.sqlite');
  plantConflict();

  console.log(`
The public page:  ${page}
The admin:        ${admin}
Its files:        ${folder}

To sign in, open this link and press "Sign in". It works once, for 15 minutes:
${await makeLink(walker)}
`);
  await terminal.question('Do the walk up to the restore (part 2.7). Then press Enter here.');

  await stop(server);
  const backups = readdirSync(join(folder, 'backups'), { recursive: true });
  const backup = backups.find((name) => name.endsWith('.sqlite'));
  await run('status', 'restore', join('backups', backup), '--state', './status.sqlite');
  server = await startServer();
  console.log(
    `\nThe backup is back, and everybody is signed out. Open this link and press "Sign in".\n${await makeLink(walker)}\n`,
  );
  await terminal.question('Do part 2.7. Then press Enter here to stop everything and delete it.');
} finally {
  terminal.close();
  site.close();
  site.closeAllConnections();
  await Promise.all([...children].map(stop));
  rmSync(folder, { recursive: true, force: true });
}
