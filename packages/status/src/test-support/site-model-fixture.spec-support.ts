import { OverallStatus } from '../enums/overall-status.enum.js';
import type { ISiteComponentFigures } from '../interfaces/i-site-component-figures.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteRows } from '../interfaces/i-site-rows.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { LinkedPageStateService } from '../services/linked-page-state.service.js';
import { SchemaStepService } from '../services/schema-step.service.js';
import { SiteModelMapperService } from '../services/site-model-mapper.service.js';
import { SiteRowsService } from '../services/site-rows.service.js';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
  fullDatabaseWindow,
} from './full-database.spec-support.js';
import { SettableClock } from './status-store-fixture.spec-support.js';

/** How the tests of the public model get their databases. */
export interface ISiteModelDatabases {
  /** Opens a new database with its tables and no rows. */
  openWithTables: () => Promise<IStatusDatabase>;
  /** Opens a new database that holds everything. */
  openFull: () => Promise<IStatusDatabase>;
}

/**
 * Adds the ways to open a database that the tests share.
 *
 * @param openEmpty - opens a new database without a table.
 * @returns the ways.
 */
export function buildDatabases(openEmpty: () => Promise<IStatusDatabase>): ISiteModelDatabases {
  /** Opens a database and gives it its tables. */
  async function openWithTables(): Promise<IStatusDatabase> {
    const database = await openEmpty();
    await new SchemaStepService(database, new SettableClock()).applyPendingSteps();
    return database;
  }
  return {
    openWithTables,
    openFull: async (): Promise<IStatusDatabase> => {
      const database = await openWithTables();
      await fillFullDatabase(database);
      return database;
    },
  };
}

/** The names of a model's events, for a test about which are in it. */
export function listEventIds({ events }: ISiteModel): string[] {
  return events.map(({ id }) => id);
}

/** Stands in for the services that work out the figures (tasks 1724 and 1728). */
function buildFigures(rows: ISiteRows): Map<string, ISiteComponentFigures> {
  return new Map(
    rows.spans
      .filter(({ endedAtMs }) => endedAtMs === null)
      .map(({ componentId, status }) => [
        componentId,
        {
          shownStatus: status,
          uptimePercent: 99.99,
          runs: [{ firstDay: '2026-12-29', dayCount: 1, status }],
        },
      ]),
  );
}

/** Makes the model of the full database's page. */
export async function buildModel(reader: IStatusReader): Promise<ISiteModel> {
  const rows = await new SiteRowsService(reader).readRows(fullDatabasePageId, fullDatabaseWindow);
  if (rows === null) throw new Error('The test has no page.');
  const clock = new SettableClock();
  clock.nowMs = fullDatabaseTimes.updateAt;
  const states = new LinkedPageStateService(clock);
  return new SiteModelMapperService().mapSiteModel({
    rows,
    linkedPages: new Map(
      rows.linkedPages.map((row) => [row.id, states.resolve(row.isRead === 1, row)]),
    ),
    days: fullDatabaseWindow,
    figures: {
      overallStatus: OverallStatus.minorServiceOutage,
      components: buildFigures(rows),
    },
    provedMailSender: null,
    edition: {
      serial: 12,
      changedAtMs: fullDatabaseTimes.updateAt,
      publicUrl: 'https://status.example.com/',
      emergencyFileIds: ['joined000001', 'waiting00001', 'decided00001', 'taken0000001'],
    },
  });
}
