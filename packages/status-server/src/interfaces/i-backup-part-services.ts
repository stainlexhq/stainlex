import type { IStatusReader, LogLine } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { BackupService } from '../services/backup.service.js';
import type { LeaveRecordService } from '../services/leave-record.service.js';
import type { LastBackupService } from '../services/last-backup.service.js';

/** What the backup's part of the tick works with (F50, design part 3 §16.2). */
export interface IBackupPartServices {
  /** Reads which page there is, and whether it changed. */
  reader: IStatusReader;
  /** Makes the backups; `null` while `backupTo` is empty. */
  backups: BackupService | null;
  /** Keeps the notes about who left beside them. */
  leaves: Pick<LeaveRecordService, 'run'>;
  /** Remembers the last one for Home. */
  lastBackup: LastBackupService;
  /** The only source of now. */
  clock: IClock;
  /** Told, in one line, that old backups stay. */
  reportFailure: (line: LogLine) => void;
}
