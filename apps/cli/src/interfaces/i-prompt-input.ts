/** Where answers are typed: the process's own input, or a stream in specs. */
export interface IPromptInput extends NodeJS.ReadableStream {
  /** `true` when a person sits at it; absent when it is a pipe or a file. */
  readonly isTTY?: boolean;
}
