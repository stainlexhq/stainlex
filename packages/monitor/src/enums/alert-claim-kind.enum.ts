/**
 * What a quorum claim records (F48 M17, appendix §C.3, design 2 §7.5): an incident opened or resolved across locations.
 *
 * @remarks
 * Claims alternate: a location creates claim `n + 1` only after reading claim `n`, and only of the other kind, so
 * the first claim of a check (`seq` 1) is `open`, every odd `seq` is `open` and every even one `resolve`.
 */
export enum AlertClaimKind {
  /** The quorum saw the check failing, and its change to failing was sent. */
  open = 'open',
  /** The quorum saw the check passing again, and its recovery was sent. */
  resolve = 'resolve',
}
