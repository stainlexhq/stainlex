import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { HostAnswer, HostRule } from '../test-support/fake-guarded-fetch.spec-support.js';
import {
  instatusStandInKey,
  readInstatusAccount,
} from '../test-support/instatus-stand-in.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';

const pageHost = 'larkmoor.instatus.com';

const incidentId = 'cm0checkoutslow0000000000';

/** What the postmortem of the recorded account says. */
const postmortemText = 'A full disk slowed the checkout down.';

let world: InstatusWorld;

beforeEach(async () => {
  world = await InstatusWorld.open();
});

afterEach(() => world.close());

/** @returns what is staged of the incident with the postmortem, after a reading while its page answers like this. */
async function readWith(rule: HostRule): Promise<string | null | undefined> {
  world.answerIncidentPage = rule;
  const { importId } = await world.read();
  const incidents = await world.listDocuments(importId, ImportItemKind.incident);
  return incidents.find(({ id }) => id === incidentId)?.postmortem_body;
}

/** @returns a page of the incident with some more markup. */
function createPage(markup: string): HostAnswer {
  return {
    text: `<!doctype html><html><head><title>Checkout is slow</title></head><body><p>The checkout is quick again.</p>${markup}</body></html>`,
  };
}

/** What an import could write of what was read. */
const tables = [
  ...['page', 'change', 'componentGroup', 'component', 'componentClaim', 'componentStatusSpan'],
  ...['componentDay', 'incident', 'incidentUpdate', 'incidentComponent', 'template', 'importedRow'],
];

/** @returns every row of the page, its change log and what the imports noted. */
async function readTables(): Promise<Array<[string, string[]]>> {
  return Promise.all(
    tables.map(async (table): Promise<[string, string[]]> => {
      const { reader } = world.access.server.store;
      const rows = await reader.readAll<object>({ sql: `SELECT * FROM "${table}"`, values: [] });
      return [table, rows.map((row) => JSON.stringify(row)).toSorted()];
    }),
  );
}

/** @returns the text of the postmortem that readers get here. */
async function readShown(): Promise<string | undefined> {
  const { events } = await world.readPublicModel();
  return events.find(({ id }) => id === incidentId)?.postmortem?.text;
}

/** @returns the pages of incidents that were asked for. */
function listAskedIncidents(): string[] {
  return world.images.requests
    .map(({ address }) => address)
    .filter((address) => !address.endsWith('.json') && !address.includes('/cm0maint'));
}

/** Changes the incident with the postmortem at Instatus. */
function changeIncident(change: (incident: IJsonObject) => IJsonObject): void {
  const { account } = world.instatus;
  account.incidents = account.incidents.map((one) => (one.id === incidentId ? change(one) : one));
}

/** Writes the postmortem at Instatus anew. */
function changePostmortem(messageHtml: string): void {
  changeIncident((incident) => ({
    ...incident,
    updates: ((incident.updates ?? []) as readonly IJsonObject[]).map((update) =>
      update.status === 'POSTMORTEM' ? { ...update, messageHtml } : update,
    ),
  }));
}

/** Writes over the postmortem here, as a person does. */
async function writeHere(text: string | null): Promise<void> {
  await world.access.server.database.writeBatch([
    {
      sql: 'UPDATE incident SET postmortemText = ?2, postmortemPublishedAt = ?3 WHERE id = ?1',
      values: [incidentId, text, text === null ? null : 1],
    },
  ]);
}

const notShown: ReadonlyArray<[string, HostRule]> = [
  ['answers 500', (): HostAnswer => ({ status: 500 })],
  ['answers 404', (): HostAnswer => ({ status: 404 })],
  ['does not show it', (): HostAnswer => createPage('')],
];

describe('InstatusPostmortemService (F50, task 1908)', () => {
  it.each<[string, HostRule]>([
    ['does not show it', (): HostAnswer => createPage('')],
    [
      'has it only in the data of its script',
      (): HostAnswer => createPage(`<script type="application/json">"${postmortemText}"</script>`),
    ],
    [
      'has it in a script without an end',
      (): HostAnswer => createPage(`<script>const text = "<p>${postmortemText}</p>";`),
    ],
    [
      'has it only in an attribute',
      (): HostAnswer => createPage(`<div data-text="a > b ${postmortemText}"></div>`),
    ],
    ['has it only in a comment', (): HostAnswer => createPage(`<!-- ${postmortemText} -->`)],
    ['cannot be read', (): GuardedFetchProblem => GuardedFetchProblem.noAnswer],
    ['is refused', (): HostAnswer => ({ ...createPage(`<p>${postmortemText}</p>`), status: 403 })],
    [
      'leads to the front page',
      (): HostAnswer => ({
        ...createPage(`<p>${postmortemText}</p>`),
        address: `https://${pageHost}/`,
      }),
    ],
  ])('never stages a draft: the public page %s', async (_name, rule) => {
    expect(await readWith(rule)).toBeNull();

    const { importId } = await world.read();
    expect(JSON.stringify(await world.readRows())).not.toContain('A full disk');
    const { left } = await world.readFacts(importId);
    expect(left.unprovenPostmortems).toEqual({ count: 1, names: ['Checkout is slow'] });
    // The incident itself comes over.
    await world.importAll();
    const { events } = await world.readPublicModel();
    expect(events.find(({ id }) => id === incidentId)?.postmortem).toBeNull();
  });

  it('takes one that the public page shows, however it is marked up', async () => {
    const markup =
      '<div class="x">\n<p>A full&#32;disk <!-- -->slowed the\n checkout down.</p></div>';

    expect(await readWith(() => createPage(markup))).toBe(`<p>${postmortemText}</p>`);

    const { importId } = await world.read();
    const { left } = await world.readFacts(importId);
    expect(left.unprovenPostmortems).toEqual({ count: 0, names: [] });
  });

  it('takes no word that an update says too for a proof', async () => {
    const account = readInstatusAccount();
    account.incidents = account.incidents.map((incident) =>
      incident.id === incidentId
        ? {
            ...incident,
            updates: ((incident.updates ?? []) as readonly IJsonObject[]).map((update) =>
              update.status === 'POSTMORTEM' ? { ...update, messageHtml: 'quick again.' } : update,
            ),
          }
        : incident,
    );
    await world.close();
    world = await InstatusWorld.open(account);

    expect(await readWith(() => createPage(''))).toBeNull();
  });

  it('asks only for public incidents that have one, at the pace of all questions and without the key', async () => {
    const account = readInstatusAccount();
    const written = account.incidents.find(({ id }) => id === incidentId);
    const [postmortem] = ((written?.updates ?? []) as readonly IJsonObject[]).slice(-1);
    account.incidents = account.incidents.map((incident) =>
      incident.id === 'cm0privatepast00000000000'
        ? { ...incident, updates: [{ ...postmortem }] }
        : incident,
    );
    await world.close();
    world = await InstatusWorld.open(account);
    const { clock } = world.access;
    const times: number[] = [];
    world.answerIncidentPage = (): HostAnswer => {
      times.push(clock.now().getTime());
      return createPage(`<p>${postmortemText}</p>`);
    };

    await world.read();

    expect(listAskedIncidents()).toEqual([`https://${pageHost}/${incidentId}`]);
    expect(JSON.stringify(world.images.requests)).not.toContain(instatusStandInKey);
    const all = [...world.requestTimes, ...times].toSorted((a, b) => a - b);
    const gaps = all.slice(1).map((time, place) => time - (all[place] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3_000);
  });

  it('asks for no page twice after a stop', async () => {
    const account = readInstatusAccount();
    const [first] = account.incidents;
    const ids = ['a', 'b', 'c'].map((letter) => `cm0stopped${letter}00000000000000`);
    account.incidents = ids.map((id, place) => ({
      ...{ ...first, id },
      updates: ((first?.updates ?? []) as readonly IJsonObject[]).map((update) => ({
        ...{ ...update, id: `${(update.id as string).slice(0, -1)}${String(place)}` },
      })),
    }));
    await world.close();
    world = await InstatusWorld.open(account);
    const stop = new AbortController();
    world.answerIncidentPage = (path): HostAnswer => {
      if (path === `/${ids[1] ?? ''}`) stop.abort();
      return createPage(`<p>${postmortemText}</p>`);
    };

    expect((await world.read(stop.signal)).isComplete).toBe(false);
    expect((await world.read()).isComplete).toBe(true);

    expect(listAskedIncidents()).toEqual(ids.map((id) => `https://${pageHost}/${id}`));
  });

  it.each(notShown)('changes nothing here when the public page %s later', async (_name, rule) => {
    await world.importAll();
    expect(await readShown()).toBe(postmortemText);
    const before = await readTables();
    world.access.clock.advance(60_000);
    world.answerIncidentPage = rule;

    const { left } = await world.readFacts((await world.read()).importId);
    const { added, refreshed } = await world.importAll();

    expect({ added, refreshed }).toEqual({ added: [], refreshed: [] });
    expect(await readTables()).toEqual(before);
    expect(left.unprovenPostmortems).toEqual({ count: 1, names: ['Checkout is slow'] });
    expect(left.keptPostmortems).toEqual({ count: 1, names: ['Checkout is slow'] });
  });

  it('keeps it also when something else of the incident has changed', async () => {
    await world.importAll();
    changeIncident((incident) => ({ ...incident, name: 'Checkout was slow' }));
    world.answerIncidentPage = (): HostAnswer => ({ status: 500 });

    await world.importAll();

    const { events } = await world.readPublicModel();
    expect(events.find(({ id }) => id === incidentId)?.name).toBe('Checkout was slow');
    expect(await readShown()).toBe(postmortemText);
  });

  it('takes it away once Instatus itself has none any more', async () => {
    await world.importAll();
    changeIncident((incident) => ({
      ...incident,
      updates: ((incident.updates ?? []) as readonly IJsonObject[]).filter(
        ({ status }) => status !== 'POSTMORTEM',
      ),
    }));

    await world.importAll();

    expect(await readShown()).toBeUndefined();
  });

  it.each([
    ['another text', 'Written here.'],
    ['none', null],
  ])(
    'leaves %s that somebody made of it here, then and when the page shows it again',
    async (_name, text) => {
      await world.importAll();
      await writeHere(text);

      world.answerIncidentPage = (): HostAnswer => ({ status: 500 });
      await world.importAll();
      expect(await readShown()).toBe(text ?? undefined);

      world.answerIncidentPage = (): HostAnswer => createPage(`<p>${postmortemText}</p>`);
      await world.importAll();
      expect(await readShown()).toBe(text ?? undefined);
    },
  );

  it('stages nothing of a public one that readers do not see', async () => {
    const hidden = '<!-- secret one --><span hidden>secret two</span><b title="secret three"></b>';
    changePostmortem(`<p>${postmortemText}${hidden}</p>`);

    const body = await readWith(() => createPage(`<p>${postmortemText}</p>`));

    expect(body).toContain('A full disk');
    expect(JSON.stringify(await world.readRows())).not.toContain('secret');
  });

  it.each([
    ['<a href="https://example.com/secret">A full disk</a> slowed the checkout down.'],
    [`${postmortemText} <img src="https://example.com/secret.png">`],
  ])('leaves one behind with an address that the public page lacks: %s', async (html) => {
    changePostmortem(html);

    expect(await readWith(() => createPage(`<p>${postmortemText}</p>`))).toBeNull();
    expect(JSON.stringify(await world.readRows())).not.toContain('secret');

    world.access.clock.advance(1);
    world.answerIncidentPage = (): HostAnswer => createPage(`<p>${html}</p>`);
    const { importId } = await world.read();
    await world.importer.staging.discard(importId);
    expect(await readWith(() => createPage(`<p>${html}</p>`))).toContain(
      'https://example.com/secret',
    );
  });

  it('asks again after a 429 and a failure, as slowly as it is told', async () => {
    const times: number[] = [];
    const answers: HostAnswer[] = [{ status: 429, retryAfter: '45' }, { status: 503 }];

    const body = await readWith(() => {
      times.push(world.access.clock.now().getTime());
      return answers.shift() ?? createPage(`<p>${postmortemText}</p>`);
    });

    expect(body).toContain('A full disk');
    const gaps = times.slice(1).map((time, place) => time - (times[place] ?? 0));
    expect(gaps).toEqual([45_000, 10_000]);
  });

  it('notes nothing of a page that did not answer', async () => {
    const isNoted = async (): Promise<boolean> =>
      (await world.readRows()).some(
        ({ externalId, kind }) =>
          kind === ImportItemKind.publicProof && externalId.startsWith('cm0update'),
      );

    expect(await readWith(() => ({ status: 429 }))).toBeNull();
    expect(await isNoted()).toBe(false);
    const { left } = await world.readFacts((await world.read()).importId);
    expect(left.unprovenPostmortems.names).toEqual(['Checkout is slow']);

    await world.importer.staging.discard((await world.read()).importId);
    expect(await readWith(() => createPage(''))).toBeNull();
    expect(await isNoted()).toBe(true);
  });

  it('takes no page of ours for one of Instatus, once the domain leads here', async () => {
    const account = readInstatusAccount();
    account.pages = account.pages.map((page) => ({ ...page, customDomain: 'status.example.com' }));
    await world.close();
    world = await InstatusWorld.open(account);
    // Before the switch the domain is the page at Instatus.
    const { rules } = world.images;
    rules.set('status.example.com', (path) => rules.get(pageHost)?.(path) ?? { status: 404 });
    await world.importAll();
    expect(await readShown()).toBe(postmortemText);

    // Afterwards it is this one, from a store that answers 200 for whatever it lacks. The incident shows the postmortem here.
    const files = await world.publish();
    const own =
      files.get(`incidents/${incidentId}/index.html`) ?? files.get(`incidents/${incidentId}`);
    const [frontPage, notFound] = [files.get('index.html'), files.get('404.html')];
    expect(own).toContain(postmortemText);
    rules.set('status.example.com', (path) => ({
      text: path === `/${incidentId}` ? (own ?? '') : (notFound ?? frontPage ?? ''),
    }));
    world.answerIncidentPage = (): HostAnswer => createPage('');
    world.access.clock.advance(60_000);

    const { left } = await world.readFacts((await world.read()).importId);
    await world.importAll();

    expect(left.unprovenPostmortems.names).toEqual(['Checkout is slow']);
    expect(await readShown()).toBe(postmortemText);
  });
});
