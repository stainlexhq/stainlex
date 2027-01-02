import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `stainlex adopt` would commit G1 over generator drift that touches the public surface.
 *
 * @remarks
 * Exit `1`, a diagnostic failure (F42). Repo adoption §4 step 3 gates public-surface drift before
 * step 4 commits G1: it "blocks adoption" with `Adoption/PublicSurfaceDrift` (Error), which the drift
 * classification has already raised for each difference that is of no accepted kind (D277, D279). So
 * nothing is committed and no branch moves.
 */
export class AdoptionPublicDriftException extends DomainException {
  readonly code = 'adoptionPublicDrift';

  readonly exitCode = 1;

  /**
   * @param diagnosticCode - the code the drift classification raised, `Adoption/PublicSurfaceDrift`.
   */
  constructor(readonly diagnosticCode: string) {
    super(
      `Cannot commit G1: the generator drift touches the public surface (${diagnosticCode}, repo adoption §4 step 3), which blocks adoption. Fix the stainlex bug or the config, or add a compatibility shim, and run adopt again.`,
    );
  }
}
