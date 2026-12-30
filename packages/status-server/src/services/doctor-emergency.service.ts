import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { drillRecordKey, type IDrillRecord } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { doctorLimits } from '../constants/doctor-limits.constant.js';
import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { IDoctorStore } from '../interfaces/i-doctor-store.js';
import type { IWaitingConflictRow } from '../interfaces/i-waiting-conflict-row.js';
import { toCredentialFindings } from './doctor-credentials.function.js';
import { formatMoment } from './format-moment.function.js';

const { error, note } = DiagnosticSeverity;

const dayMs = 24 * 60 * 60_000;

/** @returns when a drill was, from the text of its record; `NaN` for a record that is damaged. */
function readDrillTime(text: string): number {
  try {
    return Date.parse((JSON.parse(text) as Partial<IDrillRecord> | null)?.at ?? '');
  } catch {
    return Number.NaN;
  }
}

/**
 * The checks of `status doctor` about writing without the admin (F50, design part 1 §5.4): that somebody has rehearsed it
 * lately, and that nothing written so waits for a decision.
 */
export class DoctorEmergencyService implements IDoctorPart {
  /**
   * @param options - the public store, which has the time of the last drill, and the database.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly clock: IClock,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { conflicts, database, drill } = doctorWords;
    const { page } = this.options.stores;
    const failure = { code: 'Status/CheckNotMade', severity: note };
    return [
      ...(page === null
        ? []
        : [
            {
              name: drill.name,
              failure: { ...failure, nextStep: drill.notReadable },
              run: (): Promise<IDoctorFinding[]> => this.checkDrill(page),
            },
          ]),
      {
        name: conflicts.name,
        failure: { ...failure, nextStep: database.notReadable.nextStep },
        run: () => this.checkConflicts(),
      },
    ];
  }

  /** Looks how long ago writing without the admin was last tried. Before the first publish there is no page that anybody could rehearse with. */
  private async checkDrill(store: IDoctorStore): Promise<IDoctorFinding[]> {
    const { drill, notMade } = doctorWords;
    if (!toCredentialFindings(store.checkCredentials()).isUsable) {
      const nextStep = drill.notReadable;
      return [{ code: 'Status/CheckNotMade', severity: note, problem: notMade, nextStep }];
    }
    const target = store.open();
    const [manifest, record, takenInAt] = await Promise.all([
      target.read('publish.json'),
      target.read(drillRecordKey),
      this.readLastTakenInAt(),
    ]);
    return manifest === null
      ? []
      : this.judgeDrill(store.address, [readDrillTime(record?.text ?? ''), takenInAt]);
  }

  /** @returns when the admin last took in a change that was written without it; `NaN` when it never did, or cannot be asked. */
  private async readLastTakenInAt(): Promise<number> {
    const reader = await this.options.openReader().catch(() => null);
    const [last] =
      (await reader?.readAll<Pick<IWaitingConflictRow, 'seenAt'>>({
        sql: "SELECT seenAt FROM emergencyEntry WHERE state = 'takenIn' ORDER BY seenAt DESC LIMIT 1",
        values: [],
      })) ?? [];
    return last?.seenAt ?? Number.NaN;
  }

  /**
   * @param address - the public store, for the advice.
   * @param attemptsMs - when writing without the admin was last tried: a drill, and a real write that the admin has taken in
   *   count alike. `NaN` is no time.
   * @returns the reminder, when the last of them is long ago or there is none.
   */
  private judgeDrill(address: string, attemptsMs: readonly number[]): IDoctorFinding[] {
    const { never, nextStep, old, why } = doctorWords.drill;
    const nowMs = this.clock.now().getTime();
    // Another clock may be somewhat ahead of this one. A record from tomorrow would hide that none was made.
    const knownMs = attemptsMs.filter((atMs) => !Number.isNaN(atMs) && nowMs - atMs > -dayMs);
    const atMs = Math.max(...knownMs);
    const ageMs = nowMs - atMs;
    const isKnown = knownMs.length > 0;
    if (isKnown && ageMs <= doctorLimits.drillDueAfterMs) {
      return [];
    }
    const problem = isKnown ? old(Math.floor(ageMs / dayMs), formatMoment(atMs)) : never;
    return [
      {
        ...{ code: 'Status/DrillDue', severity: note },
        ...{ problem: `${problem} ${why}`, nextStep: nextStep(address) },
      },
    ];
  }

  /** Lists the files of `emergency/` that the server could not take in as they are, the oldest first. */
  private async checkConflicts(): Promise<IDoctorFinding[]> {
    const { conflicts, database } = doctorWords;
    const reader = await this.options.openReader().catch(() => null);
    if (reader === null) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...database.notReadable }];
    }
    const rows = await reader.readAll<IWaitingConflictRow>({
      sql: "SELECT reason, seenAt FROM emergencyEntry WHERE state = 'conflict' ORDER BY seenAt, id",
      values: [],
    });
    if (rows.length === 0) {
      return [];
    }
    const described = rows
      .slice(0, doctorLimits.describedConflicts)
      .map(({ reason, seenAt }) => conflicts.one(formatMoment(seenAt), reason));
    const adminUrl = this.options.config.adminUrl?.replace(/\/$/, '') ?? '';
    const advice = conflicts.waiting(rows.length, described, adminUrl);
    return [{ code: 'Status/EmergencyConflict', severity: error, ...advice }];
  }
}
