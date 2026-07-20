import { State } from "./types";

export const COLORS = {
  processing: "#D97757",   // Claude terracotta — pulse while working
  permission: "#E3B341",   // gold
  elicitation: "#A371F7",  // purple
  idle: "#3FB950",         // green
  tile: "#1A1A1C",         // dark tile background (all states)
  tileEmpty: "#141416",    // slightly darker for unbound slots
  inactive: "#484F58",     // dim gray for disabled action-button glyphs
  frame: "#F0F6FC",        // selection frame
  danger: "#F85149",       // red
} as const;

/** Ping-pong pulse scale sequence, advanced one step per 200 ms tick (5 fps). */
export const PULSE_SCALES = [1, 0.92, 0.82, 0.74, 0.82, 0.92];

export function stateColor(state: State | null): string {
  switch (state) {
    case State.PROCESSING: return COLORS.processing;
    case State.AWAITING_PERMISSION: return COLORS.permission;
    case State.AWAITING_ELICITATION: return COLORS.elicitation;
    case State.IDLE: return COLORS.idle;
    default: return COLORS.inactive;
  }
}

/**
 * State glyphs: Lucide icon paths (ISC license, https://lucide.dev),
 * 24×24 viewBox, stroke-based. Rendered via glyphGroup() with the
 * state color; a `?` text overlay is appended where noted.
 */
const GLYPH_ACTIVITY = `<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>`;
const GLYPH_SHIELD = `<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>`;
const GLYPH_BUBBLE = `<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>`;
const GLYPH_CHECK_CIRCLE = `<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>`;

function stateGlyph(state: State): { glyph: string; overlay?: string } {
  switch (state) {
    case State.PROCESSING: return { glyph: GLYPH_ACTIVITY };
    case State.AWAITING_PERMISSION: return { glyph: GLYPH_SHIELD, overlay: "?" };
    case State.AWAITING_ELICITATION: return { glyph: GLYPH_BUBBLE, overlay: "?" };
    case State.IDLE: return { glyph: GLYPH_CHECK_CIRCLE };
    default: return { glyph: "" };
  }
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Wrap a 24×24 Lucide glyph so it renders centered at (cx, cy) with the
 * given size (px) and stroke color. `scale` additionally carries the pulse.
 */
function glyphGroup(glyph: string, color: string, cx: number, cy: number, size: number, scale = 1): string {
  if (!glyph) return "";
  const s = (size / 24) * scale;
  const tx = cx - 12 * s;
  const ty = cy - 12 * s;
  return (
    `<g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${s.toFixed(3)})" ` +
    `fill="none" stroke="${escapeXml(color)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">` +
    glyph +
    `</g>`
  );
}

/** `?` text overlay centered at (cx, cy), used inside shield/bubble glyphs. */
function questionOverlay(color: string, cx: number, cy: number, size: number, scale = 1): string {
  const fs = Math.round(size * 0.42 * scale);
  return (
    `<text x="${cx}" y="${cy + fs * 0.35}" text-anchor="middle" font-size="${fs}" font-weight="700" ` +
    `font-family="-apple-system, 'Helvetica Neue', sans-serif" fill="${escapeXml(color)}">?</text>`
  );
}

/**
 * 144×144 slot key image: dark tile, state-colored Lucide glyph in the
 * lower half (title is top-aligned on slot keys), optional selection frame.
 * The glyph scale carries the pulse for PROCESSING.
 */
export function slotImage(opts: { state: State | null; selected: boolean; pulseScale?: number }): string {
  const frame = opts.selected
    ? `<rect x="5" y="5" width="134" height="134" rx="14" fill="none" stroke="${COLORS.frame}" stroke-width="3"/>`
    : "";

  let content: string;
  if (opts.state === null) {
    // Unbound slot: darker tile with a dim center dot.
    content = `<circle cx="72" cy="92" r="5" fill="${COLORS.inactive}" opacity="0.5"/>`;
  } else {
    const color = stateColor(opts.state);
    const { glyph, overlay } = stateGlyph(opts.state);
    const scale = opts.pulseScale ?? 1;
    content = glyphGroup(glyph, color, 72, 92, 56, scale);
    // Shield/bubble carry their `?` slightly above the glyph center.
    if (overlay) content += questionOverlay(color, 72, opts.state === State.AWAITING_PERMISSION ? 88 : 90, 56, scale);
  }

  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${opts.state === null ? COLORS.tileEmpty : COLORS.tile}"/>` +
    content + frame +
    `</svg>`,
  );
}

/**
 * 144×144 action key image: dark tile plus a 24×24 Lucide-style glyph
 * fragment rendered in `color`, centered in the upper half (titles on
 * action keys are bottom-aligned). `cy` shifts the glyph vertically.
 */
export function actionIcon(color: string, glyph: string, cy = 58): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${COLORS.tile}"/>` +
    glyphGroup(glyph, color, 72, cy, 58) +
    `</svg>`,
  );
}

/**
 * 144×144 action key image, filled variant: rounded box in `color` with a
 * white glyph — used by the active Approve/Always/Deny keys, where a solid
 * color block reads faster than a colored glyph on dark.
 */
export function actionIconFilled(color: string, glyph: string, cy = 58): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${escapeXml(color)}"/>` +
    glyphGroup(glyph, "#FFFFFF", 72, cy, 58) +
    `</svg>`,
  );
}
