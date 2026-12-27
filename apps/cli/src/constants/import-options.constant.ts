import { importAllowDirtyFlag, ImportSource } from '@stainlex/core';
import { Option } from 'commander';

/**
 * Builds `--from <source>`, the one definition `init` and `migrate` both add (M19 design §3.1,
 * §3.2): the source to import, one of the registered sources; absent to detect it.
 *
 * @returns a new option, since commander gives each command its own.
 */
export const createImportFromOption = (): Option =>
  new Option(
    '--from <source>',
    'the kind of project to import; without it, stainlex detects the project',
  ).choices(Object.values(ImportSource));

/**
 * Builds `--api <name>`, which `init` and `migrate` both add: one API of a project that holds several.
 *
 * @returns a new option, since commander gives each command its own.
 */
export const createImportApiOption = (): Option =>
  new Option('--api <name>', 'the API to import, when the project holds several');

/**
 * Builds `--org <name>`, which `init` and `migrate` both add.
 *
 * @returns a new option, since commander gives each command its own.
 */
export const createOrganizationOption = (): Option =>
  new Option(
    '--org <name>',
    "the name organization.name and the read_env prefix take (default: the project's, else the spec's title)",
  );

/**
 * Builds the repeatable `--target <target>`, which `init` and `migrate` both add.
 *
 * @returns a new option, since commander gives each command its own.
 */
export const createConfigTargetOption = (): Option =>
  new Option('--target <target>', 'a target to enable, with its output_path; repeatable')
    .argParser((target: string, targets: string[]) => [...targets, target])
    .default([], "the project's, else typescript");

/**
 * Builds `--allow-dirty` (`importAllowDirtyFlag`, M19 design §3.3), which both commands add: back up
 * and change files git cannot restore. Off by default.
 *
 * @returns a new option, since commander gives each command its own.
 */
export const createImportAllowDirtyOption = (): Option =>
  new Option(
    importAllowDirtyFlag,
    'copy each file the import moves, deletes or overwrites to .stainlex/backup/ first, and change it even when git cannot restore it',
  ).default(false);
