import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';

/**
 * Answers `ICheckConfigContext.resolveDependencyOutputPath` for a tree checked alone, with no
 * dependency's output beside it: `diff`'s baseline, `adopt`'s parity tree and the integrated tree
 * (M8 task 733). Only a dependent target (the CLI) asks, and none of these checks one yet.
 *
 * @param dependency - the dependency's target, for example `go`.
 * @returns never.
 * @throws MissingOutputPathException always: the dependency has no output path here.
 */
export function refuseDependencyOutputPath(dependency: string): never {
  throw new MissingOutputPathException(dependency);
}
