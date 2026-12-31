import { writeFile } from 'node:fs/promises';

import { createStainlexCore, CryptoRandom, SystemClock } from '@stainlex/core';
import {
  ChangeActorKind,
  type IContentRequest,
  IncidentState,
  type IStatusContentServices,
  type IStatusDatabase,
  SchemaStepService,
} from '@stainlex/status';
import { fillFullDatabase } from '@stainlex/status/test-support/full-database';

import { hashText } from '../../packages/status-server/src/services/hash-text.function.js';

const dayMs = 86_400_000;

/** The page's id, which is public. */
export const seededPageId = 'acmeacmeacme';

/** A key of the admin's API that may write. */
export const apiKey = 'MarkedPrivateApiKey';

/** The planned downtime of the page. */
export const plannedDowntimeName = 'Database upgrade';

/** The tables whose rows the page itself brings. Those of people, keys, sessions, sign-ins and the monitor's feed keep their marks. */
const contentTables = [
  // What somebody chose names a component of the page that goes.
  'subscriberComponent',
  ...['signal', 'incidentUpdate', 'incidentComponent', 'incident', 'componentCheck'],
  ...['componentClaim', 'componentDay', 'componentStatusSpan', 'component', 'componentGroup'],
  ...['change', 'publication', 'emergencyEntry', 'lease', 'stoppedPart', 'page'],
];

/** Makes the requests of one person, each with an id of its own. */
function createRequests(): () => IContentRequest {
  let count = 0;
  return () => {
    count += 1;
    return {
      change: {
        id: `MarkedPrivateChange${String(count)}`,
        pageId: seededPageId,
        actor: { kind: ChangeActorKind.member, id: 'MarkedPrivateMemberId' },
      },
      seenRevision: null,
    };
  };
}

/** Puts on the page what readers may see: three components, an incident of last month and a planned downtime. */
async function addPublicContent(
  { downtimes, incidents, pageSettings }: IStatusContentServices,
  nextRequest: () => IContentRequest,
): Promise<void> {
  const nowMs = Date.now();
  await pageSettings.create(nextRequest(), {
    ...{ name: 'Acme', timeZone: 'Europe/London', suppressionKey: 'MarkedPrivateSuppressionKey' },
    componentNames: ['Payments', 'Webhooks', 'Dashboard'],
  });
  await incidents.open(nextRequest(), {
    ...{ name: 'Reports were slow', state: IncidentState.resolved, message: 'It is over.' },
    ...{ startedAt: nowMs - 30 * dayMs, displayAt: nowMs - 30 * dayMs + 3_600_000 },
  });
  await downtimes.open(nextRequest(), {
    ...{ name: plannedDowntimeName, message: 'We move to a larger database.' },
    ...{ scheduledFor: nowMs + 20 * dayMs, scheduledUntil: nowMs + 20 * dayMs + 3_600_000 },
  });
}

/** Adds what no reader may see, each text with a mark: a draft with a note, an archived component, the name of a check and a key. */
async function addPrivateContent(
  { components, incidents }: IStatusContentServices,
  nextRequest: () => IContentRequest,
  database: IStatusDatabase,
): Promise<void> {
  // Only the monitor makes drafts.
  const { change, seenRevision } = nextRequest();
  const byMonitor = { ...change, actor: { kind: ChangeActorKind.monitor, id: null } };
  await incidents.open(
    { change: byMonitor, seenRevision },
    {
      ...{ name: 'MarkedPrivateDraftName', state: IncidentState.draft },
      ...{ message: 'MarkedPrivateDraftText', metadataJson: '{"note":"MarkedPrivateNote"}' },
    },
  );
  await components.create(nextRequest(), { name: 'MarkedPrivateComponent' });
  const [archived, payments] = await Promise.all(
    ['MarkedPrivateComponent', 'Payments'].map((name) => readComponentId(database, name)),
  );
  await components.archive(nextRequest(), archived ?? '');
  await database.writeBatch([
    // Without an owner the admin answers nobody, and a key works no longer than the person who made it.
    { sql: 'UPDATE member SET disabledAt = NULL', values: [] },
    {
      sql: "INSERT INTO componentCheck (componentId, checkName) VALUES (?1, 'MarkedPrivateCheck')",
      values: [payments ?? ''],
    },
    {
      sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt)
  VALUES ('MarkedPrivateKeyId', 'MarkedPrivateKeyName', ?1, 'write', 'MarkedPrivateMemberId', ?2, ?3)`,
      values: [await hashText(apiKey), Date.now(), Date.now() + dayMs],
    },
  ]);
}

async function readComponentId(database: IStatusDatabase, name: string): Promise<string> {
  const [row] = await database.readAll<{ id: string }>({
    sql: 'SELECT id FROM component WHERE name = ?1',
    values: [name],
  });
  return row?.id ?? '';
}

/**
 * Makes the database of a page that was never published (F50, task 1743). A test seed stands in for the set-up screens (X-3).
 *
 * @remarks
 * Every private value in it has a mark that `findPrivateStrings` finds: those of people, keys and sessions by the repo's full
 * database, and the rest here.
 *
 * @param filePath - where it goes.
 */
export async function makePageDatabase(filePath: string): Promise<void> {
  const clock = new SystemClock();
  const status = await createStainlexCore({ clock, random: new CryptoRandom() }).loadStatus();
  await writeFile(filePath, '');
  const database = await status.openDatabase(filePath);
  try {
    await new SchemaStepService(database, clock).applyPendingSteps();
    await fillFullDatabase(database);
    await database.writeBatch(
      contentTables.map((table) => ({ sql: `DELETE FROM ${table}`, values: [] })),
    );
    const { statusModule } = status;
    const content = statusModule.createContentServices(statusModule.createStore(database));
    const nextRequest = createRequests();
    await addPublicContent(content, nextRequest);
    await addPrivateContent(content, nextRequest, database);
  } finally {
    database.close();
  }
}
