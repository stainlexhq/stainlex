import {
  createStatusId,
  type ISubscriberConsent,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';

import { subscriberListWords } from '../constants/subscriber-list-words.constant.js';
import { SubscriberListRefusedException } from '../exceptions/subscriber-list-refused.exception.js';
import type { IArrivingSubscriber } from '../interfaces/i-arriving-subscriber.js';
import type { ICsvRecord } from '../interfaces/i-csv-record.js';
import type {
  IComponentNames,
  IOpenSubscriberList,
  ISubscriberCsvParts,
  ISubscriberListReading,
  SubscriberListRow,
} from '../interfaces/i-subscriber-list.js';
import { readComponentNames } from './component-names.function.js';
import { readCsvCell } from './csv.function.js';
import { csvSeparators, readCsvRecords, readCsvText } from './csv-reading.function.js';
import { readListDate } from './list-date.function.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

const { file: fileWords, row: words } = subscriberListWords;

/** The column that says whether somebody hears of everything. Only our own export has it. */
const wholePageColumn = 'whole_page';

/** The columns that are read: those of `status subscribers export`. */
const knownColumns: ReadonlySet<string> = new Set([
  ...['email', 'components', 'confirmed_at', 'consent_source', 'consent_text', 'state'],
  ...['channel', 'other_address', 'signed_up_at', wholePageColumn],
]);

/** What stands in it. */
const wholePageWords: ReadonlyMap<string, boolean> = new Map([
  ['yes', true],
  ['no', false],
]);

/** The most characters of a proof. */
export const longestProof = 1_000;

/** Why a row stays behind. */
class RowProblem {
  /** @param text - the sentence. */
  constructor(readonly text: string) {}
}

/** The cells of a row, by their columns. */
type ReadCell = (column: string) => string;

/** What a row says of the person, before anything is said of a proof. */
interface IRowBasics extends Pick<
  IArrivingSubscriber,
  'address' | 'channel' | 'componentIds' | 'isWholePage'
> {
  /** What stands in `state`; `null` for nothing. */
  state: SubscriberState | null;
}

/** When something was, as a row says it. */
interface IRowDates {
  confirmedAt: number | null;
  signedUpAt: number | null;
}

/**
 * Reads a list of subscribers from a CSV file: our own export, or that of any other program (F50, SP-87, design part 3 §13).
 *
 * @remarks
 * A row is taken as it stands or stays behind with a sentence that says why. Nothing in it is guessed: a date that means two days, or
 * the name of a component that is not on the page, would tell somebody what they never asked for.
 */
export class SubscriberCsvService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISubscriberCsvParts) {}

  /**
   * Reads what the first line says, and goes through the rest once, so that a broken file is refused before anybody is written.
   *
   * @param bytes - the file.
   * @returns the list, for {@link readRows}.
   * @throws {SubscriberListRefusedException} when the file cannot be read, with what to do about it.
   */
  open(bytes: Uint8Array): IOpenSubscriberList {
    const text = readCsvText(bytes);
    for (const separator of csvSeparators) {
      const header = findHeader(text, separator);
      if (header === null) continue;
      const names = header.cells.map(toColumnName);
      if (!names.includes('email')) continue;
      const list = toOpenList(text, separator, header, names);
      for (const record of readCsvRecords(text, separator)) void record;
      return list;
    }
    throw new SubscriberListRefusedException(fileWords.noEmailColumn);
  }

  /**
   * Reads the rows one after the other, so that a long list is never in memory as people.
   *
   * @param list - the list.
   * @param reading - the components of the page, and what an owner said.
   * @returns each row as a person, or as the reason why it stays behind. Empty lines are left out.
   */
  *readRows(
    list: IOpenSubscriberList,
    reading: ISubscriberListReading,
  ): Generator<SubscriberListRow, void, undefined> {
    for (const { cells, line } of readCsvRecords(list.text, list.separator)) {
      if (line <= list.headerLine || cells.every((cell) => cell.trim() === '')) continue;
      const person = this.readPerson(list, cells, reading);
      yield person instanceof RowProblem
        ? { person: null, problem: { line, text: person.text } }
        : { person, problem: null };
    }
  }

  private readPerson(
    { columnCount, places }: IOpenSubscriberList,
    cells: readonly string[],
    reading: ISubscriberListReading,
  ): IArrivingSubscriber | RowProblem {
    if (cells.slice(columnCount).some((cell) => cell.trim() !== '')) {
      return new RowProblem(words.tooManyCells);
    }
    const read: ReadCell = (column) => readCsvCell(cells[places.get(column) ?? -1] ?? '').trim();
    const nowMs = this.parts.clock.now().getTime();
    const basics = readBasics(read, reading, places.has(wholePageColumn));
    if (basics instanceof RowProblem) return basics;
    const dates = readDates(read, nowMs);
    if (dates instanceof RowProblem) return dates;
    const [source, text] = [read('consent_source'), read('consent_text')];
    if (source.length > longestProof || text.length > longestProof) {
      return new RowProblem(words.tooLong);
    }
    // A list that says itself that somebody has not confirmed is right, whatever is said of the whole of it.
    const proof =
      basics.state === SubscriberState.unconfirmed
        ? null
        : this.parts.consents.findProof({ ...dates, source, text }, reading.owner);
    return proof === null
      ? this.toQuestion(basics, nowMs)
      : this.toConfirmed(basics, dates, proof, nowMs);
  }

  /** @returns somebody who is asked first; or why they cannot be. */
  private toQuestion(
    { state, ...basics }: IRowBasics,
    nowMs: number,
  ): IArrivingSubscriber | RowProblem {
    if (basics.channel !== SubscriberChannel.email) return new RowProblem(words.otherUnproved);
    if (state === SubscriberState.quarantined) return new RowProblem(words.refusesUnproved);
    return {
      ...{ id: createStatusId(this.parts.random), ...basics, state: SubscriberState.unconfirmed },
      ...{ createdAt: nowMs, confirmedAt: null, quarantinedAt: null },
      isDoubtful: false,
      consent: this.parts.consents.createQuestion(nowMs),
    };
  }

  private toConfirmed(
    { state: said, ...basics }: IRowBasics,
    { signedUpAt }: IRowDates,
    consent: ISubscriberConsent,
    nowMs: number,
  ): IArrivingSubscriber {
    const isSetAside = said === SubscriberState.quarantined;
    const isEmail = basics.channel === SubscriberChannel.email;
    const told = isEmail ? SubscriberState.active : SubscriberState.held;
    return {
      ...{ id: createStatusId(this.parts.random), ...basics, consent },
      isDoubtful: false,
      state: isSetAside ? SubscriberState.quarantined : told,
      createdAt: signedUpAt ?? consent.at,
      confirmedAt: consent.at,
      // The list does not say since when, and an address that is set aside goes after 90 days.
      quarantinedAt: isSetAside ? nowMs : null,
    };
  }
}

/** @returns the name of a column as it is looked for. */
function toColumnName(cell: string): string {
  return readCsvCell(cell).trim().toLowerCase();
}

/** @returns the line with the names of the columns: the first one, but for that by which Excel is told the separator. */
function findHeader(text: string, separator: (typeof csvSeparators)[number]): ICsvRecord | null {
  for (const record of readCsvRecords(text, separator)) {
    const [first = ''] = record.cells;
    if (!/^sep=$/i.test(first) && record.cells.some((cell) => cell.trim() !== '')) return record;
  }
  return null;
}

function toOpenList(
  text: string,
  separator: (typeof csvSeparators)[number],
  { cells, line }: ICsvRecord,
  names: readonly string[],
): IOpenSubscriberList {
  const places = new Map<string, number>();
  names.forEach((name, place) => {
    if (!knownColumns.has(name)) return;
    if (places.has(name)) throw new SubscriberListRefusedException(fileWords.twice(name));
    places.set(name, place);
  });
  const ignoredColumns = cells
    .map((cell) => cell.trim())
    .filter((cell, place) => cell !== '' && !knownColumns.has(names[place] ?? ''));
  return { text, separator, headerLine: line, places, columnCount: cells.length, ignoredColumns };
}

/** @returns one of the words of a list; `undefined` for any other. */
function findWord<TWord extends string>(
  known: Readonly<Record<string, TWord>>,
  text: string,
): TWord | undefined {
  return Object.values(known).find((word) => word === text.toLowerCase());
}

function readBasics(
  read: ReadCell,
  { components }: ISubscriberListReading,
  hasWholePageColumn: boolean,
): IRowBasics | RowProblem {
  const typedChannel = read('channel');
  const channel =
    typedChannel === '' ? SubscriberChannel.email : findWord(SubscriberChannel, typedChannel);
  if (channel === undefined) return new RowProblem(words.channel);
  const typedState = read('state');
  const state = typedState === '' ? null : findWord(SubscriberState, typedState);
  if (state === undefined) return new RowProblem(words.state);
  const address = readAddress(read, channel);
  if (address instanceof RowProblem) return address;
  const choice = readChoice(read, components, hasWholePageColumn);
  return choice instanceof RowProblem ? choice : { channel, state, address, ...choice };
}

/**
 * @returns what somebody hears of. Where the file says whether it is everything, that holds; in the file of another program an empty
 *   cell means everything, and one that names nothing means nobody knows what.
 */
function readChoice(
  read: ReadCell,
  components: IComponentNames,
  hasWholePageColumn: boolean,
): Pick<IRowBasics, 'componentIds' | 'isWholePage'> | RowProblem {
  const typed = read('components');
  const isWholePage = hasWholePageColumn
    ? wholePageWords.get(read(wholePageColumn).toLowerCase())
    : typed === '';
  if (isWholePage === undefined) return new RowProblem(words.wholePage);
  if (isWholePage) return { componentIds: [], isWholePage };
  const componentIds = readComponentNames(typed, components);
  const isNameMissing = componentIds?.length === 0 && !hasWholePageColumn;
  if (componentIds === null || isNameMissing) return new RowProblem(words.component);
  return { componentIds, isWholePage };
}

function readAddress(read: ReadCell, channel: SubscriberChannel): string | RowProblem {
  if (channel !== SubscriberChannel.email) {
    const other = read('other_address');
    return other === '' ? new RowProblem(words.noOtherAddress) : other;
  }
  const typed = read('email');
  if (typed === '') return new RowProblem(words.noAddress);
  return toSubscriberAddress(typed) ?? new RowProblem(words.badAddress);
}

function readDates(read: ReadCell, nowMs: number): IRowDates | RowProblem {
  const readOne = (column: string): number | null | RowProblem => {
    const text = read(column);
    if (text === '') return null;
    const atMs = readListDate(text);
    if (atMs === null) return new RowProblem(words.date(column));
    return atMs > nowMs ? new RowProblem(words.future(column)) : atMs;
  };
  const confirmedAt = readOne('confirmed_at');
  if (confirmedAt instanceof RowProblem) return confirmedAt;
  const signedUpAt = readOne('signed_up_at');
  return signedUpAt instanceof RowProblem ? signedUpAt : { confirmedAt, signedUpAt };
}
