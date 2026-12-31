import { DomainException } from '@stainlex/diagnostics';
import { logLine } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { ImportStage } from '../enums/import-stage.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type {
  IAccountPage,
  IImportRunParts,
  IImportRunState,
  IsStillSignedIn,
} from '../interfaces/i-import-run.js';
import { describeError } from './describe-failure.function.js';
import { pause } from './pause.function.js';

const { failures } = importScreenWords;

/**
 * Runs the imports that the screen starts, behind the answers (F50, design part 3 §13, task 1808): whoever closes the window stops
 * nothing.
 *
 * @remarks
 * How far an import is stands in the database, so the screen reads it there. Here is only what must not be written down: **the key is an
 * argument of the work under way and in no field**, so it is gone when that ends, and with the server.
 */
export class ImportRunService {
  /** Whether something is under way here. */
  private isBusy = false;

  private isReading = false;

  /** The service of the last reading here. */
  private source: ImportSource | null = null;

  private pages: readonly IAccountPage[] | null = null;

  private failure: string | null = null;

  /** Goes on with the page that a person chose, or, with `null`, drops the key. */
  private takeChoice: ((page: IAccountPage | null) => void) | null = null;

  /** Whether whoever gave the key is still signed in. */
  private isStillSignedIn: IsStillSignedIn | null = null;

  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportRunParts) {}

  /** What the database does not know of the work here. */
  get state(): IImportRunState {
    const { failure, isBusy, isReading, pages, source } = this;
    return { failure, isBusy, isReading, pages, source };
  }

  /**
   * Begins to read an account. While other work is under way here it does nothing: the screen shows that.
   *
   * @param source - the service that has it.
   * @param apiKey - the key of its API.
   * @param isStillSignedIn - whether whoever gave it is. It counts while the key waits for a page to be chosen.
   */
  startReading(source: ImportSource, apiKey: string, isStillSignedIn: IsStillSignedIn): void {
    this.start(async () => {
      this.isStillSignedIn = isStillSignedIn;
      this.isReading = true;
      this.source = source;
      const { importer, stopSignal: signal } = this.parts;
      await importer.readings.read({
        ...{ source, apiKey, signal, pageId: null, finishedKeptMs: 0 },
        choosePage: (pages) => this.waitForChoice(pages),
      });
    });
  }

  /**
   * Goes on with a page of the account.
   *
   * @param pageId - the page.
   * @returns whether it was one to choose from, and the key still waited for it.
   */
  async choosePage(pageId: string): Promise<boolean> {
    const page = this.pages?.find(({ id }) => id === pageId);
    if (page === undefined || (await this.isStillSignedIn?.()) !== true) return false;
    this.takeChoice?.(page);
    return true;
  }

  /** Drops the key that waits for a page to be chosen, so that another one can be given. */
  dropKey(): void {
    this.takeChoice?.(null);
  }

  /**
   * Begins to write what was read, or goes on with that.
   *
   * @param importId - the import.
   * @param choice - the answer to its question; `null` for the one it has, or none.
   */
  startWriting(importId: string, choice: OldSubscriberChoice | null): void {
    this.start(() => this.write(importId, choice));
  }

  /**
   * Goes on with an import that was stopped while it was written, before anything is published. A database that was restored is left
   * alone, since its import is an old one.
   */
  async goOnAfterStart(): Promise<void> {
    const { importer, reader } = this.parts;
    const { importId, note, stage } = await importer.standings.find();
    if (stage !== ImportStage.writing || note === null) return;
    const restored = await reader.readAll({
      sql: 'SELECT 1 FROM publication WHERE restoredAt IS NOT NULL',
      values: [],
    });
    if (restored.length > 0) return;
    this.start(() => this.writeOnceFree(importId));
  }

  /**
   * Writes as soon as nobody else does. The server that has died holds the lease for two more minutes; a command may hold it until it is
   * done, and then nothing is left to do here.
   */
  private async writeOnceFree(importId: string): Promise<void> {
    const { importer, stopSignal } = this.parts;
    while (!stopSignal.aborted) {
      const standing = await importer.standings.find();
      if (standing.importId !== importId || standing.stage !== ImportStage.writing) return;
      if (!standing.isAtWork && (await this.tryWriting(importId))) return;
      await pause(importRules.leaseRetryMs, stopSignal);
    }
  }

  /** @returns whether it is written; not when somebody else took the lease a moment before. */
  private async tryWriting(importId: string): Promise<boolean> {
    try {
      await this.write(importId, null);
      return true;
    } catch (error) {
      if (error instanceof ImportUnderWayException) return false;
      throw error;
    }
  }

  private async write(importId: string, choice: OldSubscriberChoice | null): Promise<void> {
    const { importer, stopSignal } = this.parts;
    await importer.writer.write(importId, choice, stopSignal);
  }

  /** Runs some work behind the answer, unless there is other work, and keeps why it failed for the screen. */
  private start(work: () => Promise<void>): void {
    if (this.isBusy) return;
    this.isBusy = true;
    this.failure = null;
    this.parts.runInBackground(async () => {
      try {
        await work();
      } catch (error) {
        this.failure = this.describe(error);
      } finally {
        this.isBusy = false;
        this.isReading = false;
      }
    });
  }

  /** Waits until a person has said which page it is. The key waits with it: only for some minutes, and not longer than its owner. */
  private async waitForChoice(pages: readonly IAccountPage[]): Promise<IAccountPage | null> {
    const { promise, resolve } = Promise.withResolvers<IAccountPage | null>();
    const ended = new AbortController();
    this.takeChoice = resolve;
    this.pages = pages;
    const signal = AbortSignal.any([this.parts.stopSignal, ended.signal]);
    const page = await Promise.race([promise, this.watchChoice(signal)]);
    ended.abort();
    this.takeChoice = null;
    this.pages = null;
    return page;
  }

  /** Looks again and again whether the key may still wait. @returns nothing, once it may not, or the wait is over. */
  private async watchChoice(signal: AbortSignal): Promise<null> {
    const { clock } = this.parts;
    const untilMs = clock.now().getTime() + importRules.choiceWaitMs;
    for (;;) {
      await pause(importRules.choiceLookMs, signal);
      if (signal.aborted) return null;
      if (clock.now().getTime() >= untilMs) this.failure = failures.noChoice;
      else if ((await this.isStillSignedIn?.()) !== true) this.failure = failures.signedOut;
      if (this.failure !== null) return null;
    }
  }

  /** @returns why the work failed, for whoever looks at the screen. What nobody foresaw goes to the log, without its text. */
  private describe(error: unknown): string {
    if (error instanceof SourceUnreadableException) return error.explanation;
    if (error instanceof DomainException) return error.message;
    this.parts.reportFailure(logLine`The import failed: ${describeError(error)}`);
    return failures.unforeseen;
  }
}
