import { themeDef, themeVariant, type InviteTheme } from "@/lib/invites/types";

// The universe view keeps the card's own colours, but themes are drawn on paper: their main colour is often too
// dark or too grey to glow in space. This keeps the hue and lifts it. No three.js here: the page imports it.

type Hsl = [h: number, s: number, l: number];

function toHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}

function toHex([h, s, l]: Hsl) {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const limit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const GREY = 0.12;

/** c1 = glowing main tint, c2 = pale accent light, both from the card's theme and colour variant. */
export function cosmosColors(theme: InviteTheme, color: string): { c1: string; c2: string } {
  const v = themeVariant(theme, color);
  const main = toHsl(v.c1);
  const accent = toHsl(v.c2 ?? themeDef(theme).colors[1]);
  // Black-and-white designs: take the hue from the accent, else a soft violet.
  const base: Hsl = main[1] >= GREY ? main : accent[1] >= GREY ? accent : [252, 0.8, 0.6];
  const light: Hsl = accent[1] >= GREY ? accent : [(base[0] + 40) % 360, 0.7, 0.8];
  return {
    c1: toHex([base[0], limit(base[1], 0.55, 0.9), limit(base[2], 0.52, 0.64)]),
    c2: toHex([light[0], limit(light[1], 0.55, 0.95), limit(light[2], 0.78, 0.86)]),
  };
}
