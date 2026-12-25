import "./status.css";
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from "solid-js";
import type { Session } from "../../session/index.ts";

const INITIAL_OFFLINE_MS = 400;
const SAVING_DELAY_MS = 400;
const BACK_ONLINE_MS = 2000;
const MAX_NOTICES = 4;

type ChipState = "offline" | "saving" | "online" | null;

const waitingLabel = (count: number) => `${count} ${count === 1 ? "change" : "changes"} waiting`;

function CloseIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

/**
 * Whether the server can be reached and how many changes wait for it, and the
 * changes that did not land, each with its reason, until the person closes them.
 */
export function Status(props: { session: Session }): JSX.Element {
  const { session } = props;
  const [showOffline, setShowOffline] = createSignal(false);
  const [showSaving, setShowSaving] = createSignal(false);
  const [showBackOnline, setShowBackOnline] = createSignal(false);

  let hasConnected = false;
  let wasOffline = false;
  let offlineTimer: ReturnType<typeof setTimeout> | undefined;
  let backOnlineTimer: ReturnType<typeof setTimeout> | undefined;

  const clearOfflineTimer = () => {
    if (offlineTimer === undefined) return;
    clearTimeout(offlineTimer);
    offlineTimer = undefined;
  };

  const clearBackOnlineTimer = () => {
    if (backOnlineTimer === undefined) return;
    clearTimeout(backOnlineTimer);
    backOnlineTimer = undefined;
  };

  onCleanup(() => {
    clearOfflineTimer();
    clearBackOnlineTimer();
  });

  createEffect(() => {
    if (session.isOnline()) {
      clearOfflineTimer();
      hasConnected = true;
      setShowOffline(false);
      if (wasOffline) {
        wasOffline = false;
        setShowBackOnline(true);
        clearBackOnlineTimer();
        backOnlineTimer = setTimeout(() => {
          backOnlineTimer = undefined;
          setShowBackOnline(false);
        }, BACK_ONLINE_MS);
      }
      return;
    }

    clearBackOnlineTimer();
    setShowBackOnline(false);
    if (hasConnected) {
      wasOffline = true;
      setShowOffline(true);
      return;
    }

    clearOfflineTimer();
    offlineTimer = setTimeout(() => {
      offlineTimer = undefined;
      wasOffline = true;
      setShowOffline(true);
    }, INITIAL_OFFLINE_MS);
  });

  const isWaitingOnline = createMemo(() => session.isOnline() && session.waiting() > 0);

  createEffect(() => {
    if (!isWaitingOnline()) {
      setShowSaving(false);
      return;
    }
    const timer = setTimeout(() => setShowSaving(true), SAVING_DELAY_MS);
    onCleanup(() => clearTimeout(timer));
  });

  createEffect(() => {
    const list = session.notices();
    if (list.length <= MAX_NOTICES) return;
    for (const old of list.slice(0, list.length - MAX_NOTICES)) {
      session.dismiss(old.id);
    }
  });

  const visibleNotices = createMemo(() => session.notices().slice(-MAX_NOTICES));

  const chipState = createMemo<ChipState>(() => {
    if (showOffline()) return "offline";
    if (showSaving()) return "saving";
    if (showBackOnline()) return "online";
    return null;
  });

  return (
    <div class="status-dock">
      <div class="status-notices" aria-live="polite" aria-relevant="additions">
        <For each={visibleNotices()}>
          {(notice) => (
            <div class="chrome panel notice">
              <span class="notice-dot" aria-hidden="true" />
              <span class="notice-text">{notice.text}</span>
              <button
                type="button"
                class="notice-close"
                aria-label="Close"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => session.dismiss(notice.id)}
              >
                <CloseIcon />
              </button>
            </div>
          )}
        </For>
      </div>
      <div class="status-live" role="status" aria-live="polite" aria-atomic="true">
        <Show when={chipState()}>
          {(state) => (
            <div class={`chrome panel status ${state()}`}>
              <span class="status-dot" aria-hidden="true" />
              <Show when={state() === "offline"}>
                <span>Offline. Your changes are kept.</span>
                <Show when={session.waiting() > 0}>
                  <span class="status-waiting">{waitingLabel(session.waiting())}</span>
                </Show>
              </Show>
              <Show when={state() === "saving"}>
                <span>Saving…</span>
              </Show>
              <Show when={state() === "online"}>
                <span>Back online</span>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
