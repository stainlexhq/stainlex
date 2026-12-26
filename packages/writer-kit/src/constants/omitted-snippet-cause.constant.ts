/**
 * Words why a snippet is left out for a value it must send (`ITargetWarning.cause`).
 *
 * @param reason - what the value is, worded to follow `is`.
 * @returns the cause, for example `a required value is a union`.
 */
export const toRequiredValueCause = (reason: string): string => `a required value is ${reason}`;
