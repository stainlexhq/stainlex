#!/usr/bin/env node
// Watches a public status page as a reader sees it, and prints one line with the time whenever something changes. It is
// the clock of the outage drill (F50, task 1778): nobody has to look at a watch while they type.
//
// It reads two addresses every five seconds, the front page and `live.json`, through the CDN like a browser, with no
// key. It writes nothing but its own lines. Stop it with Ctrl+C.
//
// Usage: node tools/watch-status-page.mjs <https://status.example.com> [seconds]   (default: 5)
// To keep the lines: node tools/watch-status-page.mjs https://status.example.com | tee drill.log

import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

/** After this long without news the page itself says that it may be out of date (`page-freshness.ts`). */
const oldAfterMs = 10 * 60_000;
/** How long one address may take to answer. */
const answerLimitMs = 10_000;

const [pageAddress, seconds = '5'] = process.argv.slice(2);
if (pageAddress === undefined || !(Number(seconds) >= 1)) {
  console.error('Usage: node tools/watch-status-page.mjs <address of the page> [seconds]');
  process.exit(2);
}

/** Reads one address. An address that does not answer is news too, so it never throws. */
async function read(path) {
  try {
    const response = await fetch(new URL(path, pageAddress), {
      signal: AbortSignal.timeout(answerLimitMs),
    });
    return { answer: `HTTP ${String(response.status)}`, text: await response.text() };
  } catch (error) {
    const reason = error instanceof Error ? (error.cause?.code ?? error.name) : 'unknown';
    return { answer: `no answer (${reason})`, text: '' };
  }
}

/** The words of a piece of HTML. */
const toWords = (html) =>
  html
    .replaceAll(/<[^>]*>/gu, ' ')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll(/\s+/gu, ' ')
    .trim();

/** The incidents and downtime on the front page: the address of each with its title. */
function listEvents(html) {
  const links = html.matchAll(/<a[^>]*href="(\/incidents\/[^"]+)"[^>]*>(.*?)<\/a>/gsu);
  return [
    ...new Set([...links].map(([, path, title]) => `${toWords(title)} (${path})`)),
  ].toSorted();
}

/** What `live.json` says: who wrote last, and whether that is too long ago. */
function describeLive({ answer, text }) {
  if (answer !== 'HTTP 200') return answer;
  try {
    const { checkedAt, writer } = JSON.parse(text);
    const isOld = Date.now() - Date.parse(checkedAt) > oldAfterMs;
    return isOld
      ? 'more than ten minutes old: readers see "This page may be out of date."'
      : `fresh, written by ${writer === 'cli' ? 'a command without the admin' : 'the admin'}`;
  } catch {
    return 'not readable';
  }
}

/** Everything a line can be about, by its name. */
async function look() {
  const [front, live] = await Promise.all([read('/'), read('/live.json')]);
  const isUp = front.answer === 'HTTP 200';
  const title = /<title>(.*?)<\/title>/su.exec(front.text)?.[1] ?? '';
  return {
    'front page': front.answer,
    // What was on the page stays the last news while it does not answer.
    ...(isUp ? { headline: toWords(title), events: listEvents(front.text).join('; ') } : {}),
    'live.json': describeLive(live),
  };
}

const known = {};
for (;;) {
  const seen = await look();
  const time = new Date().toTimeString().slice(0, 8);
  for (const [name, value] of Object.entries(seen)) {
    if (known[name] !== value) console.log(`${time}  ${name}: ${value || 'none'}`);
    known[name] = value;
  }
  await sleep(Number(seconds) * 1000);
}
