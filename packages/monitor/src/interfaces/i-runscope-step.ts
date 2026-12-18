import type { JsonValue } from '@stainlex/config';

import type { IRunscopeAssertion } from './i-runscope-assertion.js';
import type { IRunscopeAuth } from './i-runscope-auth.js';
import type { IRunscopeMultipartPart } from './i-runscope-multipart-part.js';
import type { IRunscopeScript } from './i-runscope-script.js';
import type { IRunscopeVariable } from './i-runscope-variable.js';

/**
 * One step of a Runscope test export (raw 10 section 1.4), keys as the vendor writes them.
 *
 * @remarks
 * Only `step_type` is required: a `pause`, `condition` or `subtest` step carries few of the others. Any key not
 * listed is kept on the parsed object and reported by JSON Pointer (`IRunscopeImportSource.unknownFields`).
 */
export interface IRunscopeStep {
  /**
   * The step type: `request`, and per raw 10 section 1.2 `pause`, `condition`, `subtest` and `ghost`
   * (`ghost-inspector` in RS-API).
   */
  step_type: string;
  /** The HTTP method; request steps. */
  method?: string;
  /** The URL, with `{{var}}` references; request steps. */
  url?: string;
  /** The step's note. */
  note?: string;
  /** The raw request body. */
  body?: string;
  /** Form fields, field name to values. The value shape is UNCONFIRMED (`shape:step.form`). */
  form?: Record<string, string[]>;
  /**
   * Multipart parts. Added by the API detail (raw 10 section 1.4); the part shape is UNCONFIRMED. A real export may
   * write `null`, read as absent.
   */
  multipart_form?: IRunscopeMultipartPart[] | null;
  /** Query arguments, name to values. The value shape is UNCONFIRMED (`shape:step.args`); `null` is read as absent. */
  args?: Record<string, string[]> | null;
  /** The step's auth. */
  auth?: IRunscopeAuth;
  /** A copy of `auth.username` a real export writes beside `auth`; not read, since `auth` holds the same value. */
  'auth.username'?: string;
  /** A copy of `auth.password` a real export writes beside `auth`; not read, since `auth` holds the same value. */
  'auth.password'?: string;
  /**
   * Request headers, name to values. The value shape is UNCONFIRMED (`shape:step.headers`); real exports write an
   * array, and some a plain string.
   */
  headers?: Record<string, string | string[]>;
  /** The URL fragment. */
  fragment?: string;
  /** Whether the step is skipped. Added by the API detail (raw 10 section 1.4). */
  skipped?: boolean;
  /** The pause length in seconds. UNCONFIRMED (`step.field:duration`). */
  duration?: number;
  /**
   * A condition's left value, with `{{var}}` references.
   * From RS-API; UNCONFIRMED by an export (`step.field:left_value`).
   */
  left_value?: string;
  /**
   * A condition's comparison name, as an assertion's.
   * From RS-API; UNCONFIRMED by an export (`step.field:comparison`).
   */
  comparison?: string;
  /**
   * A condition's right value; `null` is read as absent.
   * From RS-API; UNCONFIRMED by an export (`step.field:right_value`).
   */
  right_value?: string | null;
  /**
   * A condition's embedded steps, any type but another condition. From RS-API; UNCONFIRMED
   * (`step.field:steps`).
   */
  steps?: IRunscopeStep[];
  /** The variable extractions. */
  variables?: IRunscopeVariable[];
  /** The assertions. */
  assertions?: IRunscopeAssertion[];
  /** The after-response scripts: each the script text, as a real export writes it, or a `{ value }` object. */
  scripts?: Array<string | IRunscopeScript>;
  /** The before-request scripts, in either form `scripts` takes. Added by the API detail (raw 10 section 1.4). */
  before_scripts?: Array<string | IRunscopeScript>;
  /** A subtest's test: the uuid in that test's `trigger_url`. Confirmed by a real export (2026-12-12). */
  test_uuid?: string;
  /** A subtest's bucket key. */
  bucket_key?: string;
  /** The environment a subtest runs in; `''` when it shares the caller's. */
  environment_uuid?: string;
  /** Whether a subtest runs in the caller's environment. */
  use_parent_environment?: boolean;
  /** A subtest's parameters; a real export writes `[]`, so their shape is UNCONFIRMED. */
  params?: JsonValue[];
  /** A subtest's trigger token; a real export writes `null`. */
  trigger_token?: string | null;
}
