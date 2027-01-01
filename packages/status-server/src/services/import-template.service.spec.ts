import { IncidentState, TemplateKind } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportWorld } from '../test-support/import-world.spec-support.js';
import { readRecordedAccount } from '../test-support/statuspage-stand-in.spec-support.js';

let world: ImportWorld;

beforeEach(async () => {
  const account = readRecordedAccount();
  const [model] = account.templates;
  if (model === undefined) throw new Error('The account has no template.');
  account.templates.push(
    {
      ...model,
      id: 'work00000000',
      name: 'Work',
      update_status: 'in_progress',
      body: '<p>A</p><p>B</p>',
    },
    { ...model, id: 'end000000000', name: 'The end', update_status: 'resolved' },
  );
  world = await ImportWorld.open(account);
});

afterEach(() => world.close());

describe('ImportTemplateService (F50, task 1805)', () => {
  it('brings the templates over with their texts, states and components', async () => {
    const importId = await world.bringOver();
    const { id: pageId } = world.statuspage.account.page;

    const problems = await world.importer.templates.write({ importId, pageId });
    await world.importer.templates.write({ importId, pageId });

    const templates = await world.contents.templates.list(pageId);
    expect(templates).toHaveLength(5);
    expect(templates.find(({ id }) => id === 'template0001')).toEqual({
      ...{ id: 'template0001', name: 'Elevated Errors (Example)', kind: TemplateKind.incident },
      title: 'Elevated API Errors',
      body: "We're experiencing an elevated level of API errors and are currently looking into the issue.",
      ...{ state: IncidentState.investigating, isTold: true },
      componentIds: ['component001', 'component003'],
    });
    expect(templates.find(({ id }) => id === 'template0002')).toMatchObject({ isTold: false });
    expect(templates.find(({ id }) => id === 'work00000000')).toMatchObject({
      ...{ kind: TemplateKind.downtime, state: IncidentState.scheduled, body: 'A\n\nB' },
    });
    // No template here ends an incident.
    expect(templates.find(({ id }) => id === 'end000000000')).toMatchObject({
      state: IncidentState.monitoring,
    });
    expect(problems.map(({ name }) => name)).toEqual(['The end']);
  });
});
