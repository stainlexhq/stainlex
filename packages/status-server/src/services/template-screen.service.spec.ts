import {
  ComponentStatus,
  IncidentState,
  type ITemplateFields,
  TemplateKind,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  findComponentId,
  newDowntimeMarker,
} from '../test-support/downtime-screens.spec-support.js';
import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';

/** What stands in the form that reports a problem alone. */
const reportMarker = 'name="action" value="report"';

/** What stands in the form that makes a template alone. */
const createMarker = 'name="action" value="create"';

/** Every incident, whatever its state. */
const anyIncident = { states: Object.values(IncidentState), limit: 9 };

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** Makes a template without a screen, and gives its id. */
async function makeTemplate(parts: Partial<ITemplateFields>, ...names: string[]): Promise<string> {
  const componentIds = await Promise.all(names.map((name) => findComponentId(screens, name)));
  const { target } = await screens.content.templates.create(screens.asMember('owner'), {
    name: 'Card payments',
    kind: TemplateKind.incident,
    title: 'Card payments are failing',
    body: 'We are looking into it.',
    state: IncidentState.identified,
    componentIds,
    isTold: true,
    ...parts,
  });
  return target.id;
}

describe('templates (F50, task 1797)', () => {
  it('fills the form and publishes nothing', async () => {
    const id = await makeTemplate({}, 'Payments API');

    const html = await screens.open(`/incidents/new?template=${id}`);

    const { form } = readSentForm(html, reportMarker);
    expect(form.get('name')).toBe('Card payments are failing');
    expect(form.get('message')).toBe('We are looking into it.');
    expect(form.get('state')).toBe(IncidentState.identified);
    expect(form.get(await screens.findPart('Payments API'))).toBe(
      ComponentStatus.degradedPerformance,
    );
    expect(form.get(await screens.findPart('Webhooks'))).toBe('');
    expect(await screens.content.incidents.list('page', anyIncident)).toEqual([]);
  });

  it('never changes an incident already made from it', async () => {
    const id = await makeTemplate({}, 'Payments API');
    const filled = await screens.open(`/incidents/new?template=${id}`);
    const answer = await screens.submit(filled, reportMarker, {});
    const address = answer.headers.get('Location') ?? '';

    await screens.content.templates.change(screens.asMember('owner'), id, {
      title: 'Something else',
      body: 'Another text.',
    });
    await screens.content.templates.delete(screens.asMember('owner'), id);

    const incident = await screens.read(address);
    expect(incident.name).toBe('Card payments are failing');
    expect(incident.updates[0]?.body).toBe('We are looking into it.');
  });

  it('leaves out a component that was archived', async () => {
    const id = await makeTemplate({}, 'Payments API', 'Webhooks');
    const webhooksId = await findComponentId(screens, 'Webhooks');
    await screens.content.components.archive(screens.asMember('owner'), webhooksId);
    const paymentsId = await findComponentId(screens, 'Payments API');

    const filling = await screens.content.templates.fill('page', id, TemplateKind.incident);

    expect(filling?.componentIds).toEqual([paymentsId]);
    const html = await screens.open(`/incidents/new?template=${id}`);
    const { form } = readSentForm(html, reportMarker);
    expect(form.get(`part-${paymentsId}`)).toBe(ComponentStatus.degradedPerformance);
    expect(form.has(`part-${webhooksId}`)).toBe(false);
    expect(readWords(html)).not.toContain('Webhooks');
  });

  it('fills downtime as well as incidents', async () => {
    const id = await makeTemplate(
      {
        ...{ name: 'Upgrade', kind: TemplateKind.downtime, state: IncidentState.scheduled },
        ...{ title: 'Database upgrade', body: 'We are upgrading the database.' },
      },
      'Payments API',
    );
    const paymentsId = await findComponentId(screens, 'Payments API');

    const html = await screens.open(`/downtime/new?template=${id}`);

    const { form } = readSentForm(html, newDowntimeMarker);
    expect(form.get('name')).toBe('Database upgrade');
    expect(form.get('message')).toBe('We are upgrading the database.');
    expect(form.getAll('part')).toEqual([paymentsId]);
    // A template of one kind does not fill the form of the other.
    const other = await screens.open(`/incidents/new?template=${id}`);
    expect(readSentForm(other, reportMarker).form.get('name')).toBe('');
  });

  it('offers the templates of the kind in one line above the form, and no box without any', async () => {
    expect(await screens.open('/incidents/new')).not.toContain('Start from a template');
    await makeTemplate({});
    await makeTemplate({
      name: 'Upgrade',
      kind: TemplateKind.downtime,
      state: IncidentState.scheduled,
    });

    const incidents = await screens.open('/incidents/new');
    const downtime = await screens.open('/downtime/new');

    expect(readWords(incidents)).toContain('Start from a template');
    expect(readWords(incidents)).toContain('Card payments');
    expect(readWords(incidents)).not.toContain('Upgrade');
    expect(readWords(incidents)).toContain(
      'Filling replaces what you have typed. Nothing is published until you press Publish.',
    );
    expect(readWords(downtime)).toContain('Upgrade');
    expect(readWords(downtime)).not.toContain('Card payments');
    expect(readWords(downtime)).toContain('until you press Schedule downtime.');
    // No box of its own: no panel and no heading.
    expect(incidents).not.toMatch(/<form class="panel template-picker/);
    expect(incidents).toMatch(
      /<form class="template-picker"[^>]*>[^]*?<button class="button button-secondary">Fill<\/button>/,
    );
  });

  it('keeps an earlier draft in the browser when a template fills the form', async () => {
    const id = await makeTemplate({});

    expect(await screens.open('/incidents/new')).toContain('data-draft-fresh');
    expect(await screens.open(`/incidents/new?template=${id}`)).not.toContain('data-draft-fresh');
  });

  it('is made, listed and deleted on its own screen', async () => {
    const html = await screens.open('/templates');
    expect(readWords(html)).toContain('Nothing here yet.');
    const part = await findComponentId(screens, 'Webhooks');

    const made = await screens.submit(html, createMarker, {
      ...{ name: 'Slow webhooks', kind: TemplateKind.incident, state: IncidentState.monitoring },
      ...{ title: 'Webhooks are slow', body: 'Deliveries are late.', componentIds: part },
    });

    expect(made.status).toBe(303);
    const [template] = await screens.content.templates.list('page');
    expect(template).toMatchObject({
      ...{ name: 'Slow webhooks', title: 'Webhooks are slow', state: IncidentState.monitoring },
      ...{ componentIds: [part], isTold: true },
    });
    const listed = await screens.follow(made);
    const shown = readWords(listed);
    // The heading says it once: the panel has no title of its own.
    expect(listed).not.toContain('<h2 class="panel-title">Templates');
    expect(shown).toContain('Slow webhooks');
    const edit = await screens.open(`/templates?edit=${template?.id ?? ''}`);
    expect(fillForm(edit, 'name="action" value="save"', {}).form.get('title')).toBe(
      'Webhooks are slow',
    );
    expect(readWords(edit)).toContain('Incidents made from it do not change.');
    expect(edit).toContain('<h1>Slow webhooks</h1>');
    const { path, form } = fillForm(edit, 'name="action" value="delete"', {});
    expect((await screens.send(path, form)).status).toBe(303);
    expect(await screens.content.templates.list('page')).toEqual([]);
  });

  it('shows a viewer the list and no form, and refuses a post', async () => {
    await makeTemplate({});

    const html = await screens.open('/templates', 'viewer');

    expect(readWords(html)).toContain('Card payments');
    expect(html).not.toContain(createMarker);
    const answer = await screens.send(
      '/templates',
      new URLSearchParams({ action: 'create' }),
      'viewer',
    );
    expect(answer.status).toBe(403);
  });
});
