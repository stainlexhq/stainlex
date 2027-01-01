import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import { PublishReportService } from './publish-report.service.js';

const minuteMs = 60_000;
const adminUrl = 'https://admin.example.com';

let nowMs: number;
let isHeard: boolean;
let alerts: ITeamAlert[];
let logLines: string[];
let reports: PublishReportService;

/** What a pass found. */
function createDiagnostic(code: IDiagnostic['code'], message: string): IDiagnostic {
  return {
    ...{ code, message, severity: DiagnosticSeverity.warning },
    location: { spec: null, config: null, surface: null },
    ...{ target: null, fix: null },
  };
}

const foreignFile = createDiagnostic('Status/ForeignFile', 'Somebody changed index.html.');

beforeEach(() => {
  nowMs = Date.parse('2026-12-31T12:00:00Z');
  isHeard = true;
  alerts = [];
  logLines = [];
  reports = new PublishReportService(
    {
      hasChannels: true,
      tell: (alert): Promise<boolean> => {
        alerts.push(alert);
        return Promise.resolve(isHeard);
      },
    },
    { now: (): Date => new Date(nowMs) },
    adminUrl,
    (line) => void logLines.push(line),
  );
});

describe('PublishReportService (F50)', () => {
  it('tells of files that somebody else changes each minute once an hour', async () => {
    for (let minute = 0; minute < 90; minute += 1) {
      reports.note([foreignFile]);
      await reports.tellFindings();
      nowMs += minuteMs;
    }
    expect(alerts).toEqual(
      Array.from({ length: 2 }, () => ({
        title: 'Somebody else changed files of the status page',
        text: 'Somebody changed index.html.',
        link: adminUrl,
      })),
    );
    expect(logLines).toEqual(
      Array.from({ length: 2 }, () => 'Status/ForeignFile: Somebody changed index.html.'),
    );
  });

  it('tells of each change that was taken in, and leaves those that did not fit to their own messages', async () => {
    const takenIn = createDiagnostic('Status/EmergencyTakenIn', '1 change is in the database.');
    reports.note([takenIn, createDiagnostic('Status/EmergencyConflict', 'It did not fit.')]);
    reports.note([takenIn]);
    await reports.tellFindings();
    expect(alerts.map(({ title }) => title)).toEqual(
      Array.from({ length: 2 }, () => 'The status page was changed without the admin'),
    );
    expect(logLines).toHaveLength(2);
  });

  it('tells again what nobody heard, and logs it once', async () => {
    isHeard = false;
    reports.note([foreignFile]);
    await reports.tellFindings();
    isHeard = true;
    await reports.tellFindings();
    await reports.tellFindings();
    expect(alerts).toHaveLength(2);
    expect(logLines).toHaveLength(1);
  });
});
