import { EventEmitter } from 'node:events';

import { DiffReportService, type IStainlexCore } from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';

import { processOutputStreams } from '../constants/process-output-streams.constant.js';
import type { IHostProcess } from '../interfaces/i-host-process.js';
import { CliProgramService } from './cli-program.service.js';
import { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { ExitCodeService } from './exit-code.service.js';

/** The Node process as the CLI sees it, minus the real exit: exit codes are recorded instead. */
export class FakeHostProcess extends EventEmitter implements IHostProcess {
  readonly exitCodes: number[] = [];

  exit(code: number): void {
    this.exitCodes.push(code);
  }
}

/** A reporter that keeps what it would print, so a spec can read it. */
export class CapturingReporter extends DiagnosticsReporterService {
  stdout = '';

  stderr = '';

  constructor() {
    const { diagnosticJsonService } = createDiagnosticsModule();
    super(
      diagnosticJsonService,
      new DiffReportService(diagnosticJsonService),
      processOutputStreams,
    );
  }

  override writeOut(text: string): void {
    this.stdout += text;
  }

  override writeErr(text: string): void {
    this.stderr += text;
  }
}

/** Fails a spec loudly when a command calls a pipeline method the spec did not expect. */
function failUncalled(): never {
  throw new Error('This spec does not expect the command to call this pipeline method.');
}

/**
 * The workspace, watch and conformance methods of a fake pipeline whose spec runs other commands
 * (unconfirmed name), and its `monitor` (F48), whose every command fails the spec too.
 */
export const uncalledWorkspaceWatchAndConformanceMethods: Pick<
  IStainlexCore,
  | 'init'
  | 'initWorkspace'
  | 'describeWorkspace'
  | 'fixLint'
  | 'watchLint'
  | 'watchFixLint'
  | 'runConformance'
  | 'diff'
  | 'migrate'
  | 'describeConfigKey'
  | 'adopt'
  | 'resumeAdoption'
  | 'rollBackAdoption'
  | 'releaseStatus'
  | 'preview'
  | 'watchPreview'
  | 'serveDocs'
  | 'monitor'
  | 'postman'
  | 'status'
> = {
  init: failUncalled,
  initWorkspace: failUncalled,
  describeWorkspace: failUncalled,
  fixLint: failUncalled,
  watchLint: failUncalled,
  watchFixLint: failUncalled,
  runConformance: failUncalled,
  diff: failUncalled,
  migrate: failUncalled,
  describeConfigKey: failUncalled,
  adopt: failUncalled,
  resumeAdoption: failUncalled,
  rollBackAdoption: failUncalled,
  releaseStatus: failUncalled,
  preview: failUncalled,
  watchPreview: failUncalled,
  serveDocs: failUncalled,
  monitor: {
    checkFileSchema: {},
    runReportSchema: {},
    settingsFileSchema: {},
    run: failUncalled,
    runOnce: failUncalled,
    daemon: failUncalled,
    init: failUncalled,
    importRunscope: failUncalled,
    generate: failUncalled,
    bundle: failUncalled,
    setUpDeno: failUncalled,
    explain: failUncalled,
    dashboard: failUncalled,
  },
  postman: {
    setUpConverter: failUncalled,
    generate: failUncalled,
    push: failUncalled,
  },
  status: {
    statusModule: {
      createStore: failUncalled,
      createContentServices: failUncalled,
      createClockServices: failUncalled,
      createPageServices: failUncalled,
      createPublishPass: failUncalled,
      createStorePublish: failUncalled,
      createRestoreCatchUp: failUncalled,
      createPagePreview: failUncalled,
      createEmergencyPublisher: failUncalled,
      createChangeRehearsal: failUncalled,
    },
    statusConfigService: { load: failUncalled, readPublishTo: failUncalled },
    commandTimeService: {
      readWindow: failUncalled,
      moveWindow: failUncalled,
      readPastMoment: failUncalled,
    },
    openAdminClient: failUncalled,
    writePreview: failUncalled,
    openEmergencyPublisher: failUncalled,
    publishWithoutAdmin: failUncalled,
    openDatabase: failUncalled,
    publish: failUncalled,
    preview: failUncalled,
    loadServerModule: failUncalled,
    serve: failUncalled,
    backUp: failUncalled,
    restore: failUncalled,
    doctor: failUncalled,
    init: failUncalled,
  },
};

/**
 * A `CliProgramService` over a pipeline none of whose methods may be called, for a spec that only
 * reads the registered program (`--help`, `describeCommands`).
 *
 * @param reporter - where the program's output goes.
 */
export function createCliProgramServiceOverUncalledCore(
  reporter: DiagnosticsReporterService,
): CliProgramService {
  const stainlexCore: IStainlexCore = {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: failUncalled,
    lint: failUncalled,
    transformSpec: failUncalled,
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
  };
  return new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
}
