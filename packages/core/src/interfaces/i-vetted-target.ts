import type { ISdkModel } from '@stainlex/sdk-model';
import type { ICheckConfigContext, ISdkTargetWriter } from '@stainlex/writer-kit';

/** Finds the output of a target another one is built on, for that one's check: the CLI's Go SDK. */
export type DependencyOutputPathResolver = ICheckConfigContext['resolveDependencyOutputPath'];

/** What an integrated tree is checked with, whichever tree it is. */
export interface IVettedTarget {
  /** The SDK model the run built, which the check-only configs are built from. */
  readonly model: ISdkModel;
  /** The target's writer. */
  readonly writer: ISdkTargetWriter;
  /** Finds the output of a target this one is built on. */
  readonly resolveDependencyOutputPath: DependencyOutputPathResolver;
}
