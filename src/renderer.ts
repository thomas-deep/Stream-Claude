import { State } from "./types";

export const COLORS = {
  processing: "#1f6feb",   // blue
  permission: "#d29922",   // gold
  elicitation: "#8957e5",  // purple
  idle: "#2ea043",         // green
  empty: "#21262d",        // dark gray
  inactive: "#555555",     // gray for disabled action buttons
  frame: "#f0f6fc",        // selection frame
  danger: "#da3633",       // red
} as const;

/** Ping-pong pulse scale sequence, advanced one step per 200 ms tick (5 fps). */
export const PULSE_SCALES = [1, 0.92, 0.82, 0.74, 0.82, 0.92];

export function stateColor(state: State | null): string {
  switch (state) {
    case State.PROCESSING: return COLORS.processing;
    case State.AWAITING_PERMISSION: return COLORS.permission;
    case State.AWAITING_ELICITATION: return COLORS.elicitation;
    case State.IDLE: return COLORS.idle;
    default: return COLORS.empty;
  }
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * 144×144 slot key image: colored background, a white disc whose radius
 * carries the pulse, and an optional selection frame overlay.
 */
export function slotImage(opts: { color: string; selected: boolean; pulseScale?: number }): string {
  const r = Math.round(30 * (opts.pulseScale ?? 1));
  const frame = opts.selected
    ? `<rect x="5" y="5" width="134" height="134" rx="14" fill="none" stroke="${COLORS.frame}" stroke-width="7"/>`
    : "";
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${escapeXml(opts.color)}"/>` +
    `<circle cx="72" cy="60" r="${r}" fill="#ffffff" opacity="0.9"/>` +
    frame +
    `</svg>`,
  );
}

/** 144×144 action key image: colored background plus an SVG glyph fragment. */
export function actionIcon(color: string, glyph: string): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${escapeXml(color)}"/>` +
    `${glyph}</svg>`,
  );
}
