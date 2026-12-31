import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { StatusConfigPart, statusConfigPartRules } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { doctorLimits } from '../constants/doctor-limits.constant.js';
import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { IFailedPartRow } from '../interfaces/i-failed-part-row.js';
import type { IPublicationRow } from '../interfaces/i-publication-row.js';
import { formatMoment } from './format-moment.function.js';
import type { DoctorRequestService } from './doctor-request.service.js';

const { error, note, warning } = DiagnosticSeverity;

const bytesPerMegabyte = 1024 * 1024;

/** The checks of `status doctor` about the host: its settings, database, disk and clock (F50, design part 3 §16.1). */
export class DoctorHostService implements IDoctorPart {
  /**
   * @param options - the settings, the database and the disk.
   * @param requests - opens the page, whose server tells the time.
   * @param clock - the clock that is checked.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly requests: DoctorRequestService,
    private readonly clock: IClock,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { config, database, disk, work } = doctorWords;
    const { publicUrl, publishTo } = this.options.config;
    return [
      {
        name: config.name,
        failure: { code: 'Status/CheckNotMade', severity: warning, nextStep: config.nextStep },
        run: () => Promise.resolve(this.listConfigFaults()),
      },
      {
        name: database.name,
        failure: { code: 'Status/DatabaseUnusable', severity: error, nextStep: database.nextStep },
        run: () => this.checkDatabase(),
      },
      {
        name: disk.name,
        failure: { code: 'Status/CheckNotMade', severity: warning, nextStep: disk.nextStep },
        run: () => this.checkDisk(),
      },
      {
        name: work.name,
        failure: { code: 'Status/CheckNotMade', severity: warning, nextStep: work.nextStep },
        run: () => this.listStoppedParts(),
      },
      // The server of a folder is mostly this machine, whose clock says nothing about itself.
      ...(publicUrl !== undefined && publishTo?.includes('://') === true
        ? [this.buildClockCheck(publicUrl)]
        : []),
    ];
  }

  private listConfigFaults(): IDoctorFinding[] {
    return this.options.configDiagnostics.map(({ code, message, severity }) => ({
      ...{ code, severity, problem: message },
      nextStep: doctorWords.config.nextStep,
    }));
  }

  /** Opens the database and reads from it. */
  private async checkDatabase(): Promise<IDoctorFinding[]> {
    const reader = await this.options.openReader();
    await reader.readAll({ sql: 'SELECT id FROM page', values: [] });
    return [];
  }

  private async checkDisk(): Promise<IDoctorFinding[]> {
    const { freeBytes, networkKind } = await this.options.hostDisk.read();
    const { low, network } = doctorWords.disk;
    const freeMegabytes = Math.floor(freeBytes / bytesPerMegabyte);
    return [
      ...(networkKind === null
        ? []
        : [{ code: 'Status/DatabaseUnusable', severity: error, ...network(networkKind) }]),
      ...(freeBytes >= doctorLimits.smallestFreeBytes
        ? []
        : [{ code: 'Status/DiskNearlyFull', severity: warning, ...low(freeMegabytes) }]),
    ];
  }

  /** Reads what the tick noted: since when publishing fails, and which other parts do not work. */
  private async listStoppedParts(): Promise<IDoctorFinding[]> {
    const { work, database } = doctorWords;
    const reader = await this.options.openReader().catch(() => null);
    if (reader === null) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...database.notReadable }];
    }
    const [publications, parts] = await Promise.all([
      reader.readAll<IPublicationRow>({
        sql: 'SELECT publishedAt, failingSince, lastError FROM publication WHERE failingSince IS NOT NULL',
        values: [],
      }),
      reader.readAll<IFailedPartRow>({
        sql: 'SELECT part, stoppedAt FROM stoppedPart WHERE backAt IS NULL AND part <> ?1 ORDER BY stoppedAt, part',
        values: [StatusConfigPart.publishing],
      }),
    ]);
    return [
      ...publications.map(({ failingSince, lastError }) => ({
        ...{ code: 'Status/PublishFailed', severity: error },
        ...work.publishing(formatMoment(failingSince ?? 0), lastError),
      })),
      ...parts.flatMap(({ part, stoppedAt }) => {
        // A trouble with one check or one feed has a longer name, and the check of the feed tells of it.
        const label = statusConfigPartRules.find((rule) => String(rule.part) === part)?.label;
        return label === undefined
          ? []
          : [{ code: null, severity: warning, ...work.part(label, formatMoment(stoppedAt)) }];
      }),
    ];
  }

  private buildClockCheck(publicUrl: string): IDoctorCheck {
    const { name, nextStep } = doctorWords.clock;
    return {
      name,
      failure: { code: 'Status/CheckNotMade', severity: note, nextStep },
      run: () => this.checkClock(publicUrl),
    };
  }

  /**
   * Compares the clock with the header `Date` of the page. A CDN may send the time at which its copy was made, and says in
   * `Age` how old that is; or it sends the time of now all the same. So both ends count as right.
   */
  private async checkClock(publicUrl: string): Promise<IDoctorFinding[]> {
    const { headers } = await this.requests.open(publicUrl);
    const nowMs = this.clock.now().getTime();
    const { unknown, wrong } = doctorWords.clock;
    const sentAtMs = Date.parse(headers.date ?? '');
    if (Number.isNaN(sentAtMs)) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...unknown }];
    }
    const ageSeconds = Number(headers.age ?? 0);
    const latestMs = sentAtMs + (Number.isFinite(ageSeconds) ? ageSeconds * 1000 : 0);
    const aheadMs = Math.max(nowMs - latestMs, 0);
    const behindMs = Math.max(sentAtMs - nowMs, 0);
    const offMs = Math.max(aheadMs, behindMs);
    return offMs <= doctorLimits.clockToleranceMs
      ? []
      : [
          {
            code: 'Status/ClockWrong',
            severity: warning,
            ...wrong(Math.round(offMs / 60_000), aheadMs > 0),
          },
        ];
  }
}
