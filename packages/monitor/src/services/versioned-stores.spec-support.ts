import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayFigures } from '../interfaces/i-check-day-figures.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedRead } from '../interfaces/i-status-feed-read.js';
import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { parseCheckDayText, toCheckDayText } from './check-day-text.function.js';
import { parseMonitorStateText, toMonitorStateText } from './monitor-state-text.function.js';
import { parseStatusFeedText, toStatusFeedText } from './status-feed-text.function.js';

const written: IMonitorStateWriteOutcome = { isWritten: true, problem: null, isConflict: false };
const conflicted: IMonitorStateWriteOutcome = {
  isWritten: false,
  problem: 'it changed since it was read',
  isConflict: true,
};

/**
 * What a store does with a write: keeps it, fails it, takes no more of them for now, keeps it and loses the answer, or
 * never answers.
 */
export type StoreBehaviour = 'keep' | 'fail' | 'throttle' | 'loseAnswer' | 'hang';

/** One write a store was asked for: when, in milliseconds after the spec's start, and how many are under way. */
export interface IStoreWrite {
  afterMs: number;
  inFlight: number;
}

/** What the stores, the network and the specs share: the start instant and whether the host killed the run. */
export class SpecHost {
  readonly startedAtMs = Date.now();

  /** Once set, no call of the killed run is ever answered. */
  isKilled = false;

  /** Milliseconds since the spec's start. */
  elapsedMs(): number {
    return Date.now() - this.startedAtMs;
  }
}

/** One stored text with a revision that a write must name, as Cloud Storage's generation or S3's ETag. */
class VersionedText {
  text: string | null = null;

  version = 0;

  get revision(): string | null {
    return this.text === null ? null : `v${this.version}`;
  }

  /** Replaces the text when `revision` is the stored one. */
  replace(text: string, revision: string | null): IMonitorStateWriteOutcome {
    if (revision !== this.revision) {
      return conflicted;
    }
    this.version += 1;
    this.text = text;
    return { ...written, revision: this.revision };
  }
}

/** The writes of one store: their times, and what each comes to by its number. */
class WriteScript {
  readonly writes: IStoreWrite[] = [];

  private inFlight = 0;

  /**
   * @param host - tells the time and whether the run was killed.
   * @param behaviours - what each write does, in order; `keep` after the last.
   * @param durationMs - how long a write takes.
   */
  constructor(
    private readonly host: SpecHost,
    readonly behaviours: StoreBehaviour[] = [],
    public durationMs = 0,
  ) {}

  /** Makes one write as the script says. */
  async run(write: () => IMonitorStateWriteOutcome): Promise<IMonitorStateWriteOutcome> {
    const behaviour = this.behaviours[this.writes.length] ?? 'keep';
    this.inFlight += 1;
    this.writes.push({ afterMs: this.host.elapsedMs(), inFlight: this.inFlight });
    if (this.host.isKilled || behaviour === 'hang') {
      return new Promise(() => undefined);
    }
    if (this.durationMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, this.durationMs);
      });
    }
    this.inFlight -= 1;
    if (behaviour === 'fail') {
      throw new Error('the store answered 503');
    }
    if (behaviour === 'throttle') {
      return { isWritten: false, problem: 'too many writes', isConflict: false, isThrottled: true };
    }
    const outcome = write();
    return behaviour === 'loseAnswer'
      ? { isWritten: false, problem: 'the connection was reset', isConflict: false }
      : outcome;
  }
}

/** A state store with revisions, held in memory. */
export class VersionedStateStore implements IMonitorStateStore {
  readonly stored = new VersionedText();

  readonly script: WriteScript;

  private readonly validate = new AjvCompilingValidatorSource().state();

  constructor(host: SpecHost, checks: IMonitorCheckState[] = []) {
    this.script = new WriteScript(host);
    this.stored.replace(toMonitorStateText({ schemaVersion: 1, checks }), null);
  }

  /** The stored state, checked against the state file's own schema. */
  get state(): IMonitorState {
    const { state, problem } = parseMonitorStateText(this.stored.text ?? '', this.validate);
    if (problem !== null) {
      throw new Error(problem);
    }
    return state;
  }

  read(): Promise<IMonitorStateRead> {
    return Promise.resolve({ state: this.state, problem: null, revision: this.stored.revision });
  }

  write(
    _path: string,
    state: IMonitorState,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.script.run(() => this.stored.replace(toMonitorStateText(state), revision));
  }
}

/** One location's run history with a revision on its summary, and the claims every location shares, held in memory. */
export class VersionedHistoryStore implements IRunHistoryStore, IAlertClaimStore {
  /** The claims made, oldest first. */
  readonly claims: IAlertClaim[] = [];

  /** The other locations' summaries. */
  readonly otherSummaries: IRunHistorySummary[] = [];

  readonly records = new Map<string, IRunHistoryRecord>();

  readonly details = new Map<string, IRunFailureDetail>();

  readonly summary = new VersionedText();

  /** The daily files by UTC day. */
  readonly days = new Map<string, VersionedText>();

  /** How often a daily file was read. */
  dayReads = 0;

  /** The stored text of the status feed; `null` before the first write. */
  feedText: string | null = null;

  /** How often the feed was read. */
  feedReads = 0;

  /** What the store says instead of reading the feed; `null` when it can be read. */
  feedReadFailure: string | null = null;

  readonly recordScript: WriteScript;

  readonly summaryScript: WriteScript;

  readonly feedScript: WriteScript;

  readonly dayScript: WriteScript;

  prunes = 0;

  constructor(host: SpecHost) {
    this.recordScript = new WriteScript(host);
    this.summaryScript = new WriteScript(host);
    this.feedScript = new WriteScript(host);
    this.dayScript = new WriteScript(host);
  }

  /** The stored summary. */
  get summaryValue(): IRunHistorySummary | null {
    return this.summary.text === null
      ? null
      : (JSON.parse(this.summary.text) as IRunHistorySummary);
  }

  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.recordScript.run(() => {
      if (this.records.has(record.runId)) {
        return conflicted;
      }
      this.records.set(record.runId, record);
      return written;
    });
  }

  replaceRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.recordScript.run(() => {
      this.records.set(record.runId, record);
      return written;
    });
  }

  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome> {
    const key = `${detail.check.name} ${detail.runId}`;
    if (this.details.has(key)) {
      return Promise.resolve(conflicted);
    }
    this.details.set(key, detail);
    return Promise.resolve(written);
  }

  readSummary(): Promise<IRunHistorySummaryRead> {
    return Promise.resolve({
      summary: this.summaryValue,
      problem: null,
      revision: this.summary.revision,
      isAccessFailure: false,
    });
  }

  async listSummaries(): Promise<IRunHistorySummaryRead[]> {
    const others = this.otherSummaries.map((summary) => ({
      summary,
      problem: null,
      revision: null,
      isAccessFailure: false,
    }));
    return [await this.readSummary(), ...others];
  }

  latestClaim(): Promise<IAlertClaim | null> {
    return Promise.resolve(this.claims.at(-1) ?? null);
  }

  readClaims(): Promise<IAlertClaim[]> {
    return Promise.resolve(this.claims.toReversed());
  }

  createClaim(claim: IAlertClaim): Promise<ClaimCreateOutcome> {
    this.claims.push(claim);
    return Promise.resolve(ClaimCreateOutcome.created);
  }

  writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.summaryScript.run(() => this.summary.replace(JSON.stringify(summary), revision));
  }

  /** The stored daily files, oldest first. */
  get dayValues(): Array<[string, ICheckDay]> {
    return [...this.days]
      .sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([date, { text }]) => [date, JSON.parse(text ?? '') as ICheckDay]);
  }

  /** What the newest daily file counts of a check; `undefined` when it has none. */
  figuresOf(check: string): ICheckDayFigures | undefined {
    return this.dayValues.at(-1)?.[1].checks[check];
  }

  readDay(_location: string, date: string): Promise<ICheckDayRead> {
    this.dayReads += 1;
    const stored = this.days.get(date) ?? new VersionedText();
    return Promise.resolve(
      stored.text === null
        ? { date, day: null, problem: null, revision: null, isAccessFailure: false }
        : parseCheckDayText(stored.text, date, stored.revision),
    );
  }

  readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]> {
    const dates = [...this.days.keys()].filter((date) => date >= firstDate && date <= lastDate);
    return Promise.all(dates.sort().map((date) => this.readDay(location, date)));
  }

  writeDay(
    _location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.dayScript.run(() => {
      const stored = this.days.get(date) ?? new VersionedText();
      this.days.set(date, stored);
      return stored.replace(toCheckDayText(day), revision);
    });
  }

  /** The stored feed, read by the reader a status page uses. */
  get feed(): IStatusFeed | null {
    return this.feedText === null ? null : parseStatusFeedText(this.feedText, 'default').feed;
  }

  readFeed(location: string): Promise<IStatusFeedRead> {
    this.feedReads += 1;
    if (this.feedReadFailure !== null) {
      return Promise.resolve({ feed: null, problem: this.feedReadFailure, isAccessFailure: true });
    }
    return Promise.resolve(
      this.feedText === null
        ? { feed: null, problem: null, isAccessFailure: false }
        : parseStatusFeedText(this.feedText, location),
    );
  }

  writeFeed(feed: IStatusFeed): Promise<IMonitorStateWriteOutcome> {
    return this.feedScript.run(() => {
      this.feedText = toStatusFeedText(feed);
      return written;
    });
  }

  readFailureDetails(): Promise<IRunFailureDetail[]> {
    return Promise.resolve([...this.details.values()]);
  }

  prune(): Promise<void> {
    this.prunes += 1;
    return Promise.resolve();
  }
}
