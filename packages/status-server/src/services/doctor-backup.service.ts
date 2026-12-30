import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IStatusReader } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { backupRules } from '../constants/backup-rules.constant.js';
import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { IDoctorStore } from '../interfaces/i-doctor-store.js';
import { toCredentialFindings } from './doctor-credentials.function.js';
import { formatMoment } from './format-moment.function.js';
import { findNewestAtMs, listBackups } from './list-backups.function.js';
import { readPage } from './read-page.function.js';

const { note, warning } = DiagnosticSeverity;

/**
 * The check of `status doctor` about the last backup (F50, design part 3 §16.1). It asks the store, which is what knows: a
 * server that is down makes no backups, and cannot say so.
 */
export class DoctorBackupService implements IDoctorPart {
  /**
   * @param options - the store of the backups, and the database, which says whose they are.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly clock: IClock,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    // Without a store, the check of the store says it.
    const { backup } = this.options.stores;
    if (backup === null) return [];
    const { name, notReadable } = doctorWords.lastBackup;
    return [
      {
        name,
        failure: { code: 'Status/CheckNotMade', severity: note, nextStep: notReadable.nextStep },
        run: () => this.checkAge(backup),
      },
    ];
  }

  /** Looks at the names of the backups. A page that is not set up yet has none, and needs none. */
  private async checkAge(store: IDoctorStore): Promise<IDoctorFinding[]> {
    const { lastBackup, database } = doctorWords;
    const reader: IStatusReader | null = await this.options.openReader().catch(() => null);
    if (reader === null)
      return [{ code: 'Status/CheckNotMade', severity: note, ...database.notReadable }];
    const page = await readPage(reader);
    if (page === null) return [];
    if (!toCredentialFindings(store.checkCredentials()).isUsable) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...lastBackup.notReadable }];
    }
    const nowMs = this.clock.now().getTime();
    const madeAtMs = findNewestAtMs(await listBackups(store.open(), page.id), nowMs);
    if (madeAtMs === null) {
      return [{ code: 'Status/BackupMissing', severity: warning, ...lastBackup.none }];
    }
    const ageMs = nowMs - madeAtMs;
    return ageMs < backupRules.missingAfterMs
      ? []
      : [
          {
            ...{ code: 'Status/BackupMissing', severity: warning },
            ...lastBackup.old(formatMoment(madeAtMs), Math.floor(ageMs / 3_600_000)),
          },
        ];
  }
}
