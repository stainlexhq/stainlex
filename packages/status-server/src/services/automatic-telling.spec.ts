import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import {
  addPeople,
  openTellingScreens,
  readMain,
  submitWithout,
} from '../test-support/telling-screens.spec-support.js';

const marker = 'name="action" value="automatic"';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await openTellingScreens();
  await addPeople(screens, 'whole', 30);
  await addPeople(screens, 'api', 2, 'Payments API');
});
afterEach(async () => {
  await screens.close();
});

/** @returns the address of the component and what is set. */
async function readComponent(): Promise<{ path: string; isAutomaticTold: boolean | undefined }> {
  const components = await screens.content.components.list('page');
  const component = components.find(({ name }) => name === 'Payments API');
  return {
    path: `/components/${component?.id ?? ''}`,
    isAutomaticTold: component?.isAutomaticTold,
  };
}

describe('the second switch of a component (F50, task 1796)', () => {
  it('is off until somebody turns it on, and says how many people hear of it', async () => {
    const { isAutomaticTold, path } = await readComponent();
    expect(isAutomaticTold).toBe(false);
    const html = await screens.open(path);
    expect(html).toMatch(/name="isAutomaticTold">Tell subscribers too/);
    expect(readMain(html)).toContain(
      '32 people will then be told by email before anybody of your team has read it.',
    );

    const first = await screens.submit(html, marker, { isAutomatic: 'on' });
    expect(readMain(await screens.follow(first))).toContain('Subscribers are not told of it.');
    const both = { isAutomatic: 'on', isAutomaticTold: 'on' };
    const second = await screens.submit(await screens.open(path), marker, both);
    expect(readMain(await screens.follow(second))).toContain('Subscribers are told of it.');
    expect((await readComponent()).isAutomaticTold).toBe(true);
    expect(readMain(await screens.open(path, 'viewer'))).toContain('Subscribers are told of it.');

    await submitWithout(screens, await screens.open(path), marker, {
      off: 'isAutomaticTold',
    });
    expect((await readComponent()).isAutomaticTold).toBe(false);
  });

  it('is not there while nobody can sign up, and stays as it was', async () => {
    const plain = await IncidentScreens.open();
    try {
      const [component] = await plain.content.components.list('page');
      const id = component?.id ?? '';
      const request = plain.asMember('owner');
      await plain.content.components.change(request, id, { isAutomaticTold: true });
      const html = await plain.open(`/components/${id}`);
      expect(html).not.toContain('isAutomaticTold');
      await plain.submit(html, marker, { isAutomatic: 'on' });
      const [changed] = await plain.content.components.list('page');
      expect(changed).toMatchObject({ isAutomatic: true, isAutomaticTold: true });
    } finally {
      await plain.close();
    }
  });
});
