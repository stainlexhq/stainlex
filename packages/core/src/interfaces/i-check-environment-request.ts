import type { ITargetWriter } from '@stainlex/writer-kit';

/**
 * One prepared target whose check environment is asked for.
 */
export interface ICheckEnvironmentRequest {
  /** The target's writer, whose check commands say whether an environment is needed. */
  writer: ITargetWriter;
  /** The prepared SDK directory, whose `pyproject.toml` and lock key the environment. */
  sdkPath: string;
  /** Whether `build --offline` is on: only a cached environment is used, and nothing is installed. */
  isOffline: boolean;
}
