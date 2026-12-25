import { For, type JSX, Show } from "solid-js";
import { normalizeHex } from "./layout.ts";

export const PALETTE = [
  "#1d2733",
  "#5b6b7b",
  "#ffffff",
  "#fbf3e4",
  "#1f5673",
  "#2f6fed",
  "#2a9d8f",
  "#e9c46a",
  "#e4572e",
  "#c83e63",
] as const;

export function Palette(props: {
  value: string | undefined;
  allowNone?: boolean;
  flipUp?: boolean;
  onPick: (color: string) => void;
  onClear?: () => void;
}): JSX.Element {
  const current = () => (props.value ? normalizeHex(props.value, "") : undefined);
  return (
    <div class="panel bar-palette" classList={{ up: props.flipUp }}>
      <div class="bar-swatches">
        <For each={PALETTE}>
          {(color) => (
            <button
              type="button"
              class="bar-swatch-btn"
              classList={{ on: current() === color }}
              aria-label={color}
              title={color}
              onClick={() => props.onPick(color)}
            >
              <span class="bar-swatch-dot" style={{ background: color }} />
            </button>
          )}
        </For>
        <Show when={props.allowNone && props.onClear}>
          <button
            type="button"
            class="bar-swatch-btn"
            classList={{ on: props.value === undefined }}
            aria-label="No fill"
            title="No fill"
            onClick={() => props.onClear?.()}
          >
            <span class="bar-swatch-dot empty" />
          </button>
        </Show>
        <label class="bar-custom-color" title="Custom colour">
          <input
            type="color"
            aria-label="Custom colour"
            value={normalizeHex(props.value)}
            onChange={(event) => props.onPick(event.currentTarget.value.toLowerCase())}
          />
          <span class="bar-custom-ring" />
        </label>
      </div>
    </div>
  );
}
