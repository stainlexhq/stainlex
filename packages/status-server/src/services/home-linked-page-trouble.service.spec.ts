import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openstatusSummary } from '../../../status/src/test-support/linked-answers.spec-support.js';
import { createDoctor } from '../doctor.module.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import { createDoctorSources } from '../test-support/doctor-world.spec-support.js';
import { deadPage } from '../test-support/fake-guarded-fetch.spec-support.js';
import { LinkedPageWorld } from '../test-support/linked-page-world.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

let world: LinkedPageWorld;

beforeEach(async () => {
  world = await LinkedPageWorld.open();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  vi.useRealTimers();
  await world.screens.close();
});

/** @returns what a person reads on Home. */
async function readHome(): Promise<string> {
  const html = await world.screens.openScreen('/');
  return readWords(html.slice(html.indexOf('<main')));
}

/** @returns what the doctor finds about the listed pages. */
async function findSilent(): Promise<IDoctorFinding[]> {
  const { access } = world.screens;
  const sources = createDoctorSources(access.server.store.reader, world.httpRequester);
  let found: IDoctorFinding[] = [];
  const run = createDoctor({ ...sources, isProxySeen: false }, access.parts)
    .run()
    .then(({ checks }) => (found = checks.flatMap(({ findings }) => [...findings])));
  await world.finish(run);
  return found.filter(({ code }) => code === 'Status/LinkedPageUnreadable');
}

describe('listed status pages on Home and in the doctor (F50, task 1854)', () => {
  it('names on Home what is in trouble, and what is silent after five minutes', async () => {
    await world.addPages(3);
    world.guardedFetch.rules.set('vendor1.example.com', () => ({ text: openstatusSummary }));
    await world.tickMinutes(1);
    world.guardedFetch.rules.set('vendor2.example.com', deadPage);
    await world.tickMinutes(1);
    const early = await readHome();
    expect(early).toMatch(/Vendor 1 Its own page has said so since [\d:]+\. Degraded performance/);
    expect(early).not.toContain('Vendor 0');
    expect(early).not.toContain('Vendor 2');

    await world.tickMinutes(5);
    expect(await readHome()).toMatch(
      /Vendor 1 .*Vendor 2 No state since [\d:]+\. It did not answer in time\. No information/,
    );
  });

  it('names ten at most on Home', async () => {
    await world.addPages(14);
    for (let place = 0; place < 14; place += 1) {
      world.guardedFetch.rules.set(`vendor${String(place)}.example.com`, deadPage);
    }
    await world.tickMinutes(1);
    const words = await readHome();
    expect(words.match(/It has never given a state/g)).toHaveLength(10);
    expect(words).toContain('Other listed status pages And 4 more.');
  });

  it('is found by the doctor at once', async () => {
    await world.addPages(2);
    await world.tickMinutes(1);
    expect(await findSilent()).toEqual([]);
    world.guardedFetch.rules.set('vendor1.example.com', deadPage);
    await world.tickMinutes(1);

    const [finding, ...others] = await findSilent();
    expect(others).toEqual([]);
    expect(finding).toMatchObject({ severity: 'warning' });
    expect(finding?.problem).toBe(
      `1 of the listed status pages gives no state. Vendor 1: ${linkedPageWords.fetchProblems.timedOut}`,
    );
  });
});
