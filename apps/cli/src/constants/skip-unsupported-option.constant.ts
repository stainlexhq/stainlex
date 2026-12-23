import { Option } from 'commander';

/**
 * Builds `--skip-unsupported`, the one definition `build` and `preview` both add (design v1 §4.2,
 * H-5 (d), H-6 (a); task 1313): off by default, so without it nothing changes.
 *
 * @returns a new option, since commander gives each command its own.
 */
export const createSkipUnsupportedOption = (): Option =>
  new Option(
    '--skip-unsupported',
    'leave out each method or model a target cannot write yet, with an Unsupported/Skipped warning each, instead of not building the target',
  ).default(false);
