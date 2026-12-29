import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IPublicPageSettings } from '../interfaces/i-public-page-settings.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteComponentFigures } from '../interfaces/i-site-component-figures.js';
import type { ISiteComponentRow } from '../interfaces/i-site-component-row.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventRow } from '../interfaces/i-site-event-row.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import type { ISiteFigures } from '../interfaces/i-site-figures.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteModelSource } from '../interfaces/i-site-model-source.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';
import type { ISiteRows } from '../interfaces/i-site-rows.js';
import type { ISiteUpdateRow } from '../interfaces/i-site-update-row.js';
import type { ISiteUptime } from '../interfaces/i-site-uptime.js';
import type { IStoredStatusChange } from '../interfaces/i-stored-status-change.js';

/** The rows of the 90 days by the component they are of, each list in the order of the rows. */
interface IComponentHistory {
  spans: ReadonlyMap<string, ISiteRows['spans']>;
  importedDays: ReadonlyMap<string, ISiteRows['importedDays']>;
}

/** What the team wrote about its page. */
type PageWords = Pick<ISitePage, 'headline' | 'description' | 'links' | 'isHiddenFromSearch'>;

/** The page's colours and images. */
type PageLook = Pick<ISitePage, 'theme' | 'accentColour' | 'logoKey' | 'faviconKey'>;

/**
 * Makes the public model from the page's rows (F50, design part 1 §5.3): the one door through which anything becomes
 * public.
 *
 * @remarks
 * **Every field is copied by its name.** Never spread a row, a setting or a figure into the model, and never copy one and
 * delete from it: a field added there later would then be public by itself.
 *
 * It is pure: the same source gives the same model, with every list in the order of the rows.
 */
export class SiteModelMapperService {
  /**
   * Makes the model.
   *
   * @param source - the rows, what was worked out from them, and what the publishing pass adds.
   * @returns the model.
   * @throws Error when a component on the page has no figures.
   */
  mapSiteModel({ rows, days, figures, edition }: ISiteModelSource): ISiteModel {
    const storedFileIds = new Set(edition.emergencyFileIds);
    // Looked up once for each component, of which there can be 1,100.
    const history: IComponentHistory = {
      spans: Map.groupBy(rows.spans, ({ componentId }) => componentId),
      importedDays: Map.groupBy(rows.importedDays, ({ componentId }) => componentId),
    };
    return {
      schemaVersion: siteModelVersion,
      serial: edition.serial,
      changedAtMs: edition.changedAtMs,
      days: { firstDay: days.firstDay, lastDay: days.lastDay },
      overallStatus: figures.overallStatus,
      page: this.mapPage(rows.page, edition.publicUrl),
      groups: rows.groups.map((group) => ({
        id: group.id,
        name: group.name,
        description: group.description,
        position: group.position,
        createdAtMs: group.createdAtMs,
        updatedAtMs: group.updatedAtMs,
      })),
      components: rows.components
        .filter(({ archivedAtMs }) => archivedAtMs === null)
        .map((component) => this.mapComponent(component, history, figures.components)),
      events: this.mapEvents(rows),
      emergencyIds: rows.heldEmergencyIds.filter((id) => storedFileIds.has(id)),
    };
  }

  /** Makes the page's name and look, with the default of each setting nobody made. */
  private mapPage(row: ISitePageRow, publicUrl: string): ISitePage {
    const settings = JSON.parse(row.settingsJson) as IPublicPageSettings;
    return {
      id: row.id,
      name: row.name,
      url: publicUrl.endsWith('/') ? publicUrl.slice(0, -1) : publicUrl,
      timeZone: row.timeZone,
      ...this.mapWords(settings),
      ...this.mapLook(settings),
    };
  }

  /** Copies the settings that are words, by name. */
  private mapWords(settings: IPublicPageSettings): PageWords {
    return {
      headline: settings.headline ?? null,
      description: settings.description ?? null,
      links: (settings.links ?? []).map(({ label, url }) => ({ label, url })),
      isHiddenFromSearch: settings.isHiddenFromSearch ?? false,
    };
  }

  /** Copies the settings of the look, by name. */
  private mapLook(settings: IPublicPageSettings): PageLook {
    return {
      theme: settings.theme ?? PageTheme.dark,
      accentColour: settings.accentColour ?? null,
      logoKey: settings.logoKey ?? null,
      faviconKey: settings.faviconKey ?? null,
    };
  }

  /** Makes one component on the page. */
  private mapComponent(
    row: ISiteComponentRow,
    history: IComponentHistory,
    figuresById: ISiteFigures['components'],
  ): ISiteComponent {
    const figures = figuresById.get(row.id);
    if (figures === undefined) throw new Error(`The component ${row.id} has no figures.`);
    return {
      id: row.id,
      groupId: row.groupId,
      name: row.name,
      description: row.description,
      position: row.position,
      startDate: row.startDate,
      createdAtMs: row.createdAtMs,
      updatedAtMs: row.updatedAtMs,
      shownStatus: figures.shownStatus,
      ownStatus: row.ownStatus,
      isShownOnlyWhenDegraded: row.isShownOnlyWhenDegraded === 1,
      uptime: row.isUptimeShown === 1 ? this.mapUptime(row.id, history, figures) : null,
    };
  }

  /** Makes a component's 90 days. */
  private mapUptime(
    componentId: string,
    { spans, importedDays }: IComponentHistory,
    { uptimePercent, runs }: ISiteComponentFigures,
  ): ISiteUptime {
    return {
      uptimePercent,
      runs: runs.map(({ firstDay, dayCount, status }) => ({ firstDay, dayCount, status })),
      spans: (spans.get(componentId) ?? []).map(({ status, startedAtMs, endedAtMs }) => ({
        status,
        startedAtMs,
        endedAtMs,
      })),
      importedDays: (importedDays.get(componentId) ?? []).map(
        ({ day, majorSeconds, partialSeconds }) => ({ day, majorSeconds, partialSeconds }),
      ),
    };
  }

  /**
   * Makes the events with their updates. A component that left the page keeps its name in them.
   *
   * @param rows - the page's rows, with the events wanted.
   * @returns the events, in the order of their rows.
   */
  mapEvents(rows: ISiteRows): ISiteEvent[] {
    const componentsByEvent = Map.groupBy(rows.eventComponents, ({ eventId }) => eventId);
    const updatesByEvent = Map.groupBy(rows.updates, ({ eventId }) => eventId);
    return rows.events.map((event) => {
      const claims = new Map(
        componentsByEvent.get(event.id)?.map(({ componentId, status }) => [componentId, status]),
      );
      return {
        ...this.mapEventFacts(event),
        components: rows.components.flatMap(({ id, name }) => {
          const status = claims.get(id);
          return status === undefined ? [] : [{ componentId: id, name, status }];
        }),
        updates: (updatesByEvent.get(event.id) ?? []).map((update) =>
          this.mapUpdate(update, rows.components),
        ),
      };
    });
  }

  /** Makes what an event says besides its components and updates. */
  private mapEventFacts(row: ISiteEventRow): Omit<ISiteEvent, 'components' | 'updates'> {
    const { postmortemText: text, postmortemPublishedAtMs: publishedAtMs } = row;
    return {
      id: row.id,
      kind: row.kind,
      state: row.state,
      name: row.name,
      impact: row.impact,
      publishedAtMs: row.publishedAtMs,
      updatedAtMs: row.updatedAtMs,
      startedAtMs: row.startedAtMs,
      monitoringAtMs: row.monitoringAtMs,
      resolvedAtMs: row.resolvedAtMs,
      scheduledForMs: row.scheduledForMs,
      scheduledUntilMs: row.scheduledUntilMs,
      postmortem: text === null || publishedAtMs === null ? null : { text, publishedAtMs },
    };
  }

  /** Makes one public update. */
  private mapUpdate(
    row: ISiteUpdateRow,
    components: readonly ISiteComponentRow[],
  ): ISiteEventUpdate {
    const stored = JSON.parse(row.componentsJson) as readonly IStoredStatusChange[];
    const changes = new Map(stored.map((change) => [change.id, change]));
    return {
      id: row.id,
      state: row.state,
      text: row.text,
      displayAtMs: row.displayAtMs,
      createdAtMs: row.createdAtMs,
      editedAtMs: row.editedAtMs,
      components: components.flatMap(({ id, name }) => {
        const change = changes.get(id);
        if (change === undefined) return [];
        const { oldStatus, newStatus } = change;
        return [{ componentId: id, name, oldStatus, newStatus }];
      }),
    };
  }
}
