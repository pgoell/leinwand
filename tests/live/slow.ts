import {
  type ClientMessage,
  createRoom,
  hear,
  type Link,
  type Room,
  type ServerMessage,
  type Who,
} from "../../src/live/index.ts";

/**
 * A way to a room that delivers nothing by itself: each `step` lets the client
 * hear one answer of the room, or the room hear the client's oldest message.
 * `cut` and `mend` break the way and bring it back.
 */
export function slowLink(room: Room) {
  let handler: (message: ServerMessage) => void = () => {};
  let watcher: (isOpen: boolean) => void = () => {};
  let who: Who | undefined;
  let isOpen = true;
  const sent: ClientMessage[] = [];
  const link: Link = {
    send(message) {
      if (isOpen) sent.push(message);
    },
    listen(next) {
      handler = next;
    },
    watch(next) {
      watcher = next;
      next(true);
    },
  };
  const answers: ServerMessage[] = [];
  function step() {
    const answer = answers.shift();
    if (answer) {
      handler(answer);
      return true;
    }
    const message = sent.shift();
    if (!message) return false;
    if (message.type === "hello") who = message.who;
    if (!who) return true;
    const { back, all } = hear(room, who, message);
    answers.push(...JSON.parse(JSON.stringify([...all, ...back])));
    return true;
  }
  return {
    link,
    step,
    /** Delivers everything, also what the answers make the client send. */
    drain() {
      while (step());
    },
    waiting: () => sent.length,
    /** Lets the client hear what the room says to everyone after another writer's change. */
    tell(...messages: ServerMessage[]) {
      answers.push(...JSON.parse(JSON.stringify(messages)));
    },
    cut() {
      isOpen = false;
      sent.length = 0;
      answers.length = 0;
      watcher(false);
    },
    mend() {
      isOpen = true;
      watcher(true);
    },
  };
}

export { createRoom };
