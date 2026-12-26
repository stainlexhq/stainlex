import type { IGoRequirement } from './i-go-requirement.js';

/** What the bump of a CLI's Go SDK is planned from (F38, M10 task 833). */
export interface ICliDependencyBumpRequest {
  /** The CLI's `go.mod` on `next`. */
  readonly goMod: string;
  /** Its `go.sum` there, or an empty text. */
  readonly goSum: string;
  /** The Go SDK's module path, from its own `go.mod`, and the version just tagged. */
  readonly release: IGoRequirement;
  /** Writes the CLI as `next` has it, every file, into an empty directory, so Go can raise and build it there. */
  readonly copyCli: (directory: string) => Promise<void>;
}
