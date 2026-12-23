import type { IDiffSurfaceParts } from './i-diff-surface-parts.js';

/**
 * Which target's baseline check asks for its Python check environment.
 */
export interface IBaselineEnvironmentLeaseRequest {
  /** The writers and the environment service the lease is taken through. */
  parts: Pick<IDiffSurfaceParts, 'writers' | 'pythonCheckEnvironmentService'>;
  /** The target. */
  target: string;
  /** The head build's SDK, which keys the environment. */
  sdkPath: string;
  /** Whether only a cached environment is used (`--offline`). */
  isOffline: boolean;
}
