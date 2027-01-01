import type { IDiagnostic } from '@stainlex/diagnostics';
import { type LogLine, logLine, toSafeText } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { publishReportWords } from '../constants/publish-report-words.constant.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { TeamAlertService } from './team-alert.service.js';

/** How long the same thing is not told again while it goes on: a script that changes a file each minute is one event. */
const repeatedAfterMs = 3_600_000;

/** What can go on for hours, found by every pass. Each of the others happened once, and is told each time. */
const goingOnCodes: ReadonlySet<string> = new Set([
  'Status/ForeignFile',
  'Status/PublishContended',
]);

/** What `ConflictTroubleService` tells, which goes by the database. */
const toldElsewhere = 'Status/EmergencyConflict';

/**
 * Brings what a publishing pass has found to the log and to the team, such as files that somebody else changed (F50, design part 1
 * §5.1).
 *
 * @remarks
 * The log has it at once, and the team when the pass is over: nothing that readers get waits for a mail server. What nobody heard is
 * told again after the next pass. Only a server that stops in between loses the message, and then the log still has the line.
 */
export class PublishReportService {
  /** When each thing that goes on was noted last, by its code. */
  private readonly notedAtMs = new Map<string, number>();

  /** What the team has not heard yet. */
  private untold: ITeamAlert[] = [];

  /**
   * @param alerts - tells the team.
   * @param clock - the only source of now.
   * @param adminUrl - where the messages lead; `null` when it is not known.
   * @param reportFailure - writes a line to the log.
   */
  constructor(
    private readonly alerts: Pick<TeamAlertService, 'hasChannels' | 'tell'>,
    private readonly clock: IClock,
    private readonly adminUrl: string | null,
    private readonly reportFailure: (line: LogLine) => void,
  ) {}

  /**
   * Writes what a pass found to the log, and keeps it for the team.
   *
   * @param diagnostics - what the pass found; mostly nothing.
   */
  note(diagnostics: readonly IDiagnostic[]): void {
    for (const { code, message } of diagnostics) {
      if (code === toldElsewhere || this.isKnown(code)) continue;
      this.reportFailure(logLine`${code}: ${message}`);
      const title = publishReportWords.titles.get(code) ?? publishReportWords.title;
      if (this.alerts.hasChannels) {
        this.untold.push({ title, text: toSafeText(message), link: this.adminUrl });
      }
    }
  }

  /** Tells the team what it has not heard yet. It never rejects. */
  async tellFindings(): Promise<void> {
    // Taken out first: a mail server can take longer than the next pass.
    for (const alert of this.untold.splice(0)) {
      if (!(await this.alerts.tell(alert))) this.untold.push(alert);
    }
  }

  /** @returns whether something goes on that was noted within the hour; else it is noted now. */
  private isKnown(code: string): boolean {
    if (!goingOnCodes.has(code)) return false;
    const nowMs = this.clock.now().getTime();
    if (nowMs - (this.notedAtMs.get(code) ?? -Infinity) < repeatedAfterMs) return true;
    this.notedAtMs.set(code, nowMs);
    return false;
  }
}
