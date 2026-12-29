import { pageWords } from '../constants/page-words.constant.js';
import type { ILocalDay } from '../interfaces/i-local-day.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IUptimeFigures } from '../interfaces/i-uptime-figures.js';
import type { IUptimeMonth } from '../interfaces/i-uptime-month.js';
import { formatPercent } from './format-percent.function.js';
import { renderPageHero } from './page-hero.function.js';
import type { PageShellService } from './page-shell.service.js';
import type { PageTimeService } from './page-time.service.js';
import { renderDescription, renderPartSections } from './part-sections.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { listVisibleComponents } from './visible-components.function.js';

const words = pageWords.uptimeByMonth;

/**
 * Draws `uptime`: each part's uptime by month (F50, SP-22).
 *
 * @remarks
 * It covers the whole days of the model. Today is left out: the model does not say how much of it has passed, and the same
 * model must give the same page.
 */
export class UptimePageService {
  /**
   * @param shell - draws the frame.
   * @param time - writes days and months.
   * @param figures - works out the uptime of days and months.
   */
  constructor(
    private readonly shell: PageShellService,
    private readonly time: PageTimeService,
    private readonly figures: IUptimeFigures,
  ) {}

  /**
   * @param model - the public model.
   * @param assets - the files the page loads.
   * @returns the whole document.
   */
  renderUptimePage(model: ISiteModel, assets: IPageAssetKeys): SafeHtml {
    const components = listVisibleComponents(model.components).filter(
      ({ uptime }) => uptime !== null,
    );
    const { firstDay, lastDay } = model.days;
    const firstText = this.time.formatDayWithYear(firstDay);
    const lastText = this.time.formatDayWithYear(this.time.addDays(lastDay, -1));
    const hasUptime = components.length > 0;
    return this.shell.renderPage({
      model,
      assets,
      title: words.title,
      navigationPath: 'uptime',
      isFinal: false,
      changedAtMs: model.changedAtMs,
      content: safeHtml`${renderPageHero({ title: words.title, lede: hasUptime ? words.wholeDays(firstText, lastText) : words.notShown })}
<div class="container status-main" data-status-key="page">
${hasUptime ? this.renderParts(model, components) : ''}</div>
`,
    });
  }

  /** @returns the panel with a row for each part, and the months over the figures. */
  private renderParts(model: ISiteModel, components: readonly ISiteComponent[]): SafeHtml {
    const days = this.cutWholeDays(model);
    const months = [...new Set(days.map(({ date }) => this.time.toMonth(date)))];
    const names = months.map(
      (month) => safeHtml`<span class="figure">${this.time.formatShortMonth(month)}</span> `,
    );
    return safeHtml`<section class="panel" data-status-key="parts" aria-labelledby="parts">
<div class="panel-header"><h2 class="panel-title" id="parts">${pageWords.parts.title}</h2> <span class="uptime-months uptime-month-names" aria-hidden="true">${names}</span></div>
${renderPartSections(model.groups, components, (component, heading) =>
  this.renderPart(component, days, heading),
)}<p class="panel-footer">${words.howItCounts}</p>
</section>
`;
  }

  /** @returns one part: its name and a figure for each month. */
  private renderPart(
    component: ISiteComponent,
    days: readonly ILocalDay[],
    heading: 'h3' | 'h4',
  ): SafeHtml {
    const { description, id, name } = component;
    const months = this.workOutMonths(component, days);
    return safeHtml`<li class="part part-with-months" data-status-key="part:${id}">
<${heading} class="part-name">${name}${renderDescription(description)}</${heading}>
<span class="uptime-months">${months.map((month) => this.renderMonth(month))}</span>
</li>
`;
  }

  /** @returns the figure of a month, after the month's name, which is seen only where no names stand over the figures. */
  private renderMonth({ month, percent }: IUptimeMonth): SafeHtml {
    const figure =
      percent === null
        ? safeHtml`<span aria-hidden="true">–</span><span class="hidden-text">${words.noInformation}</span>`
        : formatPercent(percent);
    return safeHtml`<span class="figure"><span class="uptime-month">${this.time.formatShortMonth(month)} </span>${figure}</span> `;
  }

  /** @returns the days the model covers without today, as moments in the page's zone. */
  private cutWholeDays({ days, page }: ISiteModel): ILocalDay[] {
    // Noon in UTC is on the last day, or on the one after it in the far east; either way the days before it are whole.
    const noon = Date.parse(`${days.lastDay}T12:00:00Z`);
    return this.figures.localTimes
      .cutDaysSince(days.firstDay, noon, page.timeZone)
      .filter(({ date }) => date < days.lastDay);
  }

  /** @returns a part's uptime in each month. */
  private workOutMonths(
    { startDate, uptime }: ISiteComponent,
    days: readonly ILocalDay[],
  ): IUptimeMonth[] {
    const { uptimeDays, uptimes } = this.figures;
    const spans = (uptime?.spans ?? []).map(({ endedAtMs, startedAtMs, status }) => {
      return { status, startedAt: startedAtMs, endedAt: endedAtMs };
    });
    const history = { startDate, spans, storedDays: uptime?.importedDays ?? [] };
    return uptimes.workOutMonths(uptimeDays.workOutDays(history, days));
  }
}
