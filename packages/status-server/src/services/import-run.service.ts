import { DomainException } from '@stainlex/diagnostics';
import { logLine } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { statuspageProblemWords } from '../constants/statuspage-problem-words.constant.js';
import { ImportStage } from '../enums/import-stage.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import { StatuspageUnreadableException } from '../exceptions/statuspage-unreadable.exception.js';
import type { IAccountPage, IImportRunParts, IImportRunState } from '../interfaces/i-import-run.js';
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

  private pages: readonly IAccountPage[] | null = null;

  private failure: string | null = null;

  /** Goes on with the page that a person chose. */
  private takeChoice: ((page: IAccountPage) => void) | null = null;

  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportRunParts) {}

  /** What the database does not know of the work here. */
  get state(): IImportRunState {
    const { failure, isBusy, isReading, pages } = this;
    return { failure, isBusy, isReading, pages };
  }

  /**
   * Begins to read an account. While other work is under way here it does nothing: the screen shows that.
   *
   * @param apiKey - the key of Statuspage's API.
   */
  startReading(apiKey: string): void {
    this.start(async () => {
      this.isReading = true;
      const { importer, stopSignal: signal } = this.parts;
      await importer.readings.read({
        ...{ apiKey, signal, pageId: null, finishedKeptMs: 0 },
        choosePage: (pages) => this.waitForChoice(pages),
      });
    });
  }

  /**
   * Goes on with a page of the account.
   *
   * @param pageId - the page.
   * @returns whether it was one to choose from, and somebody still waited for it.
   */
  choosePage(pageId: string): boolean {
    const page = this.pages?.find(({ id }) => id === pageId);
    if (page === undefined || this.takeChoice === null) return false;
    this.takeChoice(page);
    return true;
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
    await importer.staging.touchWriting(importId);
    this.start(() => this.writeOnceFree(importId));
  }

  /** Writes; the server that has died may hold the lease for two more minutes. */
  private async writeOnceFree(importId: string): Promise<void> {
    const { clock, stopSignal } = this.parts;
    const lastTryMs = clock.now().getTime() + importRules.leaseWaitMs;
    while (!stopSignal.aborted) {
      try {
        await this.write(importId, null);
        return;
      } catch (error) {
        const isHeld = error instanceof ImportUnderWayException;
        if (!isHeld || clock.now().getTime() > lastTryMs) throw error;
        await pause(importRules.leaseRetryMs, stopSignal);
      }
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

  /** Waits until a person has said which page it is. The key waits with it, so not for ever. */
  private async waitForChoice(pages: readonly IAccountPage[]): Promise<IAccountPage | null> {
    const { promise, resolve } = Promise.withResolvers<IAccountPage>();
    const ended = new AbortController();
    this.takeChoice = resolve;
    this.pages = pages;
    const isOver = pause(
      importRules.choiceWaitMs,
      AbortSignal.any([this.parts.stopSignal, ended.signal]),
    );
    const page = await Promise.race([promise, isOver.then(() => null)]);
    ended.abort();
    this.takeChoice = null;
    this.pages = null;
    if (page === null && !this.parts.stopSignal.aborted) this.failure = failures.noChoice;
    return page;
  }

  /** @returns why the work failed, for whoever looks at the screen. What nobody foresaw goes to the log, without its text. */
  private describe(error: unknown): string {
    if (error instanceof StatuspageUnreadableException) {
      return statuspageProblemWords[error.problem];
    }
    if (error instanceof DomainException) return error.message;
    this.parts.reportFailure(logLine`The import failed: ${describeError(error)}`);
    return failures.unforeseen;
  }
}
