import { fullDatabasePageId } from '@stainlex/status/test-support/full-database';
import { readTables } from '@stainlex/status/test-support/private-strings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { createSender, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { FullAdmin } from '../test-support/full-admin.spec-support.js';
import { testEmailConfig } from '../test-support/mail-test-world.spec-support.js';
import { type IPressedForm, readPressedForms } from '../test-support/sent-page.spec-support.js';
import { FakeMailer, subscriberOrigin } from '../test-support/subscriber-world.spec-support.js';
import { formTokenField } from './admin-form.service.js';

/** One table as it was before the walk. */
interface ISavedTable {
  /** Its name. */
  table: string;
  /** Its rows. */
  rows: ReadonlyArray<Record<string, string | number | null>>;
}

/** What a program, an old tab or a slip can make of one field, by the word for it. */
const oddities: ReadonlyMap<string, (form: FormData, name: string) => void> = new Map([
  ['left out', (form: FormData, name: string): void => form.delete(name)],
  ['sent twice', (form: FormData, name: string): void => form.append(name, 'another')],
  ['too long', (form: FormData, name: string): void => form.set(name, 'x'.repeat(20_000))],
  ['no word of ours', (form: FormData, name: string): void => form.set(name, 'a\u0000 %zz [](((')],
  ['a number below zero', (form: FormData, name: string): void => form.set(name, '-1')],
  ['a file', (form: FormData, name: string): void => form.set(name, new File(['x'], 'a.png'))],
]);

/** What a person types where a form does nothing without it. */
const typedTexts: Readonly<Record<string, string>> = {
  addresses: 'https://status.vendor.example.com',
  text: 'example.com',
};

let admin: FullAdmin;
let send: ITestServer['send'];
let cookie: string;
let formToken: string;
let savedTables: ISavedTable[];
const failures: string[] = [];

/** Signs the owner in, after which the database is as each form finds it. */
async function startAsOwner(): Promise<void> {
  failures.length = 0;
  cookie = await admin.access.signIn(MemberRole.owner);
  ({ formToken } = await admin.access.readMember(cookie));
  await admin.clearLimits();
  const { database } = admin.access.server;
  savedTables = await Promise.all(
    (await readTables(database)).map(async (table) => ({
      table,
      rows: await database.readAll<ISavedTable['rows'][number]>({
        sql: `SELECT * FROM "${table}"`,
        values: [],
      }),
    })),
  );
}

/** Undoes what a form has changed, so that each finds the same page. */
async function putBack(): Promise<void> {
  await admin.access.server.database.writeBatch([
    ...savedTables.map(({ table }) => ({ sql: `DELETE FROM "${table}"`, values: [] })),
    ...savedTables.flatMap(({ table, rows }) =>
      rows.map((row) => {
        const places = Object.keys(row).map((_, place) => `?${String(place + 1)}`);
        return {
          sql: `INSERT INTO "${table}" (${Object.keys(row).join()}) VALUES (${places.join()})`,
          values: Object.values(row),
        };
      }),
    ),
  ]);
}

/** Opens every screen that a link leads to, from Home on. @returns their HTML. */
async function openLinkedScreens(): Promise<string[]> {
  const paths = new Set(['/']);
  const screens: string[] = [];
  // A set gives what is added to it during the loop, too.
  for (const path of paths) {
    await admin.clearLimits();
    const response = await send({ path, cookie });
    const html = await response.text();
    if (!response.ok) continue;
    screens.push(html);
    for (const [, address = ''] of html.matchAll(/ href="(\/[^"#]*)/g)) {
      // The reference of the API has an address for each call, and one form for all of them.
      if (!/^\/(?:assets|api)\b/.test(address)) paths.add(address.replaceAll('&amp;', '&'));
    }
  }
  return screens;
}

/** Sends a form, after a change to it. @returns the answer. */
async function press(
  { path, form }: IPressedForm,
  change?: (sent: FormData) => void,
): Promise<string> {
  await putBack();
  const sent = new FormData();
  form.forEach((value, name) => sent.append(name, value));
  Object.entries(typedTexts).forEach(([name, text]) => {
    if (sent.has(name)) sent.set(name, text);
  });
  sent.set(formTokenField, formToken);
  change?.(sent);
  const response = await send({ method: 'POST', path, cookie, form: sent });
  return response.text();
}

/** @returns a name for what a form does, the same for every incident, component and place in a list. */
function nameDeed({ path, form }: IPressedForm): string {
  const pressed = [...form].at(-1)?.join(' ') ?? '';
  const [screen = ''] = path.replace(/\/(?!new\b|test\b|groups\b)[\w-]{12,}/, '/<id>').split('?');
  return `${screen} ${form.get('action') ?? pressed.replace(/:.*$/, '')}`;
}

/** Sends a form once for each odd kind of a field, and notes which of them failed. */
async function tryOddities(form: IPressedForm, name: string): Promise<void> {
  for (const [oddity, change] of oddities) {
    const countBefore = failures.length;
    await press(form, (sent) => {
      change(sent, name);
    });
    if (failures.length > countBefore) {
      failures.push(`${nameDeed(form)}, ${name}: ${oddity}`);
    }
  }
}

/** @returns the fields of a form to try, by a name that is the same for every component and check. */
function listFields(pressed: IPressedForm): ReadonlyMap<string, string> {
  const names = [...pressed.form.keys()].filter((name) => name !== formTokenField);
  return new Map(names.map((name) => [`${nameDeed(pressed)}, ${name.replace(/-.*$/, '')}`, name]));
}

/** Sends each form as it is, and with each of its fields made odd. @returns the deeds that were tried. */
async function walkForms(screens: readonly string[]): Promise<ReadonlySet<string>> {
  const forms = screens.flatMap(readPressedForms);
  const deeds = new Set<string>();
  const triedFields = new Set<string>();
  // The forms of the answers come behind those of the screens.
  for (const form of forms) {
    if (form.path === '/sign-out') continue;
    const deed = nameDeed(form);
    if (!deeds.has(deed)) forms.push(...readPressedForms(await press(form)));
    deeds.add(deed);
    for (const [field, name] of listFields(form)) {
      if (!triedFields.has(field)) await tryOddities(form, name);
      triedFields.add(field);
    }
  }
  return deeds;
}

describe('every form of the admin with fields that no form of ours sends (F50, task 1775)', () => {
  beforeAll(async () => {
    admin = await FullAdmin.open();
    const handler = await admin.buildHandler({
      reportFailure: (line) => void failures.push(line),
      ...{ email: testEmailConfig, subscriberUrl: subscriberOrigin },
      mail: { mailer: new FakeMailer(), runAfterAnswer: (): void => undefined },
    });
    send = createSender(handler);
    // The rows are taken out and put back table by table.
    await admin.access.server.database.readAll({ sql: 'PRAGMA foreign_keys = OFF', values: [] });
  });

  afterAll(async () => {
    await admin.access.close();
  });

  it('answers a field that is left out, doubled, too long or of another kind, and never fails', async () => {
    await startAsOwner();
    const deeds = await walkForms(await openLinkedScreens());

    expect(failures).toEqual([]);
    // Those that came with Core, and that a walk which lost its way would not find.
    expect([...deeds]).toEqual(
      expect.arrayContaining([
        ...['/subscribers export', '/subscribers find', '/subscribers delete'],
        ...['/subscribers/test send', '/templates create', '/incidents/<id> publishPostmortem'],
        ...['/status-hub lookUp', '/status-hub add', '/status-hub/<id> save', '/import read'],
      ]),
    );
  });

  it('answers the same on the Home of a page that was restored', async () => {
    const { access } = admin;
    const marks = access.buildServerModule().createRestoreMarkService(access.server.store);
    await marks.markRestored(fullDatabasePageId);
    // A restore ends every session.
    await startAsOwner();
    const home = await (await send({ path: '/', cookie })).text();
    const deeds = await walkForms([home]);

    expect(failures).toEqual([]);
    expect(deeds.size).toBeGreaterThan(0);
  });
});
