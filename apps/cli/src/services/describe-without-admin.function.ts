import type { Command, Option } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IShellLines } from '../interfaces/i-shell-lines.js';
import type { IStatusIncidentCommandOptions } from '../interfaces/i-status-incident-command-options.js';
import { resolveStatusStore } from './resolve-status-store.function.js';
import { toShellLines } from './to-shell-lines.function.js';

/** The flags that mean nothing without the admin. */
const adminFlags: ReadonlyArray<string | undefined> = ['--admin', '--tell', '--without-admin'];

/** What a person is told to run in place of a command. */
export interface IWithoutAdminAdvice {
  /** What to do, with the lines at its end. */
  advice: string;
  /** The lines; `null` when the command has no form without the admin. */
  commandLines: IShellLines | null;
}

/**
 * Writes the same command with `--without-admin`, ready to paste (F50, design appendix 2 §H).
 *
 * @remarks
 * It is put together from what commander understood and not from the text that was typed, so a value that looks like a flag
 * stays a value.
 *
 * @param command - the command that was run.
 * @param commandRun - the run, whose folder may have a `status.yml` that names the store.
 * @returns the advice.
 */
export async function describeWithoutAdmin(
  command: Command,
  commandRun: ICommandRun,
): Promise<IWithoutAdminAdvice> {
  const words = statusAdminWords;
  if (!command.options.some(({ long }) => long === '--without-admin')) {
    const advice = command.name() === 'preview' ? words.previewAlone : words.needsAdmin;
    return { advice, commandLines: null };
  }
  if (command.opts<IStatusIncidentCommandOptions>().backfill === true) {
    return { advice: words.backfillCanWait, commandLines: null };
  }
  const commandLines = toShellLines(['stainlex', ...listWords(command)]);
  const { unixShell, powerShell } = commandLines;
  const intro = command.name() === 'list' ? words.withoutAdminList : words.withoutAdmin;
  const isStoreKnown = await hasStore(command.optsWithGlobals<ICliOptions>().config, commandRun);
  const lines =
    unixShell === powerShell
      ? [`  ${unixShell}`]
      : [words.unixShell, `  ${unixShell}`, words.powerShell, `  ${powerShell}`];
  const notes = [
    ...(isStoreKnown ? [] : [words.noStoreKnown]),
    ...(powerShell.includes('"') ? [words.oldPowerShell] : []),
  ];
  return { advice: [intro, ...lines, ...notes].join('\n'), commandLines };
}

/** @returns the names of the command, its arguments and every flag that was given, the global ones too. */
function listWords(command: Command): string[] {
  const names: string[] = [];
  const flags: string[] = [];
  for (let current: Command | null = command; current !== null; current = current.parent) {
    if (current.parent !== null) names.unshift(current.name());
    const owner = current;
    flags.push(...owner.options.flatMap((option) => listFlag(owner, option)));
  }
  const values = command.args;
  // Behind the flags, and a "--", a title such as "-5% traffic" stays a title.
  return values.some((value) => value.startsWith('-'))
    ? [...names, ...flags, '--without-admin', '--', ...values]
    : [...names, ...values, ...flags, '--without-admin'];
}

/** @returns a flag as it was given, once for each value; nothing when it was left out. */
function listFlag(command: Command, option: Option): string[] {
  const name = option.attributeName();
  if (command.getOptionValueSource(name) !== 'cli' || adminFlags.includes(option.long)) return [];
  const flag = option.long ?? '';
  const value: unknown = command.getOptionValue(name);
  if (typeof value === 'boolean') return [flag];
  return [value].flat().flatMap((one) => [flag, String(one)]);
}

/** @returns whether `status.yml` names the store of the page. */
async function hasStore(configPath: string | undefined, commandRun: ICommandRun): Promise<boolean> {
  try {
    await resolveStatusStore(undefined, configPath, commandRun);
    return true;
  } catch (error) {
    if (error instanceof StatusFileUnusableException) return false;
    throw error;
  }
}
