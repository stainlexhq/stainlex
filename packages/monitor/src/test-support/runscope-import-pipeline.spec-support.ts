import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IClock } from '@stainlex/writer-kit';

import { stainlexVersion } from '../../../core/src/constants/stainlex-version.constant.js';
import { deployVersionSlot } from '../constants/monitor-workflow.constant.js';
import type { IRunscopeImportRequest } from '../interfaces/i-runscope-import-request.js';
import type { IRunscopeImportRun } from '../interfaces/i-runscope-import-run.js';
import { createRunscopeImportService } from '../runscope-import.wiring.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';

/** A file import sends no request; this requester fails any that is attempted, so the pipeline never reaches a host. */
const refusingRequester: IHttpRequester = {
  send: () => Promise.reject(new Error('a file import sends no HTTP request')),
};

/** What an expected tree's report carries after `stainlex `, in place of the running version. */
const expectedVersionText = `stainlex ${deployVersionSlot}`;

/**
 * Reads a file of a bucket's `expected/` tree as the running stainlex writes it.
 *
 * @remarks
 * The expected report names the version as `stainlex __STAINLEX_VERSION__` (the slot `monitor init` already
 * fills), so a release bump of `stainlexVersion` leaves the fixtures unchanged. Every other file is returned as read.
 *
 * @param path - the expected file's path.
 * @returns its text with the version slot filled by `stainlexVersion`.
 */
export function readExpectedImportFile(path: string): string {
  return readFileSync(path, 'utf8').replaceAll(expectedVersionText, `stainlex ${stainlexVersion}`);
}

/**
 * Turns a planned file's text into the form its `expected/` tree stores, the inverse of
 * {@link readExpectedImportFile}: the report's running version becomes the version slot.
 *
 * @param text - the planned file's text.
 * @returns the text an `expected/` tree stores.
 */
export function toExpectedImportText(text: string): string {
  return text.replaceAll(`stainlex ${stainlexVersion}`, expectedVersionText);
}

/**
 * Lists a fixture bucket's export files as a user passes them: `tests.json`, each environment in name order, and
 * `schedules.json` when the bucket has one.
 *
 * @param directory - the bucket's fixture directory.
 * @returns the file paths.
 */
export function listBucketFiles(directory: string): string[] {
  const environmentsDirectory = join(directory, 'environments');
  const schedulesPath = join(directory, 'schedules.json');
  return [
    join(directory, 'tests.json'),
    ...readdirSync(environmentsDirectory)
      .sort()
      .map((file) => join(environmentsDirectory, file)),
    ...(existsSync(schedulesPath) ? [schedulesPath] : []),
  ];
}

/**
 * Plans the import of one fixture bucket through the real `monitor import runscope` service (task 961), writing
 * nothing.
 *
 * @param directory - the bucket's fixture directory.
 * @param clock - the report's date.
 * @param outputDirectory - `--out`; the import looks for an existing `config.yml` in it.
 * @returns the files the import would write, the items and the fidelity.
 */
export function runImportPipeline(
  directory: string,
  clock: IClock,
  outputDirectory = 'monitors',
): Promise<IRunscopeImportRun> {
  const request: IRunscopeImportRequest = {
    filePaths: listBucketFiles(directory),
    bucketKey: null,
    tokenVariable: 'RUNSCOPE_ACCESS_TOKEN',
    apiBaseUrl: 'http://127.0.0.1:9',
    outputDirectory,
    isDryRun: true,
    environment: {},
  };
  return createRunscopeImportService({
    clock,
    httpRequester: refusingRequester,
    generatorVersion: stainlexVersion,
  }).planImport(request);
}
