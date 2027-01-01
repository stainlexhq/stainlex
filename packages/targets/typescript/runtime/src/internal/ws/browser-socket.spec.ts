import { afterEach, describe, expect, it, vi } from 'vitest';

import { openBrowserSocket } from './browser-socket';
import type { WebSocketSocketListeners } from './socket';

type FakeEventListener = (event: unknown) => void;

/** A stand-in for a browser's global `WebSocket`, recording how it was built and its listeners. */
class FakeBrowserWebSocket {
  static built: FakeBrowserWebSocket[] = [];
  readonly readyState = 0;
  binaryType = 'blob';
  readonly listeners = new Map<string, FakeEventListener>();
  readonly send = vi.fn();
  readonly close = vi.fn();

  constructor(readonly url: string | URL) {
    FakeBrowserWebSocket.built.push(this);
  }

  addEventListener(type: string, listener: FakeEventListener): void {
    this.listeners.set(type, listener);
  }

  /** Dispatches `event` to the listener registered for `type`, as a browser would. */
  fire(type: string, event: unknown): void {
    this.listeners.get(type)?.(event);
  }
}

/** Listeners that record every call. */
function recordListeners(): WebSocketSocketListeners {
  return { onOpen: vi.fn(), onMessage: vi.fn(), onError: vi.fn(), onClose: vi.fn() };
}

describe('openBrowserSocket', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the URL with the global WebSocket, reading binary frames as array buffers', () => {
    vi.stubGlobal('WebSocket', FakeBrowserWebSocket);
    const url = new URL('wss://api.example.invalid/realtime?key=k');

    const socket = openBrowserSocket(url, recordListeners());
    const built = FakeBrowserWebSocket.built[FakeBrowserWebSocket.built.length - 1];

    expect(built?.url).toBe(url);
    expect(built?.binaryType).toBe('arraybuffer');
    expect(socket).toBe(built);
  });

  it('turns DOM events into the adapter listeners', () => {
    vi.stubGlobal('WebSocket', FakeBrowserWebSocket);
    const listeners = recordListeners();
    openBrowserSocket(new URL('ws://localhost/'), listeners);
    const built = FakeBrowserWebSocket.built[FakeBrowserWebSocket.built.length - 1];

    built?.fire('open', {});
    built?.fire('message', { data: '{"type":"hello"}' });
    built?.fire('message', { data: new Uint8Array([7]).buffer });
    built?.fire('error', {});
    built?.fire('close', { code: 1006, reason: '' });

    expect(listeners.onOpen).toHaveBeenCalledOnce();
    expect(listeners.onMessage).toHaveBeenNthCalledWith(1, '{"type":"hello"}');
    expect(listeners.onMessage).toHaveBeenNthCalledWith(2, new Uint8Array([7]));
    expect(listeners.onError).toHaveBeenCalledWith(new Error('WebSocket error'));
    expect(listeners.onClose).toHaveBeenCalledWith(1006, '');
  });

  it('reports a close event of code 0, as Deno gives after a dropped connection, as 1006', () => {
    vi.stubGlobal('WebSocket', FakeBrowserWebSocket);
    const listeners = recordListeners();
    openBrowserSocket(new URL('ws://localhost/'), listeners);
    const built = FakeBrowserWebSocket.built[FakeBrowserWebSocket.built.length - 1];

    built?.fire('close', { code: 0, reason: '' });

    expect(listeners.onClose).toHaveBeenCalledWith(1006, '');
  });

  it('throws when the runtime has no global WebSocket', () => {
    vi.stubGlobal('WebSocket', undefined);

    expect(() => openBrowserSocket(new URL('ws://localhost/'), recordListeners())).toThrow(
      'This runtime has no global WebSocket.',
    );
  });
});
