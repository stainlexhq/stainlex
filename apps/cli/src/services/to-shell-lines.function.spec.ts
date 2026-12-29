import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { toShellLines } from './to-shell-lines.function.js';

const printWords = 'process.stdout.write(JSON.stringify(process.argv.slice(1)))';

/** Texts that people write, and those that a shell would take for something else. */
const words = [
  ...[
    'Card payments fail',
    "It's down",
    'It\u2019s \u2018down\u2019',
    '$HOME `id` $(id)',
    '!! 50%',
  ],
  ...['a\nb', '10,20', '@home', '=ls', '~', '*', '#1', '\\', 'C:\\page\\', '; exit 1', '{x}', ''],
  ...['--component', 'payments-api=major', './page', 's3://acme-status', '2027-01-10T22:00'],
];

describe('toShellLines (F50, task 1762)', () => {
  it('writes words that need no quotes as they are', () => {
    const line = 'stainlex status incident open --component payments-api=major --store ./page';
    expect(toShellLines(line.split(' '))).toEqual({ unixShell: line, powerShell: line });
  });

  it('quotes a text for each shell in its own way', () => {
    expect(toShellLines(['open', "It's down"])).toEqual({
      unixShell: String.raw`open 'It'\''s down'`,
      powerShell: "open 'It''s down'",
    });
    expect(toShellLines(['It\u2019s']).powerShell).toBe("'It\u2019\u2019s'");
  });

  it('gives a program the same words in a real shell', () => {
    const { unixShell } = toShellLines([
      process.execPath,
      '-e',
      printWords,
      '--',
      ...words,
      '"a" b',
    ]);
    const { status, stdout } = spawnSync('bash', ['-c', unixShell], { encoding: 'utf8' });
    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toEqual([...words, '"a" b']);
  });

  it.runIf(process.platform === 'win32')('and in PowerShell', () => {
    // Windows PowerShell 5.1 drops an empty word and spoils a backslash before a quote of its own.
    const safe = words.filter((word) => word !== '' && !word.endsWith('\\'));
    const { powerShell } = toShellLines([process.execPath, '-e', printWords, '--', ...safe]);
    const line = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; & ${powerShell}`;
    const encoded = Buffer.from(line, 'utf16le').toString('base64');
    const { stdout } = spawnSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { encoding: 'utf8' },
    );
    expect(JSON.parse(stdout)).toEqual(safe);
  });
});
