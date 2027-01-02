/**
 * Why `adopt` accepts one difference of the public surface between G0 and T1. The first four are the
 * owner's ruling D279: each can break code in one rare way, which the migration guide names. The
 * others break no code. In the order the report lists them.
 */
export enum AcceptedDriftKind {
  /** TypeScript: an error class of the SDK carries `requestID` (D279, 1). */
  errorRequestId = 'errorRequestId',
  /** TypeScript: what the SDK's own promise resolves to carries the request's ID (D279, 2). */
  promiseRequestId = 'promiseRequestId',
  /** TypeScript: a request names a type's form for sending, `FooParam` for `Foo` (D279, 3). */
  sendingType = 'sendingType',
  /** Python: the constructor of `Stream` or `AsyncStream` takes `options` (D279, 4). */
  streamOptions = 'streamOptions',
  /** A method or a settings type takes more than before: an added optional argument (D277) or a wider type. */
  optionalArgument = 'optionalArgument',
  /** A new name that the target's compatibility rules judge additive. */
  addition = 'addition',
  /** Any other change that the target's compatibility rules do not judge breaking. */
  compatible = 'compatible',
}
