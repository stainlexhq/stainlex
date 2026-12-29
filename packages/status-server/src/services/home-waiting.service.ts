import { type IEmergencyConflict, type IIncidentListEntry, IncidentState } from '@stainlex/status';

import { conflictWords } from '../constants/conflict-words.constant.js';
import { homeWords } from '../constants/home-words.constant.js';
import { incidentsInList } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IDueDowntime } from '../interfaces/i-due-downtime.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IWaitingList } from '../interfaces/i-waiting-list.js';
import { describeConflict } from './conflict-title.function.js';
import { renderDowntimeState, toDowntimePath } from './downtime-facts.function.js';
import { renderIncidentRow, renderPanel } from './incident-facts.function.js';
import type { IncidentPanelService } from './incident-panel.service.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { waiting: words } = homeWords;

/**
 * Finds what waits for a person to decide, for Home (F50, design part 2 §9.1): drafts, changes made without the admin that did
 * not fit, and downtime whose time has passed.
 */
export class HomeWaitingService {
  /**
   * @param content - reads the drafts and the changes that did not fit.
   * @param panels - draws a draft with its buttons.
   */
  constructor(
    private readonly content: IHomeScreenParts['content'],
    private readonly panels: Pick<IncidentPanelService, 'renderDraft'>,
  ) {}

  /**
   * Draws what waits.
   *
   * @param view - who looks, and the page. Only an editor gets the newest draft as readers will see it, with its buttons.
   * @param dueDowntimes - the downtime whose planned time has passed and that needs a person.
   * @returns the panels.
   */
  async renderWaiting(
    view: IHomeView,
    dueDowntimes: readonly IDueDowntime[],
  ): Promise<IWaitingList> {
    const query = { states: [IncidentState.draft], limit: incidentsInList };
    const [drafts, conflicts] = await Promise.all([
      this.content.incidents.list(view.page.id, query),
      this.content.emergencyConflicts.list(),
    ]);
    const newestDraft = view.isEditor ? await this.renderDraft(view, drafts[0]) : null;
    const listedDrafts = newestDraft === null ? drafts : drafts.slice(1);
    const rows = [
      ...conflicts.map(renderConflictRow),
      ...listedDrafts.map((draft) => renderDraftRow(view, draft)),
      ...dueDowntimes.map((dueDowntime) => renderDueRow(view, dueDowntime)),
    ];
    const empty = safeHtml`<li><p>${words.nothing}</p></li>`;
    const list = renderPanel(
      view.isEditor ? words.title : words.titleForReader,
      safeHtml`<ul class="rows">${rows.length === 0 ? empty : rows}</ul>`,
    );
    const isListShown = newestDraft === null || rows.length > 0;
    return {
      panels: safeHtml`${newestDraft ?? ''}${isListShown ? list : ''}`,
      isDoubtful: drafts.length + conflicts.length > 0,
    };
  }

  /** @returns the draft with its buttons; `null` when there is none, or somebody deleted it just now. */
  private async renderDraft(
    view: IHomeView,
    entry: IIncidentListEntry | undefined,
  ): Promise<SafeHtml | null> {
    const draft =
      entry === undefined ? null : await this.content.incidents.read(view.page.id, entry.id);
    return draft === null ? null : this.panels.renderDraft(view, draft);
  }
}

/** @returns a change that did not fit, with the way to where it is decided. */
function renderConflictRow(conflict: IEmergencyConflict): SafeHtml {
  const text = conflictWords.reason(conflict.reason);
  return safeHtml`<li class="row-long"><div><a class="row-title" href="/log#conflicts">${describeConflict(conflict)}</a><p>${text}</p></div>${renderMark('major', conflictWords.state)}</li>
`;
}

function renderDraftRow({ nowMs, zone }: IHomeView, draft: IIncidentListEntry): SafeHtml {
  const since = formatClockBeside(draft.startedAt, nowMs, zone.zoneId);
  return renderIncidentRow(draft, incidentWords.list.failingSince(since));
}

/** @returns downtime whose planned time has passed. Only an editor is told which button to press. */
function renderDueRow({ isEditor }: IHomeView, { downtime, due }: IDueDowntime): SafeHtml {
  const text = isEditor ? safeHtml`${due?.title ?? ''} ${due?.text ?? ''}` : (due?.title ?? '');
  return safeHtml`<li><div><a class="row-title" href="${toDowntimePath(downtime)}">${downtime.name}</a><p>${text}</p></div>${renderDowntimeState(downtime.state)}</li>
`;
}
