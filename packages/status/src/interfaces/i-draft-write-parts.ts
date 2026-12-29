import type { DraftCoverService } from '../services/draft-cover.service.js';
import type { DraftRuleService } from '../services/draft-rule.service.js';
import type { IncidentService } from '../services/incident.service.js';
import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { IStatusModuleParts } from './i-status-module-parts.js';

/** What prepares the monitor's drafts (F50, design part 2 §6.4). */
export interface IDraftWriteParts extends IStatusModuleParts {
  /** Changes the page. */
  incidents: IncidentService;
  /** Finds what covers a failure. */
  covers: DraftCoverService;
  /** Says whether something may happen by itself. */
  gate: ICatchUpGate;
  /** Decides what is to be done. */
  rules: DraftRuleService;
}
