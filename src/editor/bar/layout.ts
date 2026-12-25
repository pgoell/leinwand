import type { Box } from "../../deck/index.js";

export const FONT_SIZES = [
  12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96, 120, 144,
] as const;

export const MIN_FONT_SIZE = FONT_SIZES[0];
export const MAX_FONT_SIZE = FONT_SIZES[FONT_SIZES.length - 1] ?? 144;

export const TOOLBAR_CLEARANCE = 64;
export const BAR_GAP = 12;
export const EDGE_MARGIN = 8;

/** Next font size step up or down from `current`, clamped to `FONT_SIZES`. */
export function stepSize(current: number, direction: -1 | 1): number {
  if (direction === 1) {
    return FONT_SIZES.find((size) => size > current) ?? MAX_FONT_SIZE;
  }
  for (let i = FONT_SIZES.length - 1; i >= 0; i--) {
    const size = FONT_SIZES[i];
    if (size !== undefined && size < current) return size;
  }
  return MIN_FONT_SIZE;
}

/** Bounding box enclosing all given boxes. */
export function unionBox(boxes: Box[]): Box | null {
  const first = boxes[0];
  if (!first) return null;
  let minX = first.x;
  let minY = first.y;
  let maxX = first.x + first.w;
  let maxY = first.y + first.h;
  for (let i = 1; i < boxes.length; i++) {
    const box = boxes[i];
    if (!box) continue;
    if (box.x < minX) minX = box.x;
    if (box.y < minY) minY = box.y;
    if (box.x + box.w > maxX) maxX = box.x + box.w;
    if (box.y + box.h > maxY) maxY = box.y + box.h;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Places the bar centred above `target` with `BAR_GAP` clearance, or below if
 * it would enter the top `TOOLBAR_CLEARANCE` strip, always inside `viewport`.
 */
export function placeBar(
  target: Box,
  bar: { w: number; h: number },
  viewport: { w: number; h: number },
): { x: number; y: number; placed: "above" | "below" } {
  const idealX = target.x + target.w / 2 - bar.w / 2;
  const maxX = Math.max(EDGE_MARGIN, viewport.w - bar.w - EDGE_MARGIN);
  const x = Math.min(Math.max(idealX, EDGE_MARGIN), maxX);

  const aboveY = target.y - BAR_GAP - bar.h;
  const belowY = target.y + target.h + BAR_GAP;
  const maxY = Math.max(TOOLBAR_CLEARANCE, viewport.h - bar.h - EDGE_MARGIN);

  if (aboveY >= TOOLBAR_CLEARANCE) {
    return { x, y: Math.min(aboveY, maxY), placed: "above" };
  }
  return { x, y: Math.min(Math.max(belowY, TOOLBAR_CLEARANCE), maxY), placed: "below" };
}

/** Normalizes 3- or 6-digit hex colour strings to lowercase `#rrggbb`. */
export function normalizeHex(color: string | undefined, fallback = "#1d2733"): string {
  if (!color) return fallback;
  const trimmed = color.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const r = trimmed[1] ?? "0";
    const g = trimmed[2] ?? "0";
    const b = trimmed[3] ?? "0";
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}
