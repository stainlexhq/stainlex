import { statusIdPattern } from '@stainlex/status';

import { ImportSource } from '../enums/import-source.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { InstatusWordUnknownException } from '../exceptions/instatus-word-unknown.exception.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';

const wholeId = new RegExp(`^${statusIdPattern}$`);

/** A comment, which a name may hold like any text. */
const comments = /<!--[^]*?(?:-->|$)/g;

/** A time as Instatus writes it. `Date.parse` alone would take many a text for one. */
const wholeTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

function isObject(value: JsonValue | undefined): value is IJsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A row that Instatus gave, of which each field is looked at before it is used (F50, task 1908).
 *
 * @remarks
 * Only what is asked for by name ever leaves it: a row holds addresses of members, addresses that change a component, and texts that
 * the public page does not show. A field that is not as it was seen on a real account stops the reading, so that no half of a thing
 * comes over. The failure names the field, and never what is in it.
 */
export class InstatusRow {
  private constructor(
    private readonly row: IJsonObject,
    /** What was asked for. */
    private readonly path: string,
    /** The fields that lead to this row, each with a dot. */
    private readonly prefix: string,
  ) {}

  /**
   * Takes an answer for a list of rows.
   *
   * @param document - the answer.
   * @param path - what was asked for.
   * @returns the rows.
   * @throws {SourceUnreadableException} when it is anything else.
   */
  static readList(document: JsonValue, path: string): InstatusRow[] {
    return new InstatusRow({ list: document }, path, '').rows('list');
  }

  /** @returns a text, which may be empty. */
  text(field: string): string {
    const value = this.row[field];
    return typeof value === 'string' ? value : this.refuse(field);
  }

  /** @returns a text that need not be there; empty without it. */
  optionalText(field: string): string {
    const value = this.row[field];
    return value === undefined || value === null ? '' : this.text(field);
  }

  /** @returns a name, which is a text or an object with one for each language, without what a browser would not show of it. */
  name(): string {
    const value = this.row.name;
    const name = isObject(value) ? this.child(value, 'name').text('default') : this.text('name');
    return name.replaceAll(comments, '').trim();
  }

  /** @returns an id. It becomes the name of a file and a part of an address, so it may hold nothing that means something there. */
  id(field = 'id'): string {
    const value = this.text(field);
    return wholeId.test(value) ? value : this.refuse(field);
  }

  /** @returns a moment, in one spelling, so that two can be compared as texts. */
  time(field: string): string {
    const value = this.text(field);
    const atMs = wholeTime.test(value) ? Date.parse(value) : NaN;
    return Number.isNaN(atMs) ? this.refuse(field) : new Date(atMs).toISOString();
  }

  /** @returns a moment; `null` when the field says that there is none. One that is missing says nothing, and is refused. */
  timeOrNull(field: string): string | null {
    return this.row[field] === null ? null : this.time(field);
  }

  /** @returns a yes or a no. */
  flag(field: string): boolean {
    const value = this.row[field];
    return typeof value === 'boolean' ? value : this.refuse(field);
  }

  /** @returns a number; `null` without one. */
  numberOrNull(field: string): number | null {
    const value = this.row[field] ?? null;
    return typeof value === 'number' || value === null ? value : this.refuse(field);
  }

  /** @returns whether something is there. */
  has(field: string): boolean {
    return (this.row[field] ?? null) !== null;
  }

  /**
   * Reads one of the words that Instatus has for something.
   *
   * @param field - the field.
   * @param words - ours, by Instatus's.
   * @returns ours.
   * @throws {InstatusWordUnknownException} when it is another word.
   */
  word<TWord>(field: string, words: ReadonlyMap<string, TWord>): TWord {
    const word = words.get(this.text(field));
    if (word === undefined) throw new InstatusWordUnknownException(field);
    return word;
  }

  /** @returns the object in a field; `null` when it is none. */
  objectOrNull(field: string): InstatusRow | null {
    const value = this.row[field];
    return isObject(value) ? this.child(value, field) : null;
  }

  /** @returns the names of the fields. */
  fields(): string[] {
    return Object.keys(this.row);
  }

  /** @returns the rows in a field. */
  rows(field: string): InstatusRow[] {
    const value = this.row[field];
    if (!Array.isArray(value)) return this.refuse(field);
    return value.map((one: JsonValue) =>
      isObject(one) ? this.child(one, field) : this.refuse(field),
    );
  }

  /**
   * Stops the reading.
   *
   * @param field - the field that is not as it should be.
   * @throws {SourceUnreadableException} always.
   */
  refuse(field: string): never {
    const place = `${this.path}, field ${this.prefix}${field}`;
    throw new SourceUnreadableException(
      ImportSource.instatus,
      SourceProblem.formUnknown,
      place,
      200,
    );
  }

  private child(row: IJsonObject, field: string): InstatusRow {
    // The list itself is no field.
    return new InstatusRow(row, this.path, field === 'list' ? '' : `${this.prefix}${field}.`);
  }
}
