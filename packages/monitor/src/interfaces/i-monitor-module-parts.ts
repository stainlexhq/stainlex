import type { IMonotonicClock } from '@stainlex/conformance';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { SpecPointerService } from '@stainlex/openapi';
import type { YamlSourceService } from '@stainlex/source-positions';
import type { IClock, IProcessRunner } from '@stainlex/writer-kit';

import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import type { IMailTransport } from '../ports/mail-transport.port.js';
import type { IMonitorFileSource } from '../ports/monitor-file-source.port.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import type { IRunReportStore } from '../ports/run-report-store.port.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import type { IScriptSandbox } from '../ports/script-sandbox.port.js';
import type { ISlackNotifier } from '../ports/slack-notifier.port.js';
import type { ITimer } from '../ports/timer.port.js';
import type { IApiModelLoader } from './i-api-model-loader.js';
import type { IDenoSetupEnvironment } from './i-deno-setup-environment.js';
import type { IMonitorChannelConfig } from './i-monitor-channel-config.js';

/**
 * Everything `createMonitorModule` is built from (F48, appendix D.2): the ports bound to their adapters and the
 * shared services core passes in.
 *
 * @remarks
 * Core's `monitor.wiring.ts` binds every part; a spec replaces any of them through `ICoreOptions.monitorPartOverrides`.
 */
export interface IMonitorModuleParts {
  /** The only source of the current time; it stamps the report, the state and the Slack text. */
  clock: IClock;
  /** Measures latency; never an instant. */
  monotonicClock: IMonotonicClock;
  /** Makes every HTTP exchange of a check step. */
  httpRequester: IHttpRequester;
  /** Posts each run's Slack messages. */
  slackNotifier: ISlackNotifier;
  /**
   * Builds the alert channel of one route: a `monitors/config.yml` channel by its name and config, or a check's own
   * `slack:` route by its `{{env.NAME}}` reference and `{ slack: { webhook } }` (M17 design §5.3–§5.4). `null` when
   * this runtime has no adapter for the kind; the fan-out records that channel as `notSent`. Core and the runners bind
   * `createAlertChannel` over their parts.
   */
  alertChannels: (name: string, config: IMonitorChannelConfig) => IAlertChannel | null;
  /**
   * Builds the mail transport of one email channel over the environment variable that channel names for its SMTP URL
   * (M17 design §5.5). Core binds `NodemailerMailTransport`; a runner with no raw TCP binds `RefusingMailTransport`.
   */
  createMailTransport: (smtpUrlEnvName: string) => IMailTransport;
  /** Reads and writes the state file. */
  stateStore: IMonitorStateStore;
  /** Writes each run's HTML report and keeps the daemon's newest few. */
  reportStore: IRunReportStore;
  /**
   * Builds the run history store of one `--history` value (M17 design §4.4, appendix §C.1). Core binds
   * `RoutingRunHistoryStore` (a directory, `s3://` or `gs://`); the serverless runners bind their own store. Called only
   * when `--history` is given: without it nothing is written or read. Every history adapter also keeps the quorum's
   * claims (M17 design 2 §7.5), which a quorum reads and creates in the same store.
   */
  createRunHistoryStore: (history: string) => IRunHistoryStore & IAlertClaimStore;
  /** Runs `deno cache` for `monitor setup`; production binds core's one `ChildProcessService`. */
  processRunner: IProcessRunner;
  /** Where `monitor setup` downloads from and writes to, resolved by core's `EnvService`. */
  denoSetupEnvironment: IDenoSetupEnvironment;
  /** Runs the steps' before and after scripts. */
  scriptSandbox: IScriptSandbox;
  /** Lists and reads the monitors directory's files. */
  fileSource: IMonitorFileSource;
  /** The only way to wait. */
  timer: ITimer;
  /** Parses the check and environments files with source positions. */
  yamlSourceService: YamlSourceService;
  /** The one shared pointer service: the operation match and the schema check read the spec with it. */
  specPointerService: SpecPointerService;
  /** Collects and formats the `Monitor/*` diagnostics. */
  diagnosticsModule: IDiagnosticsModule;
  /** The stainlex version, which the import report names. */
  generatorVersion: string;
  /**
   * Where stainlex was run: every relative path a request names is read and written against it, while reports and
   * generated files keep the path as it was given. Absent: the process's directory.
   */
  startDirectory?: string;
  /** Loads the SDK model and the raw spec for `call` steps, `matchesSchema` and `generate`. */
  loadApiModel: IApiModelLoader;
  /** Gives the check-file, environments-file, state and response-schema validators: compiled or pre-compiled. */
  validatorSource: ISchemaValidatorSource;
}
