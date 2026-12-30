import type { JSX } from "solid-js";

function Icon(props: { children: JSX.Element; strokeWidth?: number }): JSX.Element {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width={props.strokeWidth ?? 1.6}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

export function FillIcon(props: { color: string | undefined }): JSX.Element {
  return (
    <span
      class="bar-swatch-dot"
      classList={{ empty: !props.color }}
      style={props.color ? { background: props.color } : undefined}
    />
  );
}

export function TextColorIcon(props: { color: string }): JSX.Element {
  return (
    <Icon>
      <path d="M4.5 11.5 8 2.5l3.5 9" />
      <path d="M5.7 8.8h4.6" />
      <line x1="2.5" y1="14" x2="13.5" y2="14" stroke={props.color} stroke-width="2.2" />
    </Icon>
  );
}

export function MinusIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M3.5 8h9" />
    </Icon>
  );
}

export function PlusIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M8 3.5v9M3.5 8h9" />
    </Icon>
  );
}

export function AlignLeftIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M2.5 4h11M2.5 8h7.5M2.5 12h9.5" />
    </Icon>
  );
}

export function AlignCenterIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M2.5 4h11M4.25 8h7.5M3.25 12h9.5" />
    </Icon>
  );
}

export function AlignRightIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M2.5 4h11M6 8h7.5M4 12h9.5" />
    </Icon>
  );
}

export function BoldIcon(): JSX.Element {
  return (
    <Icon strokeWidth={1.8}>
      <path d="M4.5 3h4a2.5 2.5 0 0 1 0 5h-4z" />
      <path d="M4.5 8h4.5a2.5 2.5 0 0 1 0 5h-4.5z" />
    </Icon>
  );
}

export function ItalicIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M6.5 3h5M4.5 13h5M9.5 3 6.5 13" />
    </Icon>
  );
}

export function BulletsIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="3.2" cy="4" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="3.2" cy="8" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="3.2" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <path d="M6 4h7.5M6 8h7.5M6 12h7.5" />
    </Icon>
  );
}

export function NumbersIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M2.5 3.3h1v2.7M2.2 6h1.6" stroke-width={1.2} />
      <path d="M2.2 10.2a1 1 0 0 1 1.8.6c0 .8-1.8 1.5-1.8 2.2h1.9" stroke-width={1.2} />
      <path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7" />
    </Icon>
  );
}

export function FrontIcon(): JSX.Element {
  return (
    <Icon>
      <rect
        x="6"
        y="2.5"
        width="7.5"
        height="7.5"
        rx="1.2"
        fill="currentColor"
        fill-opacity="0.35"
      />
      <path d="M10 10v2.3a1.2 1.2 0 0 1-1.2 1.2H3.7a1.2 1.2 0 0 1-1.2-1.2V7.2A1.2 1.2 0 0 1 3.7 6H6" />
    </Icon>
  );
}

export function BackIcon(): JSX.Element {
  return (
    <Icon>
      <rect
        x="2.5"
        y="6"
        width="7.5"
        height="7.5"
        rx="1.2"
        fill="currentColor"
        fill-opacity="0.35"
      />
      <path d="M6 6V3.7A1.2 1.2 0 0 1 7.2 2.5h5.1a1.2 1.2 0 0 1 1.2 1.2v5.1a1.2 1.2 0 0 1-1.2 1.2H10" />
    </Icon>
  );
}

export function DuplicateIcon(): JSX.Element {
  return (
    <Icon>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
      <path d="M10.5 5.5V3.7a1.2 1.2 0 0 0-1.2-1.2H3.7a1.2 1.2 0 0 0-1.2 1.2v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8" />
    </Icon>
  );
}

export function DeleteIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M3 4.5h10M6 4.5V3.3a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8v1.2" />
      <path d="M4.5 4.5l.7 8.3a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.3" />
    </Icon>
  );
}
