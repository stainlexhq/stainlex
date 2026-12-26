import type { IClock, IFileSystem, IProcessRunner, IToolchain } from '@stainlex/writer-kit';

/** The collaborators of `ProjectCheckService`. */
export interface IProjectCheckParts {
  /** The one spawn path. */
  readonly processRunner: IProcessRunner;
  /** Finds each command's program. */
  readonly toolchain: IToolchain;
  /** Reads the project's files. */
  readonly fileSystem: IFileSystem;
  /** The one time source. */
  readonly clock: IClock;
  /** How long one command may run. */
  readonly timeoutMs: number;
}
