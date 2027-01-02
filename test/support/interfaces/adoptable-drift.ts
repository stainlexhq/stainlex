/**
 * The drift a scripted adoptable repository's G0 carries over stainlex's own output:
 * `scaffolding`, a hosted line in `scripts/mock` adoption accepts; `conflict`, the same line also
 * edited by the customer, so D conflicts with custom code; `internal`, an unexported constant in an
 * internal helper, which only the parity checks can accept; `countOnly`, a `.stats.yml` holding
 * only `configured_endpoints`, so the inputs are pinned by the endpoint count alone; `accepted`,
 * errors without their `requestID`, a difference of the public surface that adoption accepts.
 */
export type AdoptableDrift = 'scaffolding' | 'conflict' | 'internal' | 'countOnly' | 'accepted';
