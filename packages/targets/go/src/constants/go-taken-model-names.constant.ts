/**
 * The names a declared model cannot have in Go: what the runtime and the client declare in the SDK's
 * root package on either surface, where every model is declared or aliased (`NameCollisionService`):
 * `type Error = apierror.Error` (O:aliases.go:10@f279718), the client and its constructor, and the
 * helpers of `field.go` that wrap a params value. How Stainless names a model of one of them is
 * UNCONFIRMED, so the writer refuses it, and `init` names its guess otherwise.
 */
export const goTakenModelNames: readonly string[] = [
  'Bool',
  'BoolPtr',
  'Client',
  'DefaultClientOptions',
  'Error',
  'F',
  'File',
  'FileParam',
  'Float',
  'FloatPtr',
  'Int',
  'IntPtr',
  'NewClient',
  'Null',
  'Opt',
  'Ptr',
  'Raw',
  'String',
  'StringPtr',
  'Time',
  'TimePtr',
];
