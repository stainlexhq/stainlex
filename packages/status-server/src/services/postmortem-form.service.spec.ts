import { IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

/** What stands in the form of the postmortem alone. */
const form = 'name="action" value="publishPostmortem"';
const message = 'A queue filled up.\n\n- **No payment** was lost.';

let screens: IncidentScreens;

/** Opens an incident without a screen, and resolves it. */
async function openResolved(): Promise<string> {
  const path = await screens.openIncident();
  await say(path, IncidentState.resolved);
  return path;
}

/** Gives an incident another state without a screen. */
async function say(path: string, state: IncidentState): Promise<void> {
  screens.wait(1);
  const { id } = await screens.read(path);
  await screens.content.incidents.update(screens.asMember('owner'), id, {
    ...{ state, message: `Now it is ${state}.` },
  });
}

/** @returns the text that is on the page. */
async function readText(path: string): Promise<string | undefined> {
  const { id } = await screens.read(path);
  return (await screens.content.postmortems.read('page', id))?.text;
}

beforeEach(async () => {
  screens = await IncidentScreens.open();
});

afterEach(async () => {
  await screens.close();
});

describe('the postmortem on the screen of an incident (F50, task 1804)', () => {
  it('goes from the button on a resolved incident to the page, and is corrected there', async () => {
    const path = await openResolved();
    const editPath = `${path}?edit=postmortem`;
    expect(await screens.open(path)).toContain(`href="${editPath}">Write a postmortem</a>`);
    const empty = await screens.open(editPath);
    expect(readWords(empty)).toContain('Nobody gets a status update about it.');

    const shown = await screens.follow(await screens.submit(empty, form, { message }));
    const words = readWords(shown);
    expect(words).toContain('Published. It is on the page in about a minute.');
    expect(words).toContain('Published 29 Dec 2026.');
    expect(words).toContain('The editor published the postmortem.');
    expect(shown).toContain('<strong>No payment</strong> was lost.');
    expect(shown).not.toContain('Write a postmortem');
    // The browser forgets the text that it kept while it was typed.
    expect(shown).toMatch(/<template data-draft-done="postmortem \w+ editor">/);

    const correction = await screens.open(editPath);
    expect(fillForm(correction, form, {}).form.get('message')).toBe(message);
    const corrected = await screens.follow(
      await screens.submit(correction, form, { message: 'Shorter.' }),
    );
    expect(readWords(corrected)).toContain('The editor corrected the postmortem.');
    expect(await readText(path)).toBe('Shorter.');
    const log = readWords(await screens.open('/log'));
    expect(log).toContain('published the postmortem of Some card payments are failing');
    expect(log).toContain('corrected the postmortem of Some card payments are failing');
  });

  it('is not there for an incident that is open, and says so when it is open again', async () => {
    const path = await screens.openIncident();
    expect(await screens.open(path)).not.toContain('ostmortem');
    expect((await screens.request(`${path}?edit=postmortem`)).status).toBe(404);

    await say(path, IncidentState.resolved);
    await screens.submit(await screens.open(`${path}?edit=postmortem`), form, { message });
    await say(path, IncidentState.identified);
    const shown = readWords(await screens.open(path));
    expect(shown).toContain('Readers do not see it while the incident is open.');
    expect(shown).toContain('No payment was lost.');
  });

  it('is taken back after a question, also while the incident is open again', async () => {
    const withdrawing = 'name="action" value="withdrawPostmortem"';
    const path = await openResolved();
    expect(await screens.open(path)).not.toContain(withdrawing);
    for (const state of [IncidentState.resolved, IncidentState.identified]) {
      await screens.submit(await screens.open(`${path}?edit=postmortem`), form, { message });
      if (state !== IncidentState.resolved) await say(path, state);
      expect(await screens.open(path, 'viewer')).not.toContain(withdrawing);
      const html = await screens.open(path);
      const ofAnother = await screens.open(path);
      expect(readWords(html)).toContain('Take the postmortem back?');

      const shown = await screens.follow(await screens.submit(html, withdrawing, {}));
      const words = readWords(shown);
      expect(words).toContain('Taken back. It leaves the page in about a minute.');
      expect(words).toContain('The editor took the postmortem back.');
      expect(shown).not.toContain('No payment');
      expect(await readText(path)).toBeUndefined();
      const late = await screens.submit(ofAnother, withdrawing, {});
      expect(late.status).toBe(409);
    }
    const log = await screens.open('/log');
    expect(readWords(log)).toContain('took back the postmortem of Some card payments are failing');
    expect(readWords(log)).toContain('No payment');
  });

  it('shows it to a viewer without a way to change it', async () => {
    const path = await openResolved();
    const html = await screens.open(`${path}?edit=postmortem`);
    expect(await screens.open(path, 'viewer')).not.toContain('ostmortem');
    await screens.submit(html, form, { message });
    const shown = await screens.open(path, 'viewer');
    expect(readWords(shown)).toContain('No payment was lost.');
    expect(shown).not.toContain('edit=postmortem');
    expect(await screens.open(`${path}?edit=postmortem`, 'viewer')).not.toContain(form);
  });

  it('keeps the text when it is empty or too long, or somebody else came first', async () => {
    const path = await openResolved();
    const html = await screens.open(`${path}?edit=postmortem`);
    const tooLong = 'x'.repeat(25_001);
    for (const [typed, error] of [
      ['', 'Write what readers should know.'],
      [tooLong, 'The text is longer than 25,000 characters.'],
    ] as const) {
      const answer = await screens.submit(html, form, { message: typed });
      const shown = await answer.text();
      expect(answer.status).toBe(422);
      expect(readWords(shown)).toContain(error);
      expect(fillForm(shown, form, {}).form.get('message')).toBe(typed);
    }

    const { id } = await screens.read(path);
    screens.wait(1);
    await screens.content.postmortems.publish(screens.asMember('owner'), id, 'Theirs.');
    const late = await screens.submit(html, form, { message: 'Mine.' });
    const both = await late.text();
    expect(late.status).toBe(409);
    expect(readWords(both)).toContain('The owner changed this incident while you were writing.');
    expect(readWords(both)).toContain('Theirs.');
    expect(await readText(path)).toBe('Theirs.');
    await screens.submit(both, form, {});
    expect(await readText(path)).toBe('Mine.');
  });

  it('writes nothing for a text that is on the page already, nor twice for a double click', async () => {
    const path = await openResolved();
    const { path: sentTo, form: sent } = fillForm(
      await screens.open(`${path}?edit=postmortem`),
      form,
      { message },
    );
    await Promise.all([screens.send(sentTo, sent), screens.send(sentTo, sent)]);
    await screens.submit(await screens.open(`${path}?edit=postmortem`), form, {});
    const words = readWords(await screens.open(path));
    expect(words.split('published the postmortem.')).toHaveLength(2);
    expect(words).not.toContain('corrected the postmortem.');
  });
});
