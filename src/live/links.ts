import type { ClientMessage, Link, ServerMessage, Who } from "./protocol.ts";
import type { Room } from "./room.ts";
import { hear } from "./serve.ts";

/** A way to a room in this process, for one writer. Every answer comes before `send` returns. */
export function localLink(room: Room): Link {
  let handler: (message: ServerMessage) => void = () => {};
  let who: Who | undefined;
  return {
    send(message) {
      if (message.type === "hello") who = message.who;
      if (!who) return;
      const { back, all } = hear(room, who, message);
      for (const answer of [...all, ...back]) handler(answer);
    },
    listen(next) {
      handler = next;
    },
    watch: (next) => next(true),
  };
}

const RETRY_MS = [250, 500, 1000, 2000, 4000];

/** A way to a room over a WebSocket. It connects again by itself when the connection breaks. */
export function socketLink(url: string): Link {
  let socket: WebSocket | undefined;
  let handler: (message: ServerMessage) => void = () => {};
  let watcher: (isOpen: boolean) => void = () => {};
  let failures = 0;

  function connect() {
    const next = new WebSocket(url);
    socket = next;
    next.onopen = () => {
      failures = 0;
      watcher(true);
    };
    next.onmessage = (event) => handler(JSON.parse(event.data));
    next.onclose = () => {
      if (socket !== next) return;
      watcher(false);
      setTimeout(connect, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
    };
  }

  return {
    send(message: ClientMessage) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    listen(next) {
      handler = next;
    },
    watch(next) {
      watcher = next;
      connect();
    },
  };
}
