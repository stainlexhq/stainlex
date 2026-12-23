import type { ICheckEnvironment } from '@stainlex/surface';

/**
 * A target's Python check environment, held for the parity compile check until `release` is called.
 */
export interface IParityCheckEnvironmentLease {
  /** The pinned pyright and the venv's interpreter; `null` for a target that needs no environment. */
  environment: ICheckEnvironment | null;
  /** Gives up the environment's lock; a no-op for a lease that holds none. Never rejects. */
  release(): Promise<void>;
}
