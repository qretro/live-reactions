import type { ReactionMessage } from "../protocol";
import type { ReactionTransport } from "../types";

export interface WebSocketTransportOptions {
  url: string | (() => string);
  /** sent as `{ room, ...message }` so a single endpoint can host many rooms */
  room?: string;
  protocols?: string | string[];
  reconnect?: boolean;
  /** first retry delay; doubles up to maxDelayMs */
  reconnectDelayMs?: number;
  maxDelayMs?: number;
  onError?: (error: unknown) => void;
}

/**
 * Raw WebSocket transport. A reaction is only meaningful while it is in flight, so
 * nothing is buffered while the socket is down; a dropped one is simply not shown.
 */
export function websocketTransport(options: WebSocketTransportOptions): ReactionTransport {
  const {
    url,
    room,
    protocols,
    reconnect = true,
    reconnectDelayMs = 500,
    maxDelayMs = 10_000,
    onError,
  } = options;

  const handlers = new Set<(raw: unknown, senderId?: string) => void>();

  let socket: WebSocket | null = null;
  let delay = reconnectDelayMs;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  function scheduleRetry(): void {
    if (!reconnect || closed || retryTimer)
      return;

    retryTimer = setTimeout(() => {
      retryTimer = null;
      delay = Math.min(delay * 2, maxDelayMs);
      connect();
    }, delay);
  }

  function connect(): void {
    if (closed)
      return;

    try {
      const target = typeof url === "function" ? url() : url;
      socket = protocols === undefined ? new WebSocket(target) : new WebSocket(target, protocols);
    }
    catch (error) {
      onError?.(error);
      scheduleRetry();
      return;
    }

    socket.addEventListener("open", () => {
      delay = reconnectDelayMs;
    });

    socket.addEventListener("message", (event: MessageEvent) => {
      let data: unknown = event.data;

      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        }
        catch {
          return;
        }
      }

      const senderId
        = typeof data === "object" && data !== null && typeof (data as { from?: unknown }).from === "string"
          ? (data as { from: string }).from
          : undefined;

      for (const handler of handlers) handler(data, senderId);
    });

    socket.addEventListener("close", () => {
      socket = null;
      scheduleRetry();
    });

    socket.addEventListener("error", (event) => {
      onError?.(event);
    });
  }

  connect();

  return {
    send(message: ReactionMessage) {
      if (socket?.readyState !== WebSocket.OPEN)
        return;

      socket.send(JSON.stringify(room === undefined ? message : { ...message, room }));
    },
    onMessage(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    close() {
      closed = true;
      if (retryTimer)
        clearTimeout(retryTimer);
      handlers.clear();
      socket?.close();
      socket = null;
    },
  };
}
