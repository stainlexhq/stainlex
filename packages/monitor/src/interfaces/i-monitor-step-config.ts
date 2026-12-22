import type { JsonValue } from '@stainlex/config';

import type { IMonitorAssertionConfig } from './i-monitor-assertion-config.js';
import type { IMonitorConditionConfig } from './i-monitor-condition-config.js';
import type { IMonitorExtractionConfig } from './i-monitor-extraction-config.js';
import type { IMonitorRequestConfig } from './i-monitor-request-config.js';
import type { IMonitorStepScriptsConfig } from './i-monitor-step-scripts-config.js';
import type { IUnconvertedStep } from './i-unconverted-step.js';

/**
 * One step of a check (F48, appendix A.2). Exactly one of `request`, `call`, `pause`, `use`, `if` and `unconverted` is
 * set.
 */
export interface IMonitorStepConfig {
  /** A label for reports. */
  name?: string;
  /** A free-text note. */
  note?: string;
  /** A raw request. */
  request?: IMonitorRequestConfig;
  /** An SDK-model operation, such as `cards.retrieve` or `accounts.cards.list`. */
  call?: string;
  /** Arguments of `call`, by the SDK's parameter names; string values are templates. */
  with?: Record<string, JsonValue>;
  /** A wait, `/^\d+s$/`, from `1s` to `180s`. */
  pause?: string;
  /**
   * Another check, by name, whose steps run here inline with this check's variables and environment; what they
   * extract is visible to the steps after this one. A `use` step carries only `variables`, `name` and `note`.
   */
  use?: string;
  /**
   * On a `use` step only: variables set once the used steps have run, each a template read then, so
   * `ownerMail: "{{mailFromResult}}"` makes a value the used check extracted visible under another name.
   */
  variables?: Record<string, string>;
  /**
   * A condition block (M17 appendix §A.5): `steps` run only when this comparison holds, decided once per attempt when
   * the block is reached. A block carries only `if`, `steps`, `name` and `note`.
   */
  if?: IMonitorConditionConfig;
  /** On an `if` step only: 1 to 100 steps of any kind but another `if`, run when the condition holds. */
  steps?: IMonitorStepConfig[];
  /**
   * An importer marker (M17 design 2 §8.6, appendix §A.5): a source step that did not convert, written where it was.
   * It never runs; the step is `skipped`. It carries only `name` and `note` beside it.
   */
  unconverted?: IUnconvertedStep;
  /** This step's timeout in milliseconds, replacing the check's. */
  timeoutMs?: number;
  /** Assertions on the response. */
  assert?: IMonitorAssertionConfig[];
  /** Values stored for later steps. */
  extract?: IMonitorExtractionConfig[];
  /** Scripts around the step. */
  scripts?: IMonitorStepScriptsConfig;
}
