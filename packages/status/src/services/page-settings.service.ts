import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import { readPageFields } from './read-page-fields.function.js';

/** The longest name, as that of a component. */
const longestName = 255;

/** The columns of the page's row that hold its settings. */
type SettingsRow = Pick<ISitePageRow, 'name' | 'timeZone' | 'settingsJson'>;

/** Reads and changes the page's own name, look and links (F50, SP-150, SP-151, SP-160 to SP-162). */
export class PageSettingsService {
  /** @param store - reads and writes the page. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Reads what is set.
   *
   * @param pageId - the page.
   * @returns every field, with the default of those nobody has set.
   * @throws {TargetMissingException} when there is no such page.
   */
  async read(pageId: string): Promise<PageFields> {
    return readPageFields(await requireRow(this.store.reader, pageId));
  }

  /**
   * Changes the page's name and settings.
   *
   * @remarks
   * The images are named by their keys: whoever calls this has put the files into the public store before.
   *
   * @param request - who asks.
   * @param fields - what is to change; a field left out stays as it is, and so does every setting that is not one of them.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the name is empty or too long, or the time zone is not known.
   * @throws {TargetMissingException} when there is no such page.
   */
  change(request: IContentRequest, fields: Partial<PageFields>): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.page, id: pageId },
        writtenTexts: toFieldTexts(fields),
      },
      plan: async ({ reader }) => {
        const row = await requireRow(reader, pageId);
        const present = readPageFields(row);
        const { name, timeZone, ...settings } = mergeFields(present, fields);
        assertNamed(name);
        assertKnownTimeZone(timeZone);
        const settingsJson = JSON.stringify({ ...readSettings(row), ...settings });
        return {
          statements: [
            {
              sql: 'UPDATE page SET name = ?2, timeZone = ?3, settingsJson = ?4 WHERE id = ?1',
              values: [pageId, name, timeZone, settingsJson],
            },
          ],
          replacedTexts: toFieldTexts(present, fields),
        };
      },
    });
  }
}

/** @returns the page's row; throws when there is none. */
async function requireRow(reader: IStatusReader, pageId: string): Promise<SettingsRow> {
  const [row] = await reader.readAll<SettingsRow>({
    sql: 'SELECT name, timeZone, settingsJson FROM page WHERE id = ?1',
    values: [pageId],
  });
  if (row === undefined) throw new TargetMissingException(ChangeTargetKind.page);
  return row;
}

/** @returns every setting of the row, those that are not {@link PageFields} too, so that they stay. */
function readSettings({ settingsJson }: SettingsRow): object {
  return JSON.parse(settingsJson) as object;
}

/** Refuses a page without a name, or with one no header can hold. */
function assertNamed(name: string): void {
  if (name.trim() === '') throw new ChangeRefusedException(ChangeRefusal.nameMissing);
  if (name.length > longestName) throw new ChangeRefusedException(ChangeRefusal.nameTooLong);
}

/** Refuses a time zone the page cannot be drawn in: every later publish would fail. */
function assertKnownTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new ChangeRefusedException(ChangeRefusal.timeZoneUnknown);
  }
}

/** @returns the fields as the change log keeps them, each link on a line of its own. */
function toFieldTexts(
  values: Partial<PageFields>,
  changed: Partial<PageFields> = values,
): IChangeText[] {
  const linkText = values.links?.map(({ label, url }) => `${label} ${url}`).join('\n') ?? '';
  return toChangeTexts(values, changed).map(({ name, text }) => ({
    name,
    text: name === 'links' ? linkText : text,
  }));
}
