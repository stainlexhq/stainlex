import { lstatSync, unlinkSync } from 'node:fs';
import type { Server as HttpServer } from 'node:http';
import { connect } from 'node:net';

/** Where the server listens. */
export interface ListeningPlace {
  host: string;
  port: number;
  /** The Unix socket, in place of the port. */
  socket: string | undefined;
}

/**
 * Starts to listen, and waits until it does. A socket file that a server left behind when it crashed is removed.
 *
 * @throws Error when it cannot listen there.
 */
export async function listen(listener: HttpServer, place: ListeningPlace): Promise<void> {
  const { socket } = place;
  if (socket !== undefined && process.platform === 'win32' && !/^\\\\[.?]\\pipe\\/.test(socket)) {
    throw new Error(
      '--socket: Windows has named pipes in place of socket files. Use one, such as \\\\.\\pipe\\mcp-server, or use --port.',
    );
  }
  try {
    await tryToListen(listener, place);
  } catch (error) {
    if (socket === undefined || !(await isLeftBehind(socket, error))) {
      throw error;
    }
    unlinkSync(socket);
    await tryToListen(listener, place);
  }
}

function tryToListen(listener: HttpServer, { host, port, socket }: ListeningPlace): Promise<void> {
  return new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(socket === undefined ? { host, port } : { path: socket }, () => {
      listener.off('error', reject);
      resolve();
    });
  });
}

/** Whether a path is taken by a socket file on which nothing answers. A file of any other kind is never one. */
async function isLeftBehind(path: string, error: unknown): Promise<boolean> {
  const isTaken = error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
  if (!isTaken || process.platform === 'win32' || !lstatSync(path).isSocket()) {
    return false;
  }
  return new Promise((resolve) => {
    const probe = connect(path);
    probe.once('connect', () => {
      probe.destroy();
      resolve(false);
    });
    probe.once('error', (reason: NodeJS.ErrnoException) => {
      resolve(reason.code === 'ECONNREFUSED');
    });
  });
}
