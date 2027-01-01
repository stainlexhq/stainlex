import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

/**
 * @param count - how many changes made without the admin came into the database.
 * @returns the note that they did, for the log and the team.
 */
export function buildTakenIn(count: number): IDiagnostic {
  const changes = count === 1 ? '1 change' : `${String(count)} changes`;
  return buildReport(
    'Status/EmergencyTakenIn',
    DiagnosticSeverity.note,
    `${changes} made without the admin ${count === 1 ? 'is' : 'are'} in the database now. Subscribers were not told. If nobody of your team made ${count === 1 ? 'it' : 'them'}, somebody else has the key of the publishTo store: give it a new one, and take back what ${count === 1 ? 'it' : 'they'} changed.`,
  );
}

/**
 * @param id - the id of a change made without the admin.
 * @param reason - why it does not fit, as the end of a sentence.
 * @param isOnPage - whether readers see its text all the same.
 * @returns the report that it waits for a person.
 */
export function buildConflict(id: string, reason: string, isOnPage: boolean): IDiagnostic {
  const place = isOnPage ? 'Its text is on the page.' : 'It is not on the page.';
  return buildReport(
    'Status/EmergencyConflict',
    DiagnosticSeverity.error,
    `The change ${id}, made without the admin, could not be added as it is, because ${reason} ${place} Open the change log in the admin and decide about it.`,
  );
}

function buildReport(
  code: IDiagnostic['code'],
  severity: DiagnosticSeverity,
  message: string,
): IDiagnostic {
  const location = { spec: null, config: null, surface: null };
  return { code, severity, message, location, target: null, fix: null };
}
