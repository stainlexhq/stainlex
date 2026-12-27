import type { IAssistProvider } from '@stainlex/bootstrap';
import type { IConformanceDirectories } from '@stainlex/conformance';
import type { IMonitorModuleParts } from '@stainlex/monitor';
import type { IPostmanModuleParts } from '@stainlex/postman';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ICheckEnvironmentListener } from './i-check-environment-listener.js';

/**
 * The ports a front end binds when it creates the pipeline.
 *
 * @remarks
 * A front end passes `SystemClock` and `CryptoRandom`; tests pass fixed fakes, so a run is
 * reproducible end to end (P3).
 */
export interface ICoreOptions {
  /** The only source of time. */
  clock: IClock;
  /** The only source of randomness. */
  random: IRandom;
  /**
   * Where stainlex was run: the monitor reads and writes every relative path against it. Every other method takes its
   * start directory in its request. Left out, it is the process's directory, the same place for a command typed at a
   * shell; a nested run (`stainlex mcp --cwd`) has its own (M11 lane C, finding I-2).
   */
  startDirectory?: string;
  /**
   * The scenarios, fixtures and built fixtures `runConformance` uses; left out, the conformance
   * package's own (`defaultConformanceDirectories`). Only a test passes others: F20 acceptance 5 runs
   * the shipped driver on a temporary scenarios directory to prove a new scenario needs no driver
   * change (M2b task 85).
   */
  conformanceDirectories?: IConformanceDirectories;
  /**
   * The providers `init` may ask for extra comment lines (D13). Left out, there are none and `init`
   * calls nothing; stainlex ships no provider, so only a test passes one.
   */
  assistProviders?: readonly IAssistProvider[];
  /**
   * Parts of the monitor that replace the ones `monitor.wiring.ts` binds (F48). Left out, every part is the bound
   * one. Only a spec passes any, such as `LoopbackOnlyHttpRequester`, `FakeClock` and `FakeTimer`, so no spec reaches
   * a real host or waits on real time. The Slack notifier and the Runscope API client are built over the effective
   * `httpRequester`, so an overriding requester reaches them too.
   */
  monitorPartOverrides?: Partial<IMonitorModuleParts>;
  /**
   * Parts of the Postman module that replace the ones `postman.wiring.ts` binds (F49, design §2.4). Left out, every
   * part is the bound one. Only a spec passes any, such as a fake converter or model loader, so no spec needs the
   * converter cache or reaches the network.
   */
  postmanPartOverrides?: Partial<IPostmanModuleParts>;
  /**
   * Hears a build's Python check environment wait for another build's lock (M18 task 1350, fix round 1), so the CLI
   * prints why the build pauses. Left out, the wait is silent.
   */
  checkEnvironmentListener?: ICheckEnvironmentListener;
}
