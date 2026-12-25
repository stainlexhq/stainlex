import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { isJsonObject, isJsonValue, type JsonValue } from '@stainlex/config';
import type { ErrorObject } from 'ajv';

import { ImportFileInvalidException } from '../exceptions/import-file-invalid.exception.js';
import type { IRunscopeExportFile } from '../interfaces/i-runscope-export-file.js';
import type { IRunscopeImportSource } from '../interfaces/i-runscope-import-source.js';
import type { IRunscopeSchedule } from '../interfaces/i-runscope-schedule.js';
import type { IRunscopeTestExport } from '../interfaces/i-runscope-test-export.js';
import type { IRunscopeUnknownField } from '../interfaces/i-runscope-unknown-field.js';
import {
  validateRunscopeExportFile,
  validateStrictRunscopeEnvironment,
  validateStrictRunscopeScheduleList,
  validateStrictRunscopeTestExport,
  validateStrictRunscopeTestExportList,
} from '../schemas/runscope-test-export.schema.js';

/** What a file may hold, for a refusal's message. */
const acceptedShapes =
  'a test export, an array of test exports, an environment with `initial_variables`, or an array of schedules';

/**
 * @param list - a validated array file.
 * @returns whether it is a test list (every entry has `steps`) rather than a schedule list; an empty one is a test
 *   list, which adds nothing.
 */
const isTestList = (
  list: readonly IRunscopeTestExport[] | readonly IRunscopeSchedule[],
): list is IRunscopeTestExport[] => list.every((entry) => 'steps' in entry);

/**
 * @param value - the value of a key the interfaces do not list.
 * @returns whether it holds nothing: `null`, `""`, `[]` or `{}`, as real exports write `binary_body`, `graphql_body`
 *   and `data`. Such a key changes nothing, so it is not reported.
 */
const isEmptyValue = (value: JsonValue | undefined): boolean => {
  if (value === null || value === '') {
    return true;
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return isJsonObject(value) && Object.keys(value).length === 0;
};

/**
 * @param key - an object key.
 * @returns it escaped as an RFC 6901 reference token.
 */
const escapeToken = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * Reads Runscope export files into one import source (F48 tasks 950 and 961, appendix F.1 step 1).
 *
 * @remarks
 * A file is a test export, an array of test exports (a bucket), an environment object, or an array of schedules.
 * Bucket, environment and schedule exports are UNCONFIRMED (raw 10 section 1.4, `shape:schedules`), so the reader
 * accepts those shapes and refuses anything else with
 * `Monitor/ImportFileInvalid`. Keys the interfaces do not list stay on the parsed records and are reported by JSON
 * Pointer, never dropped.
 */
export class RunscopeExportReaderService {
  /**
   * @param startDirectory - what a relative path is resolved against; the process's directory by default.
   */
  constructor(private readonly startDirectory = '.') {}

  /**
   * Reads every file, in order.
   *
   * @param paths - the export files.
   * @returns the tests, environments and schedules of all files, and the unknown fields of each. A schedule read
   *   from a file names no test, so it belongs to every test.
   * @throws ImportFileInvalidException - for the first file that cannot be read, is not JSON, or is not a Runscope
   *   shape; nothing is returned for the others.
   */
  read(paths: readonly string[]): IRunscopeImportSource {
    const source: IRunscopeImportSource = {
      tests: [],
      environments: [],
      schedules: [],
      unknownFields: [],
    };
    for (const path of paths) {
      const file = this.parseFile(path);
      if (Array.isArray(file) && isTestList(file)) {
        source.tests.push(...file);
      } else if (Array.isArray(file)) {
        source.schedules.push(...file.map((schedule) => ({ schedule, test: null })));
      } else if ('steps' in file) {
        source.tests.push(file);
      } else {
        source.environments.push(file);
      }
      source.unknownFields.push(...this.findUnknownFields(path, file));
    }
    return source;
  }

  /**
   * Parses a file and narrows it, once, to a Runscope shape.
   *
   * @param path - one export file.
   * @returns its content.
   */
  private parseFile(path: string): IRunscopeExportFile {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(resolve(this.startDirectory, path), 'utf8'));
    } catch (error) {
      throw new ImportFileInvalidException(
        path,
        '',
        error instanceof Error ? error.message : 'it cannot be read',
      );
    }
    if (!validateRunscopeExportFile(parsed)) {
      throw this.toRefusal(path, validateRunscopeExportFile.errors ?? []);
    }
    return parsed;
  }

  /**
   * @param path - the file.
   * @param errors - why it matched no shape.
   * @returns the refusal, naming the deepest place a shape failed, or the accepted shapes when none got that far.
   */
  private toRefusal(path: string, errors: readonly ErrorObject[]): ImportFileInvalidException {
    const deepest = errors.reduce<ErrorObject | undefined>(
      (best, error) =>
        error.instancePath.length > (best?.instancePath.length ?? 0) ? error : best,
      undefined,
    );
    if (deepest === undefined) {
      return new ImportFileInvalidException(path, '', `expected ${acceptedShapes}`);
    }
    return new ImportFileInvalidException(
      path,
      deepest.instancePath,
      deepest.message ?? 'is invalid',
    );
  }

  /**
   * Finds the keys the interfaces do not list in one validated export, by JSON Pointer.
   *
   * @remarks
   * Public so a bucket pull reports unknown keys the same way a file read does.
   *
   * @param path - the file, or the API route a pull read the content from.
   * @param file - its validated content.
   * @returns each key the interfaces do not list, by JSON Pointer; a key that holds nothing (`isEmptyValue`) is left
   *   out.
   */
  findUnknownFields(path: string, file: IRunscopeExportFile): IRunscopeUnknownField[] {
    let validate = validateStrictRunscopeEnvironment;
    if (Array.isArray(file)) {
      validate = isTestList(file)
        ? validateStrictRunscopeTestExportList
        : validateStrictRunscopeScheduleList;
    } else if ('steps' in file) {
      validate = validateStrictRunscopeTestExport;
    }
    validate(file);
    return (validate.errors ?? []).flatMap((error) => this.toUnknownField(path, error));
  }

  /**
   * @param path - the file, or the API route.
   * @param error - one strict-validation error, with its data (`verbose`).
   * @returns the unlisted key the error names, by JSON Pointer; nothing for another kind of error or a key that holds
   *   nothing.
   */
  private toUnknownField(path: string, error: ErrorObject): IRunscopeUnknownField[] {
    if (
      error.keyword !== 'additionalProperties' ||
      typeof error.params.additionalProperty !== 'string'
    ) {
      return [];
    }
    const key = error.params.additionalProperty;
    const holder = error.data;
    if (isJsonValue(holder) && isJsonObject(holder) && isEmptyValue(holder[key])) {
      return [];
    }
    return [{ source: path, pointer: `${error.instancePath}/${escapeToken(key)}` }];
  }
}
