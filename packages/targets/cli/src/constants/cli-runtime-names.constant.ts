/**
 * The files of the fixed runtime in `pkg/cmd`, and the two written once per CLI, without `.go` (M10
 * design §2): a resource whose Go file has one of these names takes a trailing `_`, which no Go file
 * name of a resource has, as a Go keyword does (`type_`).
 */
export const reservedFileStems: readonly string[] = [
  'cmd',
  'cmdutil',
  'flagoptions',
  'suggest',
  'version',
];

/**
 * The unexported camelCase names package `cmd` declares in its fixed files and in `cmd.go`, which a command's variable must not
 * repeat (M10 design §3.2, §3.8). Only a camelCase name can clash: a command's variable always has
 * the resource's name before the method's.
 */
export const reservedGoVariables: readonly string[] = [
  'flagOptions',
  'generateManpages',
  'getDefaultRequestOptions',
  'isInputPiped',
  'newDisplayOptions',
  'takeArguments',
  'validateEnvironment',
  'validateFormat',
  'writeBinaryResponse',
  'writeCompressed',
];
