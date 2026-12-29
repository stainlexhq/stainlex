import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IShownSpan } from './status-components-fixture.spec-support.js';

/** How bad each status is, written out here so that a wrong order in the package is noticed. */
const badness: Record<`${ComponentStatus}`, number> = {
  operational: 0,
  under_maintenance: 1,
  degraded_performance: 2,
  partial_outage: 3,
  major_outage: 4,
};

/** An incident or a downtime of the model. */
interface IModelEvent {
  isOpen: boolean;
  claims: Map<string, ComponentStatus>;
}

/**
 * What the components should show (F50, design part 1 §4.3), in plain maps: the random sequences compare the database with
 * it. It shares nothing with the package's own rule.
 */
export class ComponentModel {
  /** The status set by hand of each component. */
  readonly ownStatuses = new Map<string, ComponentStatus>();

  /** The components that are archived. */
  readonly archivedIds = new Set<string>();

  /** The incidents and the downtime. */
  readonly events = new Map<string, IModelEvent>();

  /** What each component showed. */
  readonly spans = new Map<string, IShownSpan[]>();

  /** Adds a component and what it showed first; {@link settle} then adds what it shows now. */
  addComponent(id: string, ownStatus: ComponentStatus, firstSpan: IShownSpan): void {
    this.ownStatuses.set(id, ownStatus);
    this.spans.set(id, [firstSpan]);
  }

  /** Records what each component shows from a moment on. */
  settle(atMs: number): void {
    for (const [id, spans] of this.spans) {
      const last = spans.at(-1);
      const status = this.findWorst(id);
      if (last === undefined || last.status === status) continue;
      last.endedAt = Math.max(atMs, last.startedAt);
      spans.push({ status, startedAt: last.endedAt, endedAt: null });
    }
  }

  /** @returns the worst status anything claims for a component. */
  private findWorst(id: string): ComponentStatus {
    let worst = this.ownStatuses.get(id) ?? ComponentStatus.operational;
    for (const { isOpen, claims } of this.events.values()) {
      const claimed = claims.get(id);
      if (isOpen && claimed !== undefined && badness[claimed] > badness[worst]) worst = claimed;
    }
    return worst;
  }
}
