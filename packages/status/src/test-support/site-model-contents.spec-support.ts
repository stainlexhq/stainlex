import { Ajv } from 'ajv';
import { expect, it } from 'vitest';

import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { siteModelSchema } from '../schemas/site-model.schema.js';
import { fullDatabasePageId, fullDatabaseTimes } from './full-database.spec-support.js';
import { buildModel, type ISiteModelDatabases } from './site-model-fixture.spec-support.js';

const isSiteModel = new Ajv().compile<ISiteModel>(siteModelSchema);
const { outageAt, updateAt, pastAt, pastEndAt, plannedAt, plannedEndAt, madeAt } =
  fullDatabaseTimes;

/** The page, its look and its lists. */
export function definePageTests({ openFull }: ISiteModelDatabases): void {
  it('holds the page, its look and its components', async () => {
    const model = await buildModel(await openFull());

    expect(isSiteModel(model), JSON.stringify(isSiteModel.errors)).toBe(true);
    expect(model).toMatchObject({
      ...{ schemaVersion: siteModelVersion, serial: 12, changedAtMs: updateAt },
      days: { firstDay: '2026-10-01', lastDay: '2026-12-29' },
      overallStatus: OverallStatus.minorServiceOutage,
    });
    expect(model.page).toEqual({
      ...{ id: fullDatabasePageId, name: 'Larkmoor', url: 'https://status.example.com' },
      ...{ timeZone: 'Etc/UTC', headline: 'Larkmoor status' },
      description: 'How our services are doing.',
      links: [
        { label: 'Help', url: 'https://help.example.com' },
        { label: 'Mail us', url: 'mailto:help@example.com' },
      ],
      ...{ theme: 'auto', accentColour: '#0c7552', logoKey: 'assets/logo1.png' },
      ...{ darkLogoKey: 'assets/logo2.png', faviconKey: 'assets/icon1.ico' },
      ...{ isNameInLogo: true, isHiddenFromSearch: true, isPoweredByHidden: true },
      customCss: ':root { --status-radius: 2px; }',
      customHeaderHtml: '<header>Larkmoor</header>',
      customFooterHtml: '<footer>Bye</footer>',
      linkedPagesTitle: 'Our suppliers',
    });
    expect(model.groups).toEqual([
      {
        ...{ id: 'payments0001', name: 'Payments', description: 'Money', position: 2 },
        ...{ createdAtMs: madeAt, updatedAtMs: madeAt + 1 },
      },
    ]);
    expect(model.components.map(({ id }) => id)).toEqual([
      ...['webhooks0001', 'paymentsapi1', 'sandbox00001'],
    ]);
  });

  it('has the defaults of a page without settings', async () => {
    const database = await openFull();
    await database.writeBatch([{ sql: "UPDATE page SET settingsJson = '{}'", values: [] }]);
    const { page } = await buildModel(database);

    expect(page).toMatchObject({
      ...{ headline: null, description: null, links: [], theme: 'dark', accentColour: null },
      ...{ logoKey: null, darkLogoKey: null, faviconKey: null, isHiddenFromSearch: false },
      ...{ isNameInLogo: false, isPoweredByHidden: false, customCss: null },
      ...{ customHeaderHtml: null, customFooterHtml: null, linkedPagesTitle: null },
    });
  });

  it('names the emergency files it holds, and neither a waiting nor a deleted one', async () => {
    const { emergencyIds } = await buildModel(await openFull());

    expect(emergencyIds).toEqual(['decided00001', 'joined000001', 'taken0000001']);
  });
}

/** What the list of other status pages says (F50, task 1855). */
export function defineLinkedPageTests({ openFull }: ISiteModelDatabases): void {
  it('holds the list of other status pages, and what was read last as something that was', async () => {
    const { linkedPages } = await buildModel(await openFull());

    expect(linkedPages).toEqual([
      {
        ...{ id: 'supplier0001', name: 'Supplier', url: 'https://status.example.com' },
        ...{ groupName: 'Suppliers', position: 0, logoKey: 'assets/supplier1.png' },
        ...{ createdAtMs: madeAt, updatedAtMs: madeAt },
        ...{ state: 'unknown', sinceMs: pastEndAt, stateBefore: 'operational' },
      },
    ]);
  });
}

/** What a component says. */
export function defineUptimeTests({ openFull }: ISiteModelDatabases): void {
  it('holds the 90 days of a component, and none when its uptime is not shown', async () => {
    const { components } = await buildModel(await openFull());

    expect(components[0]).toEqual({
      ...{ id: 'webhooks0001', groupId: null, name: 'Webhooks', description: null, position: 1 },
      ...{ startDate: '2026-11-01', createdAtMs: madeAt, updatedAtMs: madeAt },
      shownStatus: ComponentStatus.degradedPerformance,
      ownStatus: ComponentStatus.operational,
      isShownOnlyWhenDegraded: false,
      uptime: {
        uptimePercent: 99.99,
        runs: [
          { firstDay: '2026-12-29', dayCount: 1, status: ComponentStatus.degradedPerformance },
        ],
        spans: [
          {
            ...{ status: ComponentStatus.operational, startedAtMs: madeAt + 1 },
            endedAtMs: outageAt,
          },
          {
            ...{ status: ComponentStatus.degradedPerformance, startedAtMs: outageAt },
            endedAtMs: null,
          },
        ],
        importedDays: [{ day: '2026-10-03', majorSeconds: 60, partialSeconds: 5 }],
      },
    });
    expect(components[2]).toMatchObject({ uptime: null, isShownOnlyWhenDegraded: true });
  });
}

/** What an event says. */
export function defineEventTests({ openFull }: ISiteModelDatabases): void {
  it('holds an open incident with its components and updates', async () => {
    const { events } = await buildModel(await openFull());

    expect(events[1]).toEqual({
      ...{ id: 'outage000001', kind: 'incident', state: 'identified', impact: 'major' },
      ...{ name: 'Some card payments are failing', publishedAtMs: outageAt },
      ...{ updatedAtMs: updateAt, startedAtMs: outageAt, monitoringAtMs: null },
      ...{ resolvedAtMs: null, scheduledForMs: null, scheduledUntilMs: null, postmortem: null },
      components: [
        { componentId: 'webhooks0001', name: 'Webhooks', status: 'degraded_performance' },
        { componentId: 'paymentsapi1', name: 'Payments API', status: 'partial_outage' },
      ],
      updates: [
        {
          ...{ id: 'update000002', state: 'identified', text: 'A **server** stopped.' },
          ...{ displayAtMs: updateAt, createdAtMs: updateAt, editedAtMs: null, components: [] },
        },
        {
          ...{ id: 'update000001', state: 'investigating', text: 'We are looking into it.' },
          ...{ displayAtMs: outageAt, createdAtMs: outageAt, editedAtMs: updateAt },
          components: [
            {
              ...{ componentId: 'webhooks0001', name: 'Webhooks', oldStatus: 'operational' },
              newStatus: 'degraded_performance',
            },
            {
              ...{ componentId: 'paymentsapi1', name: 'Payments API', oldStatus: 'operational' },
              newStatus: 'partial_outage',
            },
          ],
        },
      ],
    });
  });

  it('holds planned downtime, a postmortem, and the name of a component that left the page', async () => {
    const { events } = await buildModel(await openFull());

    expect(events[0]).toMatchObject({
      ...{ kind: 'maintenance', state: 'scheduled', impact: 'maintenance' },
      ...{ scheduledForMs: plannedAt, scheduledUntilMs: plannedEndAt },
    });
    expect(events[2]).toMatchObject({
      ...{ publishedAtMs: pastAt, monitoringAtMs: pastAt + 1, resolvedAtMs: pastEndAt },
      postmortem: { text: 'A search index was rebuilt.', publishedAtMs: pastEndAt + 1 },
      components: [{ componentId: 'oldreports01', name: 'Old reports' }],
    });
  });
}
