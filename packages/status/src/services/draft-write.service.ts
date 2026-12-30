import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ComponentStatus } from '../enums/component-status.enum.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { DraftNotDueException } from '../exceptions/draft-not-due.exception.js';
import { EditedMeanwhileException } from '../exceptions/edited-meanwhile.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { IContentWriteCondition } from '../interfaces/i-content-write-condition.js';
import type { IDraftFacts } from '../interfaces/i-draft-facts.js';
import type { DraftStep } from '../interfaces/i-draft-step.js';
import type { IDraftWriteParts } from '../interfaces/i-draft-write-parts.js';
import type { ISignalLink } from '../interfaces/i-signal-link.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { DecideAddition } from '../interfaces/i-write-addition.js';
import { readDraftFacts } from './read-draft-facts.function.js';
import { createStatusId } from './status-id.function.js';

/** How bad the checks say it is, by component. */
type Statuses = ReadonlyMap<string, ComponentStatus | null>;

/**
 * Prepares, changes and withdraws the monitor's drafts, and publishes and resolves what is on automatic (F50, design part 2
 * §6.4 to §6.6).
 *
 * @remarks
 * What is to be done is decided again inside each write, on the page as it is then. So a person who was faster always wins,
 * and two servers make one draft.
 */
export class DraftWriteService {
  private readonly clock: IClock;

  private readonly random: IRandom;

  /**
   * @param store - reads the facts, and keeps which incident a signal belongs to.
   * @param parts - what decides, and what changes the page.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly parts: IDraftWriteParts,
  ) {
    this.clock = parts.clock;
    this.random = parts.random;
  }

  /**
   * Does what the states of the components ask for.
   *
   * @param pageId - the page.
   * @param signals - what the checks say this minute; their states are in the database already.
   * @returns once every draft was looked at. When one of them failed, the others are done first, and then it rejects.
   */
  async followSignals(pageId: string, signals: readonly IComponentSignal[]): Promise<void> {
    const { covers, gate, rules } = this.parts;
    const statuses = new Map(signals.map(({ componentId, status }) => [componentId, status]));
    const atMs = this.clock.now().getTime();
    const context = { reader: this.store.reader, atMs };
    const facts = await readDraftFacts(context, pageId, statuses, gate);
    const links = covers.listNewLinks(facts);
    if (links.length > 0) await this.store.outsideWrites.write(links.map(toLinkStatement));
    const failures: unknown[] = [];
    for (const step of rules.listSteps(facts)) {
      try {
        await this.takeStep(pageId, step, statuses);
      } catch (error) {
        if (!isOvertaken(error)) failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  private takeStep(pageId: string, step: DraftStep, statuses: Statuses): Promise<IChangeRecord> {
    const { incidents } = this.parts;
    const actor = { kind: ChangeActorKind.monitor, id: null };
    const change = { id: createStatusId(this.random), pageId, actor };
    const request = { seenRevision: null, change };
    if (step.incidentId === null) {
      const id = createStatusId(this.random);
      const decide = this.decideAgain(pageId, step, statuses, id);
      return incidents.open(request, { ...step.fields, id }, decide);
    }
    const { incidentId, fields } = step;
    const decide = this.decideAgain(pageId, step, statuses, incidentId);
    return fields.state === IncidentState.draft
      ? incidents.change(request, incidentId, fields, decide)
      : incidents.update(request, incidentId, fields, decide);
  }

  /** @returns what refuses a step that the page or the checks do not ask for any more, and ties the signals to the draft. */
  private decideAgain(
    pageId: string,
    step: DraftStep,
    statuses: Statuses,
    incidentId: string,
  ): DecideAddition {
    const wanted = JSON.stringify(step);
    return async (context) => {
      const facts = await readDraftFacts(context, pageId, statuses, this.parts.gate);
      const steps = this.parts.rules.listSteps(facts);
      if (!steps.some((candidate) => JSON.stringify(candidate) === wanted)) {
        throw new DraftNotDueException();
      }
      const links = step.componentIds.map((componentId) => ({ componentId, incidentId }));
      const statements = [...links.map(toLinkStatement), ...toNoteStatements(step, incidentId)];
      return { statements, conditions: [toCondition(facts, step)] };
    };
  }
}

/** @returns the statement that ties a signal to its incident, unless that was deleted just now. */
function toLinkStatement({ componentId, incidentId }: ISignalLink): IStatusStatement {
  return {
    sql: `UPDATE signal SET incidentId = ?2 WHERE componentId = ?1
  AND EXISTS (SELECT 1 FROM incident WHERE id = ?2)`,
    values: [componentId, incidentId],
  };
}

/** @returns what is kept beside a step: that a draft waits for the catch-up, and that an incident counts for the day. */
function toNoteStatements(step: DraftStep, incidentId: string): IStatusStatement[] {
  const waiting = {
    sql: `UPDATE incident SET teamRemindersJson = json_object('isWaitingForCatchUp', json('true')) WHERE id = ?1`,
    values: [incidentId],
  };
  const counting = {
    sql: `UPDATE signal SET automaticCount = CASE WHEN automaticDay = ?2 THEN automaticCount + 1 ELSE 1 END, automaticDay = ?2
  WHERE componentId IN (SELECT value FROM json_each(?1))`,
    values: [JSON.stringify(step.componentIds), step.countedDay ?? null],
  };
  const isWaiting = step.incidentId === null && step.isWaitingForCatchUp === true;
  return [...(isWaiting ? [waiting] : []), ...(step.countedDay === undefined ? [] : [counting])];
}

/** @returns that the signals behind a step are still as the decision saw them: they are outside the page content. */
function toCondition({ components }: IDraftFacts, step: DraftStep): IContentWriteCondition {
  const seen = components
    .filter(({ componentId }) => step.componentIds.includes(componentId))
    .map(({ componentId, state, failingSince }) => ({ componentId, state, failingSince }));
  return {
    sql: `NOT EXISTS (SELECT 1 FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 FROM signal
    WHERE componentId = json_each.value ->> 'componentId' AND state = json_each.value ->> 'state'
      AND failingSince IS json_each.value ->> 'failingSince'))`,
    values: [JSON.stringify(seen)],
  };
}

/** @returns whether a step was not taken because something else came first. The next minute looks at it again. */
function isOvertaken(error: unknown): boolean {
  return (
    error instanceof DraftNotDueException ||
    error instanceof TargetMissingException ||
    error instanceof EditedMeanwhileException
  );
}
