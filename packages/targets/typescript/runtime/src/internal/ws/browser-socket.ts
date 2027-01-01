import { StainlexError } from '../../core/error';
import type { WebSocketLike, WebSocketSocketListeners } from './socket';

/** The `data` of a browser `MessageEvent` once `binaryType` is `'arraybuffer'`. */
type BrowserMessageEvent = { data: string | ArrayBuffer };

/** The part of a browser `CloseEvent` this SDK reads. */
type BrowserCloseEvent = { code: number; reason: string };

/**
 * The part of a browser's `WebSocket` this SDK uses. It is declared here, not taken from the DOM
 * library, so the SDK compiles without it.
 */
type BrowserWebSocket = WebSocketLike & {
  binaryType: string;
  addEventListener(type: 'open' | 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: BrowserMessageEvent) => void): void;
  addEventListener(type: 'close', listener: (event: BrowserCloseEvent) => void): void;
};

/** The global `WebSocket` class, as this SDK constructs it. */
type BrowserWebSocketConstructor = new (url: string | URL) => BrowserWebSocket;

/**
 * The runtime's global `WebSocket`, declared here rather than taken from the DOM library or
 * `@types/node`, as AN 0.85.0 declares `navigator` in its own `internal/detect-platform.ts`, so the
 * SDK compiles against any `@types/node` from the Node 20 floor up: Node 20's types declare no global
 * `WebSocket`. A runtime without it leaves it undefined, which `typeof` reads without throwing.
 */
declare const WebSocket: BrowserWebSocketConstructor | undefined;

/**
 * Opens a socket with the runtime's global `WebSocket` and reports its events to `listeners`. A
 * browser cannot set handshake headers, so credentials travel in the URL's query.
 *
 * @param url - the `ws:` or `wss:` URL to open.
 * @param listeners - what to call on open, message, error and close.
 * @returns the socket, which the connection sends on and closes.
 */
export const openBrowserSocket = (url: URL, listeners: WebSocketSocketListeners): WebSocketLike => {
  if (typeof WebSocket === 'undefined') {
    throw new StainlexError('This runtime has no global WebSocket.');
  }
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  socket.addEventListener('open', () => listeners.onOpen());
  socket.addEventListener('message', (event) =>
    listeners.onMessage(typeof event.data === 'string' ? event.data : new Uint8Array(event.data)),
  );
  // A browser's error event says nothing about the cause, by design, so the error is generic.
  socket.addEventListener('error', () => listeners.onError(new Error('WebSocket error')));
  // Deno gives a dropped connection the close code 0, where the WebSocket standard says 1006
  // (https://github.com/denoland/deno/issues/37147). No socket closes with 0, so it is read as 1006.
  socket.addEventListener('close', (event) =>
    listeners.onClose(event.code === 0 ? 1006 : event.code, event.reason),
  );
  return socket;
};
