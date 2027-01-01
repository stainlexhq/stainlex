import {
  ChangeTargetKind,
  ImportedRowKind,
  importActions,
  type IStatusReader,
} from '@stainlex/status';

import { changeLogFields } from '../constants/change-log-fields.constant.js';
import { importChangeWords as words } from '../constants/import-report-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import type { IImportReport, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IImportResult, IImportWritingNote } from '../interfaces/i-import-run.js';

/** A row that this import has written, with what Statuspage calls it. */
interface IWrittenRow {
  kind: ImportedRowKind;
  externalId: string;
  name: string | null;
  isMaintenance: number;
}

/** One thing that this import has written. */
interface IWrittenThing {
  subject: ImportSubject;
  name: string;
  isNew: boolean;
}

/** What happened besides, of which no row is noted. */
interface IBesides {
  /** 1 when uptime of past days was written. */
  hasDays: number;
  /** How many people who left there are kept out from now on. */
  leaverCount: number;
}

/** The parts of a thing under the kind of the thing itself. Any other kind is no thing that a person knows. */
const wholeKinds: ReadonlyMap<ImportedRowKind, ImportedRowKind> = new Map([
  [ImportedRowKind.page, ImportedRowKind.page],
  [ImportedRowKind.component, ImportedRowKind.component],
  [ImportedRowKind.componentPlace, ImportedRowKind.component],
  [ImportedRowKind.componentStatus, ImportedRowKind.component],
  [ImportedRowKind.componentGroup, ImportedRowKind.componentGroup],
  [ImportedRowKind.componentGroupPlace, ImportedRowKind.componentGroup],
  [ImportedRowKind.incident, ImportedRowKind.incident],
  [ImportedRowKind.template, ImportedRowKind.template],
]);

/** What each kind of thing is in the report; a maintenance is an incident to the database. */
const subjects: ReadonlyMap<ImportedRowKind, ImportSubject> = new Map([
  [ImportedRowKind.page, ImportSubject.pageSettings],
  [ImportedRowKind.component, ImportSubject.components],
  [ImportedRowKind.componentGroup, ImportSubject.componentGroups],
  [ImportedRowKind.incident, ImportSubject.incidents],
  [ImportedRowKind.template, ImportSubject.templates],
]);

/** The order of the report. */
const orderedSubjects: readonly ImportSubject[] = [
  ...[ImportSubject.pageSettings, ImportSubject.componentGroups, ImportSubject.components],
  ...[ImportSubject.incidents, ImportSubject.maintenances, ImportSubject.templates],
];

/** Lines about people that count only those who are new, whom the preview found by the rules of the import itself. */
const newPeople: readonly ImportSubject[] = [
  ...[
    ImportSubject.emailSubscribers,
    ImportSubject.refusedAddresses,
    ImportSubject.heldSubscribers,
  ],
];

/** Lines that say of a repeated import what the one line for everything unchanged says. */
const saidOnce: readonly ImportSubject[] = [
  ImportSubject.knownSubscribers,
  ImportSubject.heldSubscribers,
];

/**
 * Finds out what an import has added and refreshed (F50, task 1808).
 *
 * @remarks
 * It asks the database and not the steps of the import, so the answer is whole also after a stop: `importedRow` has the time at which
 * each row was written, and the note of the import has the rows that were there before its first one.
 */
export class ImportChangeService {
  /** @param reader - reads what was written. */
  constructor(private readonly reader: IStatusReader) {}

  /** @returns every row that an import has written until now, each as `<kind>/<id>`. */
  async listKnownRows(): Promise<readonly string[]> {
    const rows = await this.reader.readAll<Pick<IWrittenRow, 'kind' | 'externalId'>>({
      sql: 'SELECT kind, externalId FROM importedRow WHERE kind IN (SELECT value FROM json_each(?1)) ORDER BY kind, externalId',
      values: [JSON.stringify([...subjects.keys()])],
    });
    return rows.map(({ externalId, kind }) => `${kind}/${externalId}`);
  }

  /**
   * Says what the import did, once everything is written.
   *
   * @param importId - the import.
   * @param report - what the preview said.
   * @param note - when it began, and what was there before.
   * @returns the parts of the result.
   */
  async describe(
    importId: string,
    report: IImportReport,
    { beganAtMs, knownRows }: Pick<IImportWritingNote, 'beganAtMs' | 'knownRows'>,
  ): Promise<Pick<IImportResult, 'added' | 'isFirst' | 'lines' | 'refreshed'>> {
    const all = report.lines.map((line) => ({ ...line, text: line.doneText }));
    const rest = all.filter(({ outcome }) => outcome !== ImportOutcome.carried);
    if (knownRows.length === 0) {
      const added = all.filter(
        ({ count, outcome }) => count !== 0 && outcome === ImportOutcome.carried,
      );
      return { isFirst: true, added, refreshed: [], lines: rest };
    }
    const things = toThings(await this.readWritten(importId, beganAtMs), new Set(knownRows));
    const { hasDays, leaverCount } = await this.readBesides(beganAtMs);
    const people = all.filter(({ count }) => count !== 0);
    const leavers = people.filter(({ subject }) => subject === ImportSubject.peopleWhoLeft);
    return {
      isFirst: false,
      added: [
        ...toLines(things.filter(({ isNew }) => isNew)),
        ...people.filter(({ subject }) => newPeople.includes(subject)),
        ...leavers
          .filter(() => leaverCount > 0)
          .map((line) => ({ ...line, count: leaverCount, title: words.leavers(leaverCount) })),
      ],
      refreshed: [
        ...toLines(things.filter(({ isNew }) => !isNew)),
        ...people.filter(
          ({ subject }) =>
            (subject === ImportSubject.uptime && hasDays === 1) ||
            subject === ImportSubject.refreshedSubscribers,
        ),
      ],
      lines: rest.filter(({ subject }) => !saidOnce.includes(subject)),
    };
  }

  /**
   * Keeps of some rows those that are on the page here and in no import of another page.
   *
   * @param rows - each as `<kind>/<id>`.
   * @param sourcePageId - the page at its service that they are from.
   * @returns the rows, in the same form.
   */
  async listRemaining(rows: readonly string[], sourcePageId: string): Promise<readonly string[]> {
    const remaining = await this.readRemaining(rows, sourcePageId);
    return remaining.map(({ externalId, kind }) => `${kind}/${externalId}`);
  }

  /**
   * Says what {@link listRemaining} finds, by the names it has here.
   *
   * @param rows - as there.
   * @param sourcePageId - as there.
   * @returns a line for each kind of thing, with the names of the first.
   */
  async describeRemaining(
    rows: readonly string[],
    sourcePageId: string,
  ): Promise<readonly IImportReportLine[]> {
    const things = toThings(await this.readRemaining(rows, sourcePageId), new Set());
    return toLines(things, importRules.namedAtMost);
  }

  private readRemaining(rows: readonly string[], sourcePageId: string): Promise<IWrittenRow[]> {
    const { component, componentGroup, incident, template } = ImportedRowKind;
    return this.reader.readAll<IWrittenRow>({
      sql: `SELECT importedRow.kind, importedRow.externalId, here.name, here.isMaintenance FROM importedRow JOIN (
    SELECT '${component}' AS kind, id, name, 0 AS isMaintenance FROM component WHERE archivedAt IS NULL
    UNION ALL SELECT '${componentGroup}', id, name, 0 FROM componentGroup
    UNION ALL SELECT '${incident}', id, name, kind = 'maintenance' FROM incident
    UNION ALL SELECT '${template}', id, name, 0 FROM template) AS here ON here.kind = importedRow.kind AND here.id = importedRow.externalId
  WHERE importedRow.kind || '/' || importedRow.externalId IN (SELECT value FROM json_each(?1))
    AND importedRow.externalId NOT IN (SELECT externalId FROM importItem WHERE importId NOT IN
      (SELECT importId FROM importItem WHERE kind = '${ImportItemKind.import}' AND externalId = ?2))
  ORDER BY importedRow.rowid`,
      values: [JSON.stringify(rows), sourcePageId],
    });
  }

  private readWritten(importId: string, beganAtMs: number): Promise<IWrittenRow[]> {
    return this.reader.readAll<IWrittenRow>({
      sql: `SELECT importedRow.kind, importedRow.externalId, item.documentJson ->> 'name' AS name,
    item.documentJson ->> 'scheduled_for' IS NOT NULL AS isMaintenance
  FROM importedRow LEFT JOIN importItem AS item ON item.importId = ?1 AND item.externalId = importedRow.externalId
    AND item.kind = CASE importedRow.kind WHEN '${ImportedRowKind.incident}' THEN '${ImportItemKind.incident}'
      WHEN '${ImportedRowKind.template}' THEN '${ImportItemKind.template}'
      WHEN '${ImportedRowKind.componentGroup}' THEN '${ImportItemKind.componentGroup}'
      WHEN '${ImportedRowKind.componentGroupPlace}' THEN '${ImportItemKind.componentGroup}' ELSE '${ImportItemKind.component}' END
  WHERE importedRow.at >= ?2 AND importedRow.kind IN (SELECT value FROM json_each(?3)) ORDER BY importedRow.rowid`,
      values: [importId, beganAtMs, JSON.stringify([...wholeKinds.keys()])],
    });
  }

  private async readBesides(beganAtMs: number): Promise<IBesides> {
    const [row] = await this.reader.readAll<IBesides>({
      sql: `SELECT EXISTS (SELECT 1 FROM change WHERE at >= ?1 AND action = '${importActions.days}') AS hasDays,
    (SELECT COUNT(*) FROM suppression WHERE at >= ?1) AS leaverCount`,
      values: [beganAtMs],
    });
    return row ?? { hasDays: 0, leaverCount: 0 };
  }
}

/** @returns what a setting of the page is called. */
function nameSetting(id: string): string {
  return changeLogFields[ChangeTargetKind.page].get(id)?.label ?? id;
}

/** @returns each thing once, however many of its parts were written. */
function toThings(
  rows: readonly IWrittenRow[],
  knownRows: ReadonlySet<string>,
): readonly IWrittenThing[] {
  const things = new Map<string, IWrittenThing>();
  for (const { externalId, isMaintenance, kind, name } of rows) {
    const whole = wholeKinds.get(kind);
    const subject = whole === undefined ? undefined : subjects.get(whole);
    if (whole === undefined || subject === undefined) continue;
    const key = `${whole}/${externalId}`;
    const isSetting = whole === ImportedRowKind.page;
    things.set(key, {
      subject: isMaintenance === 1 ? ImportSubject.maintenances : subject,
      name: isSetting ? nameSetting(externalId) : (name ?? externalId),
      isNew: !knownRows.has(key),
    });
  }
  return [...things.values()];
}

/** @returns a line for each kind of thing: with the names of a few, and of many the number and as many names as are wanted. */
function toLines(things: readonly IWrittenThing[], namedOfMany = 0): readonly IImportReportLine[] {
  return orderedSubjects.flatMap((subject) => {
    const names = things.filter((thing) => thing.subject === subject).map(({ name }) => name);
    if (names.length === 0) return [];
    const count = names.length;
    const shown = count <= importRules.namedAtMost ? names : names.slice(0, namedOfMany);
    return [
      {
        ...{ subject, outcome: ImportOutcome.carried, code: null, release: null, count },
        ...{ title: words.things(subject, count), text: '', doneText: '' },
        ...{ names: shown, unnamedCount: shown.length === 0 ? 0 : count - shown.length },
      },
    ];
  });
}
