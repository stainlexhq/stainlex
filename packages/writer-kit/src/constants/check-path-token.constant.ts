/**
 * What a check command's arguments and variables write for the folder of the SDK being checked, an absolute
 * path only the run knows. A command needs it when its own tool must run in the SDK while its check-only
 * configs lie elsewhere (`ICheckConfigContext`), such as the CLI's `go -C <sdk>` with a `GOWORK` outside it.
 */
export const checkedSdkPathToken = '{{checkedSdkPath}}';

/** The same for the folder of the target's check-only configs. */
export const checkConfigDirectoryToken = '{{checkConfigDirectory}}';
