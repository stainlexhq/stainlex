/**
 * Keeps some write errors of a stream from ending the process, as an unhandled `error` event does.
 *
 * @param stream - stdout or stderr.
 * @param ignoredCodes - the codes to ignore, such as `EPIPE`. Any other error is thrown, as without this.
 */
export function ignoreStreamErrors(
  stream: Pick<NodeJS.WriteStream, 'on'>,
  ignoredCodes: readonly string[],
): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (!ignoredCodes.includes(error.code ?? '')) {
      throw error;
    }
  });
}
