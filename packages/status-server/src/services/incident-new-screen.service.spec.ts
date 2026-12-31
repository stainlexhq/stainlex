import { IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readPublicPage } from '../test-support/public-page.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

/** What stands in the form alone. */
const marker = 'name="action" value="report"';

const report = { name: 'Card payments fail', message: 'We are looking.' };

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** Fills in the form of a new report and sends it. */
async function send(values: Readonly<Record<string, string>>): Promise<Response> {
  return screens.submit(await screens.open('/incidents/new'), marker, { ...report, ...values });
}

describe('the screen that reports a problem (F50, task 1751)', () => {
  it('shows the exact public text before it is published', async () => {
    const api = await screens.findPart('Payments API');
    const message = 'One <b>line</b>.\r\n\r\n**Another** & more.';
    const values = { ...report, message, [api]: 'major_outage' };

    const previewed = await (await send({ ...values, isPreview: 'yes' })).text();
    const preview = previewed.slice(previewed.indexOf('data-preview>'));
    const [text = ''] = /<p>One [^]*?more\.<\/p>/.exec(preview) ?? [];
    const words = ['Investigating', 'Card payments fail', 'Payments API Major outage'];
    words.forEach((word) => expect(readWords(preview)).toContain(word));
    expect(await screens.content.incidents.list('page', publicOnes)).toEqual([]);

    await screens.submit(previewed, marker, {});

    const publicPage = await readPublicPage(
      screens.access.server.store.reader,
      screens.access.parts,
    );
    expect(text).toBe(
      '<p>One &lt;b&gt;line&lt;/b&gt;.</p>\n<p><strong>Another</strong> &amp; more.</p>',
    );
    expect(publicPage).toContain(text);
    words.forEach((word) => expect(readWords(publicPage)).toContain(word));
  });

  it('takes times in the zone of the person, and shows readers the time of the page', async () => {
    screens.zoneCookie = 'Asia/Kolkata';
    const past = { startDate: '29 Dec 2026', startTime: '16:12' };

    const asked = await (await send(past)).text();

    expect(readWords(asked)).toContain(
      'We read this as Tuesday 29 December 2026, 16:12. 10:42 UTC. 10:42 in London',
    );
    expect(readWords(asked)).toContain('Readers will see London time');
    expect(readWords(asked)).toContain('Started 29 Dec, 10:42');
    // The admin's script writes the time over the one `*`, and must come to the same words.
    const [, pattern = ''] = /data-pattern="([^"]*)"/.exec(asked) ?? [];
    expect(pattern.split('*')).toEqual(['Started ', '']);
    // The person moved meanwhile: the times of the form stay those of its own zone.
    screens.zoneCookie = 'America/New_York';
    const answer = await screens.submit(asked, marker, {});

    const { startedAt } = await screens.read(answer.headers.get('Location') ?? '');
    expect(new Date(startedAt).toISOString()).toBe('2026-12-29T10:42:00.000Z');
    const shown = readWords(await screens.follow(answer));
    expect(shown).toContain('Started 29 Dec, 05:42');
    expect(shown).toContain('Times are your time (New York). Readers see them in London time.');
  });

  it('finds an incident by a part of its title, also one that is open, and pages on in what was found', async () => {
    for (let index = 0; index < 12; index += 1) {
      await screens.openIncident({ name: `Cards 100% down ${String(index)}` });
    }
    await screens.openIncident({ name: 'Webhooks <late>' });

    const found = await screens.open('/incidents?find=WEBHOOKS+%3C');
    expect(readWords(found)).toMatch(/ in the title Webhooks .*late/);
    expect(found).not.toContain('Cards');
    expect(found.match(/class="row-title"/g)).toHaveLength(1);
    expect(readWords(await screens.open('/incidents?find=100%25'))).toContain('Cards 100% down 0');
    expect(readWords(await screens.open('/incidents?find=nothing'))).toContain(
      'No incident has this in its title.',
    );
  });

  it('publishes a report with its parts, and shows its screen', async () => {
    const api = await screens.findPart('Payments API');

    const shown = await screens.follow(
      await send({ [api]: 'partial_outage', state: 'identified' }),
    );

    const words = readWords(shown);
    expect(words).toContain('Published. It is on the page in about a minute.');
    expect(words).toContain('Card payments fail Identified');
    expect(words).toContain(
      "Major impact, based on the affected components. Times are the page's time (London).",
    );
    expect(words).toContain('The editor reported this incident.');
  });

  it('makes one incident from a double click', async () => {
    const { form } = fillForm(await screens.open('/incidents/new'), marker, report);

    const answers = [
      await screens.send('/incidents/new', form),
      await screens.send('/incidents/new', form),
    ];

    expect(answers[0]?.headers.get('Location')).toBe(answers[1]?.headers.get('Location'));
    expect(await screens.content.incidents.list('page', publicOnes)).toHaveLength(1);
  });

  it('says what is wrong beside the field, and keeps every value', async () => {
    const api = await screens.findPart('Payments API');
    const values = { message: 'My text', [api]: 'major_outage', startDate: 'next week' };

    const answer = await send({ ...values, name: ' ' });
    const shown = await answer.text();

    expect(answer.status).toBe(422);
    const words = readWords(shown);
    expect(words).toContain('Nothing is saved yet.');
    expect(words).toContain('Give it a title.');
    expect(words).toContain('"next week" is not a date we can read.');
    expect(words).toContain('Write it like 22:00.');
    const { form } = fillForm(shown, marker, {});
    expect(Object.keys(values).map((name) => form.get(name))).toEqual(Object.values(values));
  });

  it('asks once whether a typed start was read right, as the latest such day', async () => {
    const asked = await send({ startDate: '28 Dec', startTime: '10 pm' });
    const question = await asked.text();
    expect(asked.status).toBe(422);
    expect(readWords(question)).toContain(
      'We read this as Monday 28 December 2026, 22:00. 22:00 UTC. Is that right?',
    );

    const changed = await screens.submit(question, marker, { startTime: '21:00' });
    expect(changed.status).toBe(422);
    const answer = await screens.submit(question, marker, {});

    const { startedAt } = await screens.read(answer.headers.get('Location') ?? '');
    expect(new Date(startedAt).toISOString()).toBe('2026-12-28T22:00:00.000Z');
  });

  it('asks which day a date with two readings is', async () => {
    const question = await (await send({ startDate: '10/01/2026', startTime: '22:00' })).text();
    expect(readWords(question)).toContain('Which day is 10/01/2026?');

    const chosen = await screens.submit(question, marker, { startDay: '2026-01-10' });

    expect(readWords(await chosen.text())).toContain('We read this as Saturday 10 January 2026');
  });

  it('refuses a start that is still to come', async () => {
    const answer = await send({ startDate: 'today', startTime: '23:00' });

    expect(answer.status).toBe(422);
    expect(readWords(await answer.text())).toContain('This is still to come.');
  });

  it('offers backfill and says nobody is told', async () => {
    const html = readWords(await screens.open('/incidents/new'));
    expect(html).toContain('It is already over. Add it to the history.');
    expect(html).toContain('Nobody is told about an incident that is already over.');
    const api = await screens.findPart('Payments API');
    const times = { startDate: '27 Dec', startTime: '22:00', endDate: '28 Dec', endTime: '1:30' };

    const asked = await send({ ...times, [api]: 'major_outage', isOver: 'yes' });
    const answer = await screens.submit(await asked.text(), marker, {});
    const words = readWords(await screens.follow(answer));

    expect(words).toContain('Nobody was told.');
    expect(words).toContain('It lasted 3 hours 30 minutes');
    const incident = await screens.read(answer.headers.get('Location') ?? '');
    expect(incident).toMatchObject({ state: 'resolved', isBackfilled: true });
    const [component] = await screens.content.components.list('page');
    expect(component?.shownStatus).toBe('operational');
  });

  it('says beside the start that its year cannot be', async () => {
    const asked = await send({ startDate: '27 Dec 0999', startTime: '22:00' });
    const answer = await screens.submit(await asked.text(), marker, {});

    expect(answer.status).toBe(422);
    expect(readWords(await answer.text())).toContain('Write a year from 2000 to 2100.');
  });

  it('asks for the end of an incident that is over', async () => {
    const answer = await send({ startDate: '27 Dec', startTime: '22:00', isOver: 'yes' });

    expect(answer.status).toBe(422);
    expect(await answer.text()).toContain('id="endDate-error"');
  });

  it('keeps the text when a part was archived meanwhile', async () => {
    const api = await screens.findPart('Payments API');
    const html = await screens.open('/incidents/new');
    await screens.content.components.archive(screens.asMember('owner'), api.slice(5));

    const answer = await screens.submit(html, marker, { ...report, [api]: 'major_outage' });
    const shown = await answer.text();

    expect(answer.status).toBe(422);
    expect(readWords(shown)).toContain('A component was archived in the meantime.');
    expect(fillForm(shown, marker, {}).form.get('message')).toBe(report.message);
  });

  it('says beside Publish that no component is affected, and publishes without a question', async () => {
    const html = await screens.open('/incidents/new');
    const end = html.slice(html.indexOf('<div class="form-send">'));
    expect(end).toMatch(/<span class="when-none"> You have marked no component as affected/);

    const answer = await screens.submit(html, marker, report);

    expect(answer.headers.get('Location')).toContain('?done=published');
  });

  it('shows the preview above Publish, and folds the components away after four', async () => {
    for (const name of ['Refunds', 'Reports', 'Sandbox']) {
      await screens.content.components.create(screens.asMember('owner'), { name });
    }

    const html = await screens.open('/incidents/new');

    const places = ['data-part="Refunds"', 'Show 2 more components', 'data-part="Reports"'];
    const order = [...places, 'name="message"', 'data-preview', '>Publish<'];
    const found = order.map((text) => html.indexOf(text));
    expect(found).toEqual(found.toSorted((one, other) => one - other));
    expect(found[0]).toBeGreaterThan(0);
  });

  it('opens for an editor only', async () => {
    expect((await screens.request('/incidents/new', 'viewer')).status).toBe(403);
    expect(await screens.open('/incidents', 'viewer')).not.toContain('/incidents/new');
  });
});

/** Every incident that readers see. */
const publicOnes = { states: [IncidentState.investigating, IncidentState.resolved], limit: 9 };
