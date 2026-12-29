import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deleteDraft, readDraft, saveDraft } from '../browser/draft-store.js';
import {
  countPlanned,
  findComponentId,
  newDowntimeMarker,
} from '../test-support/downtime-screens.spec-support.js';
import { fillForm, IncidentScreens } from '../test-support/incident-screens.spec-support.js';

const dayMs = 86_400_000;

/** @returns a store like the browser's, over a map. */
function createStore(kept: Map<string, string>): Parameters<typeof readDraft>[0] {
  return {
    getItem: (name) => kept.get(name) ?? null,
    setItem: (name, text) => void kept.set(name, text),
    removeItem: (name) => void kept.delete(name),
  };
}

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

describe('what somebody typed into the downtime form (F50, task 1752)', () => {
  it('keeps what I typed after a lost signal', async () => {
    const kept = new Map<string, string>();
    const store = createStore(kept);
    const part = await findComponentId(screens, 'Payments API');
    const values = { name: 'Database upgrade', part, message: 'Mine' };
    const { path, form } = fillForm(await screens.open('/downtime/new'), newDowntimeMarker, values);
    saveDraft(store, 'downtime editor', [...form], 0);
    // The server gets it, but its answer is lost on the way.
    await screens.send(path, form);

    const fields = readDraft(store, 'downtime editor', dayMs) ?? [];
    const html = await screens.open('/downtime/new');
    const again = fillForm(html, newDowntimeMarker, Object.fromEntries(fields));

    expect(Object.fromEntries(again.form)).toMatchObject(values);
    expect((await screens.send(path, again.form)).status).toBe(303);
    expect(await countPlanned(screens)).toBe(1);
    expect([...kept.values()].join('')).not.toContain('formToken');
  });

  it('forgets it once it is sent, and after a day', () => {
    const store = createStore(new Map());
    saveDraft(store, 'downtime', [['name', 'Upgrade']], 0);

    expect(readDraft(store, 'downtime', dayMs + 1)).toBeNull();
    deleteDraft(store, 'downtime');
    expect(readDraft(store, 'downtime', 0)).toBeNull();
  });
});
