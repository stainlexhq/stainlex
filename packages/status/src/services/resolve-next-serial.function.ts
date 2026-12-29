/**
 * Chooses the serial number of the next publishing pass (F50, design part 1 §5.1): one more than the highest known, or the
 * present time in whole seconds since 1970, whichever is larger. Every writer uses it, the admin and the CLI alike.
 *
 * @remarks
 * An open page believes the highest number it has seen, so a new page must have a higher one than any page a reader may
 * have opened. The highest *known* number is not enough: a writer cannot see the number of another one's pass that was
 * stopped before its commit, and an emptied store or a restored database has forgotten some. The time is higher than all of
 * them, as long as the clocks are roughly right.
 *
 * **When a clock is wrong:**
 * - Behind: the numbers still rise by one over those known. Only a number this writer cannot see may be higher.
 * - Ahead: the numbers go on from there by one, and never go back. Until the time has caught up, a writer with the right
 *   clock that cannot see them, as in the cases above, gives lower ones.
 *
 * A tab that has seen a higher number then keeps its old content, without a notice, until the numbers pass it. A page
 * opened anew is right all the same.
 *
 * **Within one second** a single writer still gives different numbers, because it knows its last. Two writers that began
 * from the same `publish.json` may give the same one. The entity tag lets one commit through, and the other's next pass
 * takes a higher number and writes every file, which puts right what readers saw. The tag does not cover the time until
 * then: files of both may be mixed in the store under one number, and stay so if the refused writer dies first.
 *
 * @param lastSerial - the highest serial number this writer knows of; 0 before the first.
 * @param nowMs - the present moment, in milliseconds since 1970.
 * @returns the number.
 */
export function resolveNextSerial(lastSerial: number, nowMs: number): number {
  return Math.max(lastSerial + 1, Math.floor(nowMs / 1000));
}
