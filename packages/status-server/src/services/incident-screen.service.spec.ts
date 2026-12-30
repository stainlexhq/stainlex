import { ChangeActorKind, ComponentStatus, IncidentImpact, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import { renderUpdateText } from './update-text.function.js';

/** What stands in one form of a screen alone. */
const forms = {
  report: 'name="action" value="report"',
  update: 'name="action" value="update"',
  text: 'name="action" value="publishText"',
  draft: 'name="action" value="publish">',
  correct: 'name="action" value="correct"',
  delete: 'name="action" value="delete"',
};

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

describe('the screen of an incident (F50, task 1751)', () => {
  it('goes from report to resolved', async () => {
    const api = await screens.findPart('Payments API');
    const html = await screens.open('/incidents/new');
    const opened = {
      name: 'Card payments fail',
      message: 'We are looking.',
      [api]: 'major_outage',
    };
    let shown = await screens.follow(await screens.submit(html, forms.report, opened));
    screens.wait(20);
    const update = { state: 'monitoring', message: 'It is mended.', [api]: 'degraded_performance' };
    shown = await screens.follow(await screens.submit(shown, forms.update, update));
    expect(readWords(shown)).toContain('Posted. It is on the page in about a minute.');
    expect(readWords(shown)).toContain('Minor impact');
    screens.wait(33);

    const end = { state: 'resolved', message: 'This is resolved.' };
    shown = await screens.follow(await screens.submit(shown, forms.update, end));

    const words = readWords(shown);
    expect(words).toContain('Resolved. It is on the page in about a minute.');
    expect(words).toContain('It lasted 53 minutes');
    expect(words).toContain('The editor resolved it.');
    expect(shown).not.toContain(forms.update);
    const [component] = await screens.content.components.list('page');
    expect(component?.shownStatus).toBe('operational');
  });

  it('makes one update from a double click', async () => {
    const path = await screens.openIncident();
    const values = { state: 'resolved', message: 'This is resolved.' };
    const { form } = fillForm(await screens.open(path), forms.update, values);

    const answers = await Promise.all([screens.send(path, form), screens.send(path, form)]);

    const resolved = `${path}?done=resolved`;
    expect(answers.map(({ headers }) => headers.get('Location'))).toEqual([resolved, resolved]);
    expect((await screens.read(path)).updates).toHaveLength(2);
  });

  it('keeps my text when someone else posted first', async () => {
    const api = await screens.findPart('Payments API');
    const hooks = await screens.findPart('Webhooks');
    const path = await screens.openIncident();
    const mine = await screens.open(path);
    screens.wait(1);
    const { id } = await screens.read(path);
    await screens.content.incidents.update(screens.asMember('owner'), id, {
      state: IncidentState.monitoring,
      message: 'Theirs, posted first.',
      components: [{ id: hooks.slice(5), status: ComponentStatus.majorOutage }],
    });

    const values = { message: 'Mine & kept.', [api]: 'partial_outage' };
    const answer = await screens.submit(mine, forms.update, values);
    const both = await answer.text();

    expect(answer.status).toBe(409);
    const words = readWords(both);
    expect(words).toContain('The owner posted an update while you were writing.');
    expect(words).toContain('Yours is not posted. Your text is kept below.');
    expect(words).toContain('Theirs, posted first.');
    const { form } = fillForm(both, forms.update, {});
    // What I left alone follows theirs, so that posting mine does not take theirs back.
    expect(['message', 'state', api, hooks].map((name) => form.get(name))).toEqual([
      ...['Mine & kept.', 'monitoring', 'partial_outage', 'major_outage'],
    ]);
    expect((await screens.read(path)).updates).toHaveLength(2);

    await screens.send(path, form);
    const { components, updates } = await screens.read(path);
    expect(updates.map(({ body }) => body)).toEqual([
      ...['We are looking into it.', 'Theirs, posted first.', 'Mine & kept.'],
    ]);
    expect(components.map(({ status }) => status)).toEqual(['major_outage', 'partial_outage']);
  });

  it('keeps my text when the incident was deleted while I wrote', async () => {
    const path = await screens.openIncident();
    const mine = await screens.open(path);
    const { id } = await screens.read(path);
    await screens.content.incidents.delete(screens.asMember('owner'), id);

    const answer = await screens.submit(mine, forms.update, { message: 'Mine.' });
    const { path: next, form } = fillForm(await answer.text(), forms.report, {});

    expect(answer.status).toBe(409);
    expect([next, form.get('message'), form.get('name')]).toEqual([
      ...['/incidents/new', 'Mine.', 'Some card payments are failing'],
    ]);
  });

  it('says what resolving does to the components, and asks for no status of them then', async () => {
    const api = await screens.findPart('Payments API');
    const components = [{ id: api.slice(5), status: ComponentStatus.partialOutage }];
    const path = await screens.openIncident({ components });
    const html = await screens.open(path);
    expect(html).toMatch(/<p class="[^"]*when-resolved">The page then shows Payments API as/);
    expect(html).toContain('<span class="when-resolved">Resolve incident</span>');
    // The list is hidden once Resolved is chosen, and a browser sends it all the same.
    const values = { state: 'resolved', message: 'Done.', [api]: 'major_outage' };

    await screens.submit(html, forms.update, values);

    expect(await screens.read(path)).toMatchObject({ state: 'resolved', impact: 'major' });
    const [component] = await screens.content.components.list('page');
    expect(component?.shownStatus).toBe('operational');
  });

  describe('the ready text of Resolved', () => {
    const sentence = 'This is resolved. The problem with Payments API is over.';
    let api = '';
    let path = '';
    beforeEach(async () => {
      api = await screens.findPart('Payments API');
      path = await screens.openIncident({
        components: [{ id: api.slice(5), status: ComponentStatus.partialOutage }],
      });
    });

    it('is on the form for the script, which puts it in the field', async () => {
      const html = await screens.open(path);

      expect(html).toContain(`data-resolved-text="${sentence}"`);
    });

    it('is filled in by the server when Resolved is sent with no text', async () => {
      await screens.submit(await screens.open(path), forms.update, {
        state: 'resolved',
        message: '',
      });

      const { updates } = await screens.read(path);
      expect(updates.map(({ body }) => body)).toEqual(['We are looking into it.', sentence]);
    });

    it('is in the preview, as real text in the field', async () => {
      const { form } = fillForm(await screens.open(path), forms.update, {
        state: 'resolved',
        message: '',
        isPreview: 'yes',
      });

      const html = await (await screens.send(path, form)).text();

      expect(html).toMatch(
        /<textarea[^>]*name="message"[^>]*>\nThis is resolved\. The problem with Payments API/,
      );
      expect(readWords(html.slice(html.indexOf('data-preview>')))).toContain(sentence);
      expect((await screens.read(path)).updates).toHaveLength(1);
    });

    it('never replaces a text that was typed', async () => {
      await screens.submit(await screens.open(path), forms.update, {
        state: 'resolved',
        message: 'Fixed by a restart.',
      });

      const { updates } = await screens.read(path);
      expect(updates.map(({ body }) => body)).toEqual([
        ...['We are looking into it.', 'Fixed by a restart.'],
      ]);
    });

    it('still asks for a text when the state is not Resolved', async () => {
      const answer = await screens.submit(await screens.open(path), forms.update, {
        state: 'monitoring',
        message: '',
      });

      expect(answer.status).toBe(422);
    });
  });

  it('opens a resolved incident again with a text', async () => {
    const path = await screens.openIncident();
    const { id } = await screens.read(path);
    const end = { state: IncidentState.resolved, message: 'Over.' };
    await screens.content.incidents.update(screens.asMember('owner'), id, end);
    expect(await screens.open(path)).toContain(`${path}?edit=reopen`);

    const html = await screens.open(`${path}?edit=reopen`);
    const answer = await screens.submit(html, forms.update, { message: 'It is back.' });

    expect(readWords(await screens.follow(answer))).toContain('Reopened.');
    expect((await screens.read(path)).state).toBe('investigating');
  });

  it('corrects an update, marks it and keeps its time to the second', async () => {
    const path = await screens.openIncident();
    const [first] = (await screens.read(path)).updates;
    screens.wait(5);

    const html = await screens.open(`${path}?edit=${first?.id ?? ''}`);
    const answer = await screens.submit(html, forms.correct, { message: 'Better words.' });

    expect(readWords(await screens.follow(answer))).toContain('Investigating edited');
    const [corrected] = (await screens.read(path)).updates;
    expect(corrected).toMatchObject({ body: 'Better words.', displayAt: first?.displayAt });
  });

  it('keeps both corrections when two people changed different things', async () => {
    const path = await screens.openIncident();
    const { id, updates } = await screens.read(path);
    const updateId = updates[0]?.id ?? '';
    screens.wait(30);
    const html = await screens.open(`${path}?edit=${updateId}`);
    const theirs = { message: 'Their words.' };
    await screens.content.incidents.editUpdate(screens.asMember('owner'), id, updateId, theirs);

    const asked = await screens.submit(html, forms.correct, { startTime: '14:20' });
    const answer = await screens.submit(await asked.text(), forms.correct, {});
    const both = await answer.text();

    expect(answer.status).toBe(409);
    expect(readWords(both)).toContain('The owner changed this incident while you were writing.');
    const { form } = fillForm(both, forms.correct, {});
    expect([form.get('message'), form.get('startTime')]).toEqual(['Their words.', '14:20']);
  });

  it('corrects the name, the impact and the start, and refuses a start after the first update', async () => {
    const path = await screens.openIncident();
    screens.wait(30);
    const html = await screens.open(`${path}?edit=details`);
    const asked = await screens.submit(html, forms.correct, { startTime: '14:30' });
    const refused = await screens.submit(await asked.text(), forms.correct, {});
    expect(refused.status).toBe(422);
    expect(readWords(await refused.text())).toContain('It started before its first update.');

    const right = { name: 'Payments fail', impact: 'critical', startTime: '14:02' };
    const question = await (await screens.submit(html, forms.correct, right)).text();
    await screens.submit(question, forms.correct, {});

    expect(await screens.read(path)).toMatchObject({
      ...{ name: 'Payments fail', impactOverride: IncidentImpact.critical },
      startedAt: Date.parse('2026-12-29T14:02:00Z'),
    });
  });

  it('asks for the name before it deletes', async () => {
    const path = await screens.openIncident();
    const html = await screens.open(path);
    expect(readWords(html)).toContain('Its past downtime still counts in the uptime figures.');

    const wrong = await screens.submit(html, forms.delete, { typedName: 'Something' });
    const asked = await wrong.text();
    expect(wrong.status).toBe(422);
    expect(readWords(asked)).toContain('This is not its title.');
    expect(asked).toContain('value="Something"');
    await screens.read(path);

    const typedName = 'Some card  payments are failing ';
    const { form } = fillForm(asked, forms.delete, { typedName });
    const answers = [await screens.send(path, form), await screens.send(path, form)];

    const deleted = '/incidents?done=deleted';
    expect(answers.map(({ headers }) => headers.get('Location'))).toEqual([deleted, deleted]);
    expect((await screens.request(path)).status).toBe(404);
  });

  it('says that the hours of a past incident leave the uptime figures with it', async () => {
    const startedAt = Date.parse('2026-12-28T10:00:00Z');
    const past = { state: IncidentState.resolved, startedAt, displayAt: startedAt + 3_600_000 };

    const words = readWords(await screens.open(await screens.openIncident(past)));

    expect(words).toContain('so its hours leave the uptime figures too.');
    expect(words).not.toContain('still counts');
  });

  it('asks for a new sign-in before it deletes', async () => {
    const path = await screens.openIncident();
    const typedName = 'Some card payments are failing';
    const { form } = fillForm(await screens.open(path), forms.delete, { typedName });
    screens.wait(61);

    expect((await screens.send(path, form)).status).toBe(401);
    const html = await screens.open(path);
    expect(html).not.toContain('name="typedName"');
    expect(readWords(html)).toContain('You signed in more than an hour ago. Sign in again');
    await screens.read(path);
  });

  it('shows a viewer everything and no form', async () => {
    const html = await screens.open(await screens.openIncident(), 'viewer');

    expect(readWords(html)).toContain('We are looking into it.');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('?edit=');
    expect(html).not.toContain('class="delete"');
  });
});

describe('the screen of a draft (F50, task 1751)', () => {
  it('publishes in one press exactly what it shows', async () => {
    const path = await screens.openDraft();
    const html = await screens.open(path);
    expect(readWords(html)).toContain(
      'This is what readers will see, in London time Investigating Problem with Payments API',
    );

    const answer = await screens.submit(html, forms.draft, { action: 'publish' });

    expect(answer.headers.get('Location')).toBe(`${path}?done=published`);
    const { updates, state } = await screens.read(path);
    expect(state).toBe('investigating');
    const published = updates.find(({ isPublic }) => isPublic);
    expect(published?.body).toBe('We are looking into a problem with Payments API.');
    expect(html).toContain(renderUpdateText(published?.body ?? '').toString());
  });

  it('publishes another name, text and part, once for a double click', async () => {
    const api = await screens.findPart('Payments API');
    const path = await screens.openDraft();
    const html = await screens.open(`${path}?edit=draft`);
    const values = { name: 'Card payments fail', message: 'Mine.', [api]: 'partial_outage' };
    const { form } = fillForm(html, forms.text, values);

    await screens.send(path, form);
    const repeat = await screens.send(path, form);

    expect(repeat.headers.get('Location')).toBe(`${path}?done=published`);
    const { name, updates, components } = await screens.read(path);
    const bodies = updates.filter(({ isPublic }) => isPublic).map(({ body }) => body);
    expect([name, bodies]).toEqual(['Card payments fail', ['Mine.']]);
    expect(components).toEqual([{ id: api.slice(5), status: 'partial_outage' }]);
  });

  it('dismisses a draft, and publishes it after all', async () => {
    const path = await screens.openDraft();
    const html = await screens.open(path);

    const answer = await screens.submit(html, forms.draft, { action: 'dismiss' });

    expect(answer.headers.get('Location')).toBe(`${path}?done=dismissed`);
    expect((await screens.read(path)).state).toBe('dismissed');
    screens.wait(5);
    const dismissed = await screens.open(path);
    expect(readWords(dismissed)).toContain('This draft was dismissed');
    expect(readWords(dismissed)).toContain('Publish after all');

    await screens.submit(dismissed, forms.draft, { action: 'publish' });

    const { state, startedAt, updates } = await screens.read(path);
    expect([state, startedAt]).toEqual(['investigating', Date.parse('2026-12-29T14:12:30Z')]);
    expect(updates.at(-1)?.body).toBe('We are looking into a problem with Payments API.');
  });

  it('offers a draft that recovered as a past incident', async () => {
    const path = await screens.openDraft();
    const { id } = await screens.read(path);
    screens.wait(10);
    const monitor = screens.asMember('', ChangeActorKind.monitor);
    await screens.content.incidents.update(monitor, id, { state: IncidentState.withdrawn });
    const recoveredAt = screens.access.clock.now().getTime();
    screens.wait(10);

    const html = await screens.open(path);
    expect(readWords(html)).toContain('It recovered before anyone published it');
    await screens.submit(html, forms.draft, { action: 'publish' });

    expect(await screens.read(path)).toMatchObject({ state: 'resolved', resolvedAt: recoveredAt });
  });

  it('keeps my text when someone else published the draft first', async () => {
    const path = await screens.openDraft();
    const mine = await screens.open(`${path}?edit=draft`);
    const { id } = await screens.read(path);
    const publishing = { state: IncidentState.investigating };
    await screens.content.incidents.update(screens.asMember('owner'), id, publishing);

    const answer = await screens.submit(mine, forms.text, { message: 'Mine.' });
    const { form } = fillForm(await answer.text(), forms.update, {});

    expect(answer.status).toBe(409);
    expect([form.get('message'), form.get('state')]).toEqual(['Mine.', 'investigating']);
    expect((await screens.read(path)).updates.filter(({ isPublic }) => isPublic)).toHaveLength(1);
  });

  it('keeps my text when someone else dismissed the draft first', async () => {
    const path = await screens.openDraft();
    const mine = await screens.open(`${path}?edit=draft`);
    const { id } = await screens.read(path);
    const dismissing = { state: IncidentState.dismissed };
    await screens.content.incidents.update(screens.asMember('owner'), id, dismissing);

    const answer = await screens.submit(mine, forms.text, { message: 'Mine is kept.' });

    const { form } = fillForm(await answer.text(), forms.text, {});

    expect(answer.status).toBe(409);
    expect(form.get('message')).toBe('Mine is kept.');
  });
});

describe('the list of incidents (F50, task 1751)', () => {
  it('says what waits, what is wrong now and what is past', async () => {
    const empty = readWords(await screens.open('/incidents'));
    expect(empty).toContain('Waiting for you Nothing is waiting. Wrong now No open incidents Past');
    expect(empty).toContain('There are no past incidents.');
    await screens.openIncident();
    await screens.openDraft();
    const [api] = await screens.content.components.list('page');
    const startedAt = Date.parse('2026-12-17T11:00:00Z');
    await screens.openIncident({
      ...{ name: 'Checkout was slow', state: IncidentState.resolved, startedAt },
      displayAt: startedAt + 20 * 60_000,
      components: [{ id: api?.id ?? '', status: ComponentStatus.partialOutage }],
    });
    screens.wait(4);

    const words = readWords(await screens.open('/incidents'));

    expect(words).toContain(
      'Some card payments are failing Open for 4 minutes . Last update 14:12. Investigating',
    );
    expect(words).toContain('Problem with Payments API Failing since 14:12. Draft');
    expect(words).toContain('Checkout was slow 17 Dec, 11:00 to 11:20. Payments API. Resolved');
  });

  it('puts what waits first, and marks nothing as well while something waits', async () => {
    expect(await screens.open('/incidents')).toContain('state-ok');
    await screens.openDraft();

    const html = await screens.open('/incidents');

    expect(readWords(html)).toMatch(/Waiting for you Problem with .* Wrong now No open incidents /);
    expect(html).not.toContain('state-ok');
  });

  it('says how long ago an open incident began and was last updated, and not of one that is over', async () => {
    const path = await screens.openIncident();
    screens.wait(12);

    const html = await screens.open(path);
    expect(readWords(html)).toContain('Started 29 Dec, 14:12, 12 minutes ago.');
    expect(html).toContain('data-elapsed="720000"');
    expect(readWords(html)).toMatch(/of 14:12 12 minutes ago 14:12/);
    const { id } = await screens.read(path);
    const end = { state: IncidentState.resolved, message: 'Over.' };
    await screens.content.incidents.update(screens.asMember('owner'), id, end);

    expect(readWords(await screens.open(path))).not.toContain(' ago');
  });

  it('leads to the older incidents', async () => {
    for (let hoursAgo = 1; hoursAgo <= 52; hoursAgo += 1) {
      const startedAt = screens.access.clock.now().getTime() - hoursAgo * 3_600_000;
      const times = { startedAt, displayAt: startedAt + 60_000 };
      const name = `Trouble ${String(hoursAgo)}.`;
      await screens.openIncident({ ...times, name, state: IncidentState.resolved });
    }

    const first = await screens.open('/incidents');
    const [next = ''] = /\/incidents\?after=[\w-]+/.exec(first) ?? [];
    const second = await screens.open(next);

    expect(first).toContain('Trouble 50.');
    expect(first).not.toContain('Trouble 51.');
    expect(second.match(/Trouble \d+\./g)).toEqual(['Trouble 51.', 'Trouble 52.']);
    expect(second).not.toContain('?after=');
  });
});
