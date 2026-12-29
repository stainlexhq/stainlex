import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { PromptCancelledException } from '../exceptions/prompt-cancelled.exception.js';
import { CapturingReporter } from './cli-program.spec-support.js';
import { TerminalPromptService } from './terminal-prompt.service.js';

describe('TerminalPromptService (F50, task 1771)', () => {
  it('asks on stderr and gives each answer', async () => {
    const input = new PassThrough();
    const reporter = new CapturingReporter();
    const prompt = new TerminalPromptService(input, reporter);

    const first = prompt.ask('Name: ');
    input.write(' acme \r');
    await expect(first).resolves.toBe('acme');
    const second = prompt.ask('Again: ');
    input.write('\r');
    await expect(second).resolves.toBe('');

    expect(reporter.stderr).toContain('Name: ');
    expect(reporter.stderr).toContain('acme');
    expect(reporter.stdout).toBe('');
  });

  it('shows nothing of a secret', async () => {
    const input = new PassThrough();
    const reporter = new CapturingReporter();

    const answer = new TerminalPromptService(input, reporter).askSecret('Secret: ');
    input.write('hunter2\r');

    await expect(answer).resolves.toBe('hunter2');
    expect(reporter.stderr).toBe('Secret: \n');
  });

  it('stops on Ctrl-C', async () => {
    const input = new PassThrough();
    const answer = new TerminalPromptService(input, new CapturingReporter()).ask('Name: ');
    input.write('\u0003');

    await expect(answer).rejects.toThrow(PromptCancelledException);
  });

  it('asks nobody when the input is not a terminal', () => {
    const prompt = new TerminalPromptService(new PassThrough(), new CapturingReporter());

    expect(prompt.isInteractive).toBe(false);
  });
});
