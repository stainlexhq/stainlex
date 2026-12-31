import { ChangeActorKind, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { countPeople } from '../browser/tell-text.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import {
  addPeople,
  countRecipients,
  openTellingScreens,
  readMain,
  release,
  signUpOptions,
  submitWithout,
} from '../test-support/telling-screens.spec-support.js';
import { passMailTest } from '../test-support/subscriber-world.spec-support.js';
import { SendSwitchService } from './send-switch.service.js';
import { TellChoiceService } from './tell-choice.service.js';

const reportMarker = 'name="action" value="report"';
const updateMarker = 'name="action" value="update"';
const report = { name: 'Card payments fail', message: 'We are looking.' };

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await openTellingScreens();
  await addPeople(screens, 'whole', 1_200);
  await addPeople(screens, 'api', 3, 'Payments API');
  await addPeople(screens, 'both', 1, 'Payments API', 'Webhooks');
});
afterEach(async () => {
  await screens.close();
});

/** @returns whether people were to be told, of each public update, the oldest first. */
async function readWanted(address: string): Promise<boolean[]> {
  const { updates } = await screens.read(address);
  return updates.filter(({ isPublic }) => isPublic).map(({ isTellingWanted }) => isTellingWanted);
}

/** @returns what the counts of an API component say, as the server and as the script count them. */
async function countBoth(names: readonly string[]): Promise<ReadonlyArray<number | null>> {
  const { reader } = screens.access.server.store;
  const { email } = signUpOptions;
  if (email === undefined) throw new Error('no email');
  const tells = new TellChoiceService(reader, new SendSwitchService(reader, email));
  const components = await screens.content.components.list('page');
  const ids = components.filter(({ name }) => names.includes(name)).map(({ id }) => id);
  const audience = await tells.findAudience('page');
  if (audience === null) throw new Error('nobody can be told');
  return [(await tells.findOffer('page', ids))?.count ?? null, countPeople(audience, ids)];
}

describe('telling people of an incident (F50, task 1796)', () => {
  it('shows the number of people before I press', async () => {
    const fresh = await screens.open('/incidents/new');
    expect(readMain(fresh)).toContain(
      '1,200 people will be told, and whoever follows the components you choose.',
    );
    const values = { ...report, [await screens.findPart('Payments API')]: 'major_outage' };

    const previewed = await screens.submit(fresh, reportMarker, { ...values, isPreview: 'yes' });
    const html = await previewed.text();
    expect(readMain(html)).toContain('1,204 people will be told.');

    const { path, headers } = await sendPreviewed(html);
    expect(readMain(await screens.open(path))).toContain(
      'Published. It is on the page in about a minute. 1,204 people are being told.',
    );
    expect(headers).toBe(303);
    await release(screens);
    expect(await countRecipients(screens)).toBe(1_204);
  });

  it('tells nobody when the one switch is off, and keeps that choice when the form comes back', async () => {
    const fresh = await screens.open('/incidents/new');
    const values = { ...report, name: '', off: 'isTelling' };
    const held = await submitWithout(screens, fresh, reportMarker, values);
    expect(held.status).toBe(422);
    const html = await held.text();
    expect(html).toMatch(/name="isTelling">/);

    const sent = await screens.submit(html, reportMarker, { name: report.name });
    expect(readMain(await screens.follow(sent))).toContain('Nobody is told.');
    await release(screens);
    expect(await countRecipients(screens)).toBe(0);
  });

  it('counts in the script exactly whom the server counts', async () => {
    const choices = [
      [],
      ['Webhooks'],
      ['Payments API'],
      ['Payments API', 'Webhooks'],
      ['Dashboard'],
    ];
    const expected = [1_200, 1_201, 1_204, 1_204, 1_200];
    for (const [place, names] of choices.entries()) {
      expect(await countBoth(names)).toEqual([expected[place], expected[place]]);
    }
  });

  it('says nothing of telling people while nobody can sign up', async () => {
    const plain = await IncidentScreens.open();
    try {
      const address = await plain.openIncident();
      const pattern = /name="isTelling|tell subscribers|will be told|nobody was told/i;
      for (const path of ['/incidents/new', address, await plain.openDraft(), '/downtime/new']) {
        expect(await plain.open(path), path).not.toMatch(pattern);
      }
      const html = await plain.open(address);
      const sent = await plain.submit(html, updateMarker, { message: 'More.' });
      expect(readMain(await plain.follow(sent))).not.toMatch(/told/);
    } finally {
      await plain.close();
    }
  });

  it('tells nobody, and says so, while no test email has passed', async () => {
    const untested = await openTellingScreens(false);
    try {
      const html = await untested.open('/incidents/new');
      expect(readMain(html)).toContain('Nobody is told yet, because no test email has passed.');
      expect(html).not.toContain('name="isTelling"');
      const sent = await untested.submit(html, reportMarker, report);
      expect(sent.status).toBe(303);
      const incident = await untested.read(sent.headers.get('Location') ?? '');
      expect(incident.updates.map(({ isTellingWanted }) => isTellingWanted)).toEqual([false]);
    } finally {
      await untested.close();
    }
  });

  it('tells nobody when the form was opened before a test email passed, since it offered no choice', async () => {
    const untested = await openTellingScreens(false);
    try {
      await addPeople(untested, 'whole', 5);
      const html = await untested.open('/incidents/new');
      expect(readMain(html)).toContain('Nobody is told yet');
      const { email } = signUpOptions;
      if (email === undefined) throw new Error('no email');
      await passMailTest(untested.access.server.store, email);

      const sent = await untested.submit(html, reportMarker, report);

      expect(readMain(await untested.follow(sent))).toContain('Nobody is told.');
      await release(untested);
      expect(await countRecipients(untested)).toBe(0);
    } finally {
      await untested.close();
    }
  });

  it('counts for an update whoever follows a component the incident has, and says so on the button of one press', async () => {
    const id = (await screens.findPart('Payments API')).slice('part-'.length);
    const address = await screens.openIncident({
      components: [{ id, status: 'major_outage' as never }],
    });
    const html = await screens.open(address);
    expect(readMain(html)).toContain('1,204 people will be told.');

    const sent = await screens.submit(html, updateMarker, { message: 'More.', state: 'resolved' });
    expect(readMain(await screens.follow(sent))).toContain('Resolved. It is on the page');
    expect(await readWanted(address)).toEqual([true, true]);
  });

  it('has the switch with a draft too, and never tells of one that is over', async () => {
    const address = await screens.openDraft();
    const home = await screens.open('/');
    expect(readMain(home)).toContain('1,200 people will be told.');
    const marker = `action="${address}"`;
    await submitWithout(screens, home, marker, { action: 'publish', off: 'isTelling' });
    expect(await readWanted(address)).toEqual([false]);

    const past = await screens.openDraft();
    await screens.content.incidents.update(
      screens.asMember('', ChangeActorKind.monitor),
      past.replace(/.*\//, ''),
      {
        state: IncidentState.withdrawn,
      },
    );
    const html = await screens.open(past);
    expect(html).not.toContain('name="isTelling"');
    await screens.submit(html, `action="${past}"`, { action: 'publish' });
    expect(await readWanted(past)).toEqual([false]);
  });

  /** Presses "Publish" on a form that was only previewed, and gives where it leads. */
  async function sendPreviewed(html: string): Promise<{ path: string; headers: number }> {
    const sent = await screens.submit(html, reportMarker, {});
    return { path: sent.headers.get('Location') ?? '', headers: sent.status };
  }
});

describe('telling people late (F50, task 1796)', () => {
  /** Opens an incident of which nobody was told, and gives its address and the way to the form of its update. */
  async function openUntold(): Promise<readonly [string, string]> {
    const address = await screens.openIncident({ isTellingWanted: false });
    const [update] = (await screens.read(address)).updates;
    return [address, `${address}?edit=${update?.id ?? ''}`];
  }

  it('has people told of an update once somebody says so', async () => {
    const [address, form] = await openUntold();
    const html = await screens.open(form);
    expect(html).toMatch(/name="isTelling">Tell subscribers of this update/);
    await screens.submit(html, 'name="action" value="correct"', { isTelling: 'on' });
    expect(await readWanted(address)).toEqual([true]);
    await release(screens);
    expect(await countRecipients(screens)).toBe(1_200);
    expect(readMain(await screens.open(form))).toContain(
      'People were told of this update already.',
    );
    expect(readMain(await screens.open(address))).toContain('had subscribers told of an update.');
  });

  it('says that nobody is told of an update older than one that went out already', async () => {
    const [address, form] = await openUntold();
    screens.wait(1);
    const sent = { message: 'We know more.' };
    await screens.submit(await screens.open(address), updateMarker, sent);
    await release(screens);

    const html = await screens.open(form);
    expect(readMain(html)).toContain('A newer update has gone out already, so nobody is told of');
    expect(html).not.toContain('name="isTelling"');
  });

  it('says that nobody is told of an update from before the end', async () => {
    const [address, form] = await openUntold();
    screens.wait(1);
    const id = address.replace(/.*\//, '');
    const over = { state: IncidentState.resolved, message: 'Over.', isTellingWanted: false };
    await screens.content.incidents.update(screens.asMember('owner'), id, over);
    expect(readMain(await screens.open(form))).toContain('This is over, so nobody is told of');
  });
});
