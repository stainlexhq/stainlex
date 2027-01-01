import { createStatusModule, type IStatusEmailConfig } from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';

import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import { fillForm, IncidentScreens } from './incident-screens.spec-support.js';
import { readWords } from './sent-page.spec-support.js';
import { mailSender, passMailTest, subscriberOrigin } from './subscriber-world.spec-support.js';

/** `email` of the test. */
const email: IStatusEmailConfig = { ...mailSender, perSecond: 10, perDay: 50_000 };

/** What the host sets so that people can sign up for emails. */
export const signUpOptions: Partial<IAdminHandlerOptions> = {
  email,
  subscriberUrl: subscriberOrigin,
};

/**
 * Opens the admin of a page whose people can be told.
 *
 * @param isTestPassed - whether a test email has passed.
 */
export async function openTellingScreens(isTestPassed = true): Promise<IncidentScreens> {
  const screens = await IncidentScreens.open(signUpOptions);
  if (isTestPassed) await passMailTest(screens.access.server.store, email);
  return screens;
}

/** Runs one statement on the database of the page. */
export async function runSql(
  { access }: IncidentScreens,
  sql: string,
  values: ReadonlyArray<string | number> = [],
): Promise<void> {
  await access.server.database.writeBatch([{ sql, values: [...values] }]);
}

/** Adds so many people who follow some components; without any, the whole page. */
export async function addPeople(
  screens: IncidentScreens,
  prefix: string,
  count: number,
  ...componentNames: readonly string[]
): Promise<void> {
  await runSql(
    screens,
    `WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < ?2)
  INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  SELECT ?1 || value, 'page', 'email', ?1 || value || '@example.com', ?1 || value, 'active', ?3, ?1 || value, 0, '{}' FROM number`,
    [prefix, count, Number(componentNames.length === 0)],
  );
  for (const name of componentNames) {
    await runSql(
      screens,
      `INSERT INTO subscriberComponent (subscriberId, componentId)
  SELECT subscriber.id, component.id FROM subscriber, component WHERE subscriber.addressHash GLOB ?1 || '[0-9]*' AND component.name = ?2`,
      [prefix, name],
    );
  }
}

/** Lets the notices go to people, as a server does each second. */
export async function release({ access }: IncidentScreens): Promise<void> {
  const { store } = access.server;
  await runReleased(access.parts, store);
}

/** Makes the deliveries of everything that waits, as if the page were up to date. */
async function runReleased(
  parts: IncidentScreens['access']['parts'],
  store: IncidentScreens['access']['server']['store'],
): Promise<void> {
  await store.outsideWrites.write([
    {
      sql: `INSERT INTO publication (pageId, publisherId, publishedRevision) VALUES ('page', 'test', 1000)
  ON CONFLICT (pageId) DO UPDATE SET publishedRevision = 1000`,
      values: [],
    },
  ]);
  const clockServices = createStatusModule(parts).createClockServices(store, new SettableGate());
  await clockServices.noticeRelease.releaseDue('page');
}

/** @returns who has a message, by what it is about: `update-id person`. */
export async function readRecipients({ access }: IncidentScreens): Promise<string[]> {
  const rows = await access.server.database.readAll<{ line: string }>({
    sql: `SELECT occasion || ' ' || subscriberId AS line FROM delivery JOIN notice ON notice.id = noticeId ORDER BY 1`,
    values: [],
  });
  return rows.map(({ line }) => line);
}

/** @returns how many people were told of anything. */
export async function countRecipients(screens: IncidentScreens): Promise<number> {
  return new Set((await readRecipients(screens)).map((line) => line.split(' ')[1])).size;
}

/** Fills in a form, turns the boxes off that `off` names, and sends it without a script. */
export function submitWithout(
  screens: IncidentScreens,
  html: string,
  marker: string,
  { off, ...values }: Readonly<Record<string, string>> & { readonly off: string },
): Promise<Response> {
  const { path, form } = fillForm(html, marker, values);
  off.split(' ').forEach((name) => {
    form.delete(name);
  });
  return screens.send(path, form);
}

/** @returns what a person reads on a screen, without the menu. */
export function readMain(html: string): string {
  return readWords(html.slice(html.indexOf('<main')));
}
