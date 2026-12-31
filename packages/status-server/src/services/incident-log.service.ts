import {
  ChangeTargetKind,
  type IChangeRecord,
  type IIncident,
  IncidentState,
  type IStatusContentServices,
} from '@stainlex/status';

import { unpublishedEndStates, updateStates } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { renderPanel } from './incident-facts.function.js';
import { describeActor } from './incident-setback.service.js';
import { formatClockBeside, formatOtherDay } from './incident-time.function.js';
import type { MemberService } from './member.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { log: words } = incidentWords;

/** One line of the panel, before it is drawn. */
interface ILogLine {
  change: IChangeRecord;
  deed: string;
}

/** What some actions always did, whatever the state of the incident. */
const plainDeeds: ReadonlyMap<string, string> = new Map([
  ['withdrawPostmortem', words.postmortemWithdrawn],
]);

/** Tells what was done to an incident, by whom and when: what only the team sees (F50, design part 1 §4.2). */
export class IncidentLogService {
  /**
   * @param content - reads the change log.
   * @param members - knows what people are called.
   */
  constructor(
    private readonly content: IStatusContentServices,
    private readonly members: MemberService,
  ) {}

  /**
   * Draws the panel, the latest first.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident.
   * @returns the panel.
   */
  async renderLog(view: IIncidentScreenView, incident: IIncident): Promise<SafeHtml> {
    const { id: pageId } = view.page;
    const { zoneId } = view.zone;
    const target = { kind: ChangeTargetKind.incident, id: incident.id };
    const changes = await this.content.changeLog.readChangesSince({ pageId, target }, 0);
    const names = await this.members.readNames(changes.flatMap(({ actor }) => actor.id ?? []));
    const lines = this.describeDeeds(changes).toReversed();
    return renderPanel(
      incidentWords.onlyTeam,
      safeHtml`<ol class="panel-body steps">
${lines.map(({ change, deed }) => {
  const day = formatOtherDay(change.atMs, incident.startedAt, zoneId);
  const clock = formatClockBeside(change.atMs, change.atMs, zoneId);
  return safeHtml`<li><time datetime="${new Date(change.atMs).toISOString()}">${clock}</time><span><b>${describeActor(change.actor, names)}</b> ${deed}${day === null ? '' : words.onDay(day)}</span></li>
`;
})}</ol>`,
    );
  }

  /** @returns each change with what it did, which depends on the state the ones before it left. */
  private describeDeeds(changes: readonly IChangeRecord[]): ILogLine[] {
    let state = '';
    return changes.map((change) => {
      const before = state;
      state = readWritten(change, 'state') ?? state;
      return {
        change,
        deed: plainDeeds.get(change.action) ?? this.describeDeed(change, before, state),
      };
    });
  }

  private describeDeed(change: IChangeRecord, before: string, after: string): string {
    switch (change.action) {
      case 'create':
        return describeOpening(after);
      case 'addUpdate':
        return describeSaid(before, after);
      case 'editUpdate':
        return describeCorrection(change);
      case 'publishPostmortem':
        return change.replacedTexts.length === 0
          ? words.postmortemPublished
          : words.postmortemCorrected;
      default:
        // The API writes a change and what is said with it at once; what readers got is what counts.
        return before !== after || readWritten(change, 'message') !== undefined
          ? describeSaid(before, after)
          : words.changed(describeFields(change));
    }
  }
}

/** @returns what a change wrote into a field; `undefined` when it left it alone. */
function readWritten({ writtenTexts }: IChangeRecord, field: string): string | undefined {
  return writtenTexts.find(({ name }) => name === field)?.text;
}

/** @returns whether readers see an incident in this state. */
function isPublicState(state: string): boolean {
  return (updateStates as readonly string[]).includes(state);
}

/** @returns what a correction did: another text or time, or only that people are told of the update after all, or not. */
function describeCorrection(change: IChangeRecord): string {
  const isTelling = readWritten(change, 'isTellingWanted');
  const isCorrected = ['message', 'displayAt'].some(
    (name) => readWritten(change, name) !== undefined,
  );
  if (isTelling === undefined || isCorrected) return words.corrected;
  return isTelling === 'true' ? words.toldLate : words.notTold;
}

function describeOpening(state: string): string {
  if (state === String(IncidentState.resolved)) {
    return words.addedPast;
  }
  return isPublicState(state) ? words.reported : words.drafted;
}

/** @returns what an update did. */
function describeSaid(before: string, after: string): string {
  if (before === String(IncidentState.withdrawn) && after === String(IncidentState.draft)) {
    return words.returned;
  }
  return isPublicState(before) ? describeUpdate(before, after) : describeDraftUpdate(after);
}

/** @returns what an update of an incident did that readers saw before it. */
function describeUpdate(before: string, after: string): string {
  const resolved = String(IncidentState.resolved);
  if (before === after || (before !== resolved && after !== resolved)) {
    return words.posted;
  }
  return after === resolved ? words.resolved : words.reopened;
}

/** @returns what an update of a draft did. */
function describeDraftUpdate(after: string): string {
  const [withdrawn, dismissed] = unpublishedEndStates.map(String);
  if (after === withdrawn) {
    return words.withdrawn;
  }
  if (after === dismissed) {
    return words.dismissed;
  }
  if (!isPublicState(after)) {
    return words.draftChanged;
  }
  return after === String(IncidentState.resolved) ? words.publishedPast : words.published;
}

/** @returns what a change to the incident itself changed, such as `the name and the start`. */
function describeFields({ writtenTexts }: IChangeRecord): string {
  const fields: ReadonlyMap<string, string> = new Map(Object.entries(words.fields));
  const changed = writtenTexts.flatMap(({ name }) => fields.get(name) ?? []);
  return changed.length === 0 ? words.changedSomething : changed.join(incidentWords.conflict.and);
}
