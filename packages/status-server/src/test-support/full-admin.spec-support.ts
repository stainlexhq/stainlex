import {
  EmergencyAction,
  type EmergencyFile,
  type IDowntimeSteps,
  IncidentState,
  type IStatusDatabase,
} from '@stainlex/status';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
} from '@stainlex/status/test-support/full-database';
import { toHostileText } from '@stainlex/status/test-support/hostile-rows';
import { readTables } from '@stainlex/status/test-support/private-strings';

import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import type { Route } from '../interfaces/i-route.js';
import { hashText } from '../services/hash-text.function.js';
import type { RequestHandlerService } from '../services/request-handler.service.js';
import { AdminAccess, createSender, type ITestRequest } from './admin-access.spec-support.js';
import { createDoctorSources } from './doctor-world.spec-support.js';
import { FakeHttpRequester } from './tick-world.spec-support.js';

const dayMs = 86_400_000;

const { plannedAt, plannedEndAt } = fullDatabaseTimes;

/** The steps of the planned downtime: a screen that shows them reads them, so a mark cannot stand there. */
const plannedSteps: IDowntimeSteps = {
  start: { dueAt: plannedAt, isOn: true, doneAt: null },
  claim: { dueAt: plannedAt, isOn: true, doneAt: null },
  end: { dueAt: plannedEndAt, isOn: true, doneAt: null },
  release: { dueAt: plannedEndAt, isOn: true, doneAt: null },
  telling: { isReminding: true, isTellingStart: true, isTellingEnd: true },
};

/** The team's images under names that the admin gives, since it serves no other. */
const imageKeys = {
  logoKey: `assets/${'1'.repeat(32)}.png`,
  darkLogoKey: `assets/${'2'.repeat(32)}.png`,
  faviconKey: `assets/${'3'.repeat(32)}.ico`,
};

/** One API key of the test. */
interface ITestApiKey {
  /** What a call sends; the key's id is the same with `key-` before it. */
  secret: string;
  /** `apiToken.scope`. */
  scope: string;
  /** How long it works from now on; less than zero for a key that is over. */
  lifetimeMs: number;
  /** Whether an owner has ended it. */
  isRevoked: boolean;
}

const testKeys: readonly ITestApiKey[] = [
  { secret: 'read', scope: 'read', lifetimeMs: dayMs, isRevoked: false },
  { secret: 'write', scope: 'write', lifetimeMs: dayMs, isRevoked: false },
  { secret: 'admin', scope: 'admin', lifetimeMs: dayMs, isRevoked: false },
  { secret: 'over', scope: 'admin', lifetimeMs: -1, isRevoked: false },
  { secret: 'ended', scope: 'admin', lifetimeMs: dayMs, isRevoked: true },
];

/**
 * An admin over a database with a row in every table (F50, task 1775), with one more person of each role and an API key of
 * each scope. The security tests walk its routes, so a new route, table or column is in them without a word.
 */
export class FullAdmin {
  private constructor(
    /** The database, the clock and the sessions. */
    readonly access: AdminAccess,
    /** Every private value of the database. */
    readonly marks: readonly string[],
  ) {}

  /**
   * Opens one; close `access` after the test.
   *
   * @param changeRows - changes the full database before the people and the keys of the test join.
   */
  static async open(
    changeRows: (database: IStatusDatabase) => Promise<void> = () => Promise.resolve(),
  ): Promise<FullAdmin> {
    const access = await AdminAccess.open([]);
    const nowMs = fullDatabaseTimes.updateAt + 180_000;
    access.clock.advance(nowMs - access.clock.now().getTime());
    const { database } = access.server;
    const marks = await fillFullDatabase(database);
    await changeRows(database);
    // What servers did before would keep this one from publishing.
    const past = ['publication', 'lease', 'stoppedPart'].map((table) => `DELETE FROM ${table}`);
    await database.writeBatch([
      ...past.map((sql) => ({ sql, values: [] })),
      {
        sql: "UPDATE incident SET stepsJson = ?1 WHERE kind = 'maintenance'",
        values: [JSON.stringify(plannedSteps)],
      },
    ]);
    await plantEmergencyFiles(database, access.clock.now());
    await addImages(access);
    await database.writeBatch(
      Object.values(MemberRole).map((role) => ({
        sql: 'INSERT INTO member (id, name, email, role, createdAt) VALUES (?1, ?1, ?2, ?1, 0)',
        values: [role, `${role}@example.com`],
      })),
    );
    for (const { secret, scope, lifetimeMs, isRevoked } of testKeys) {
      await database.writeBatch([
        {
          sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt, revokedAt)
            VALUES (?1, ?1, ?2, ?3, 'owner', 0, ?4, ?5)`,
          values: [
            ...[`key-${secret}`, await hashText(secret), scope],
            ...[nowMs + lifetimeMs, isRevoked ? nowMs - 1 : null],
          ],
        },
      ]);
    }
    return new FullAdmin(access, marks);
  }

  /**
   * Builds the admin with everything a host can give it, so that no route is missing.
   *
   * @param options - what the host sets otherwise.
   */
  buildHandler(options: Partial<IAdminHandlerOptions> = {}): Promise<RequestHandlerService> {
    const { access } = this;
    const doctor = createDoctorSources(access.server.store.reader, new FakeHttpRequester());
    return access.buildAdminHandler({ doctor, hasBackups: true, ...options });
  }

  /** Forgets every count, so that a walk of any length stays within the limits. */
  async clearLimits(): Promise<void> {
    await this.access.server.database.writeBatch([{ sql: 'DELETE FROM rateCount', values: [] }]);
  }

  /**
   * Opens every GET route as somebody who may, with every id of the database where an address has one.
   *
   * @param handler - the admin.
   * @returns the answer of each address, by its route.
   */
  async openEveryScreen(handler: RequestHandlerService): Promise<Map<Route, IOpenedAddress[]>> {
    const send = createSender(handler);
    const cookie = await this.access.signIn(MemberRole.owner);
    const ids = await this.listIds();
    const opened = new Map<Route, IOpenedAddress[]>();
    for (const route of handler.routes.filter(({ method }) => method === 'GET')) {
      await this.clearLimits();
      const answers: IOpenedAddress[] = [];
      for (const path of toAddresses(route, ids)) {
        const headers = { Authorization: 'Bearer admin' };
        const request: ITestRequest =
          route.role === 'apiKey' ? { path, headers } : { path, cookie };
        const response = await send(request);
        answers.push({ path, response, body: await response.text() });
      }
      opened.set(route, answers);
    }
    return opened;
  }

  /** @returns every id of the database. */
  private async listIds(): Promise<string[]> {
    const { database } = this.access.server;
    const ids: string[] = [];
    for (const table of await readTables(database)) {
      const columns = await database.readAll<{ name: string }>({
        sql: "SELECT name FROM pragma_table_info(?1) WHERE name = 'id'",
        values: [table],
      });
      if (columns.length > 0) {
        const rows = await database.readAll<{ id: string }>({
          sql: `SELECT id FROM "${table}"`,
          values: [],
        });
        ids.push(...rows.map(({ id }) => id));
      }
    }
    return [...new Set(ids)];
  }
}

/** What the admin answered at one address. */
export interface IOpenedAddress {
  /** The address, without its host. */
  path: string;
  /** The answer, its body read. */
  response: Response;
  /** Its text. */
  body: string;
}

/** @returns the addresses of a route: one for each id, where it has one. */
function toAddresses({ path }: Route, ids: readonly string[]): string[] {
  const address = path.replace('<pageId>', fullDatabasePageId);
  return address.includes('<id>')
    ? ids.map((id) => address.replace('<id>', encodeURIComponent(id)))
    : [address.replace(/<[^>]*>/g, 'x')];
}

/**
 * Lets two changes wait for a person that a stranger with the store's key has planted in `emergency/`: one that can be read and
 * one that cannot. Every text in them would run a script if it were not escaped.
 */
async function plantEmergencyFiles(database: IStatusDatabase, now: Date): Promise<void> {
  const file: EmergencyFile = {
    ...{ schemaVersion: 1, id: 'planted00001', at: now.toISOString(), pageId: fullDatabasePageId },
    ...{ generator: toHostileText('emergency.generator'), incidentId: 'planted00002' },
    action: EmergencyAction.openIncident,
    fields: {
      ...{ name: toHostileText('emergency.name'), state: IncidentState.investigating },
      ...{ message: toHostileText('emergency.message'), components: [] },
    },
  };
  const documents = [file, toHostileText('emergency.unreadable')];
  await database.writeBatch(
    documents.map((document, place) => ({
      sql: `INSERT INTO emergencyEntry (id, state, reason, documentJson, seenAt) VALUES (?1, 'conflict', ?2, ?3, ?4)`,
      values: [
        ...[`planted0000${String(place)}`, toHostileText('emergency.reason')],
        ...[JSON.stringify(document), now.getTime()],
      ],
    })),
  );
}

/** Puts the team's images into the store and into the settings. */
async function addImages({ publishTarget, server }: AdminAccess): Promise<void> {
  const options = { contentType: 'image/png', cacheControl: 'no-store' };
  for (const [setting, key] of Object.entries(imageKeys)) {
    await publishTarget.write(key, new Uint8Array([1]), options);
    await server.database.writeBatch([
      {
        sql: 'UPDATE page SET settingsJson = json_set(settingsJson, ?1, ?2)',
        values: [`$.${setting}`, key],
      },
    ]);
  }
}
