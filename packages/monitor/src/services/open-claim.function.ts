/**
 * The open claim a check's last seen claim stands for (F48 M17, appendix §A.4 `openClaim`, §C.3).
 *
 * @remarks
 * Claims alternate from `open` at `seq` 1 (`AlertClaimKind`), so an odd `seq` is an open claim and an even one a
 * resolve.
 *
 * @param lastClaimSeq - the state's `lastClaimSeq`; `undefined` when none was seen.
 * @returns the `seq` when it is an open claim; `null` when it is a resolve or none was seen.
 */
export function toOpenClaim(lastClaimSeq: number | undefined): number | null {
  return lastClaimSeq !== undefined && lastClaimSeq % 2 === 1 ? lastClaimSeq : null;
}
