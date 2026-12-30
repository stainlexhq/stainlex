import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

import { PromptCancelledException } from '../exceptions/prompt-cancelled.exception.js';
import type { IPromptInput } from '../interfaces/i-prompt-input.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Asks the person at the terminal (F50, design part 1 §0.1).
 *
 * @remarks
 * Questions go to stderr, so stdout stays one JSON document under `--format json`.
 */
export class TerminalPromptService {
  /**
   * @param input - where the answers are typed.
   * @param diagnosticsReporterService - prints the questions, and what is typed when it may be seen.
   */
  constructor(
    private readonly input: IPromptInput,
    private readonly diagnosticsReporterService: Pick<DiagnosticsReporterService, 'writeErr'>,
  ) {}

  /** Whether there is a person to ask. */
  get isInteractive(): boolean {
    return this.input.isTTY === true;
  }

  /**
   * Asks for one line.
   *
   * @param question - the question, with what Enter alone means.
   * @returns the answer without the space around it; rejects with `PromptCancelledException` on Ctrl-C or Ctrl-D.
   */
  ask(question: string): Promise<string> {
    return this.readLine(question, (text) => this.diagnosticsReporterService.writeErr(text));
  }

  /**
   * Asks for one line, and shows nothing of what is typed.
   *
   * @param question - the question.
   * @returns the answer, as {@link ask} gives it.
   */
  async askSecret(question: string): Promise<string> {
    this.diagnosticsReporterService.writeErr(question);
    try {
      return await this.readLine('', () => undefined);
    } finally {
      this.diagnosticsReporterService.writeErr('\n');
    }
  }

  /** Reads one line in the terminal's own editing mode, in which only `echo` shows what is typed. */
  private readLine(question: string, echo: (text: string) => void): Promise<string> {
    const output = new Writable({
      write: (chunk: Buffer, _encoding, done): void => {
        echo(chunk.toString('utf8'));
        done();
      },
    });
    const terminal = createInterface({ input: this.input, output, terminal: true });
    return new Promise((resolve, reject) => {
      terminal.once('close', () => reject(new PromptCancelledException()));
      terminal.question(question, (answer) => {
        resolve(answer.trim());
        terminal.close();
      });
    });
  }
}
