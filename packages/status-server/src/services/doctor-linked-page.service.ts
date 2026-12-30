import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IStatusReader } from '@stainlex/status';

import { doctorWords } from '../constants/doctor-words.constant.js';
import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { ISilentPageRow } from '../interfaces/i-silent-page-row.js';

const { note, warning } = DiagnosticSeverity;

/**
 * The check of `status doctor` about the listed status pages (F50, hub design H3.4). It goes by the last minute's reads and
 * calls no other host, and does not wait half an hour as the message to the team does.
 */
export class DoctorLinkedPageService implements IDoctorPart {
  /** @param options - the database, which has the list and what was read. */
  constructor(private readonly options: Pick<IDoctorOptions, 'openReader'>) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { database, linkedPages } = doctorWords;
    return [
      {
        name: linkedPages.name,
        failure: {
          ...{ code: 'Status/CheckNotMade', severity: note },
          nextStep: database.notReadable.nextStep,
        },
        run: () => this.checkReads(),
      },
    ];
  }

  /** Lists the pages whose last read gave no state, in one finding. */
  private async checkReads(): Promise<IDoctorFinding[]> {
    const { database, linkedPages } = doctorWords;
    const reader: IStatusReader | null = await this.options.openReader().catch(() => null);
    if (reader === null) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...database.notReadable }];
    }
    const silent = await reader.readAll<ISilentPageRow>({
      sql: `SELECT name, problem FROM linkedPage JOIN linkedPageRead ON linkedPageId = id
  WHERE isRead = 1 AND problem IS NOT NULL ORDER BY position, id`,
      values: [],
    });
    if (silent.length === 0) return [];
    const described = silent
      .slice(0, linkedPageReading.namedAtMost)
      .map(({ name, problem }) => `${name}: ${problem}`);
    const advice = linkedPages.silent(silent.length, described);
    return [{ code: 'Status/LinkedPageUnreadable', severity: warning, ...advice }];
  }
}
