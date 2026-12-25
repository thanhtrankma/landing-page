import { CanvasTexture, Color, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from "three";
import { heartAt, HEART_MID } from "./morph";
import type { Kit, Photo } from "./types";

// The printed side of the wedding card at the centre, drawn on a 2D canvas: the cover photo melting into tinted
// paper, names, date and a fine gold frame. Without a photo, a monogram in a wreath takes its place.

/** Card size in world units. */
export const CARD = { w: 4.4, h: 6.2, r: 0.26 };

const TAU = Math.PI * 2;
/** All measures below are hundredths of the card's width. */
const TALL = (100 * CARD.h) / CARD.w;

const spaced = (text: string) => [...text.normalize("NFC")].join("\u200A\u200A");
const initial = (name: string) => [...(name.trim().split(/\s+/).pop() ?? "").normalize("NFC")][0]?.toUpperCase() ?? "";

export type CardFace = {
  map: Texture;
  /** White where the print is gold foil: those parts catch the light. */
  foil: Texture;
};

/** Await kit.fontsReady and the fonts of the names first. */
export function drawCardFace(kit: Kit, photo: Photo | null): CardFace {
  const { palette, data, fonts } = kit;
  const tint = (from: string, to: string, t: number) => `#${new Color(from).lerp(new Color(to), t).getHexString()}`;
  const paper = tint(palette.c1, "#05030a", 0.72);
  const edge = tint(palette.c1, "#030208", 0.88);
  const gold = tint(palette.gold, palette.c2, 0.3);

  const sheet = (width: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round((width * TALL) / 100);
    const g = canvas.getContext("2d")!;
    g.scale(width / 100, width / 100);
    g.lineCap = "round";
    g.lineJoin = "round";
    return { canvas, g };
  };
  const size = kit.quality === "high" ? 1320 : 880;
  const face = sheet(size);
  const shine = sheet(size / 2);
  shine.g.fillStyle = "#000";
  shine.g.fillRect(0, 0, 100, TALL);

  const { g } = face;
  const ground = g.createRadialGradient(50, 100, 10, 50, 80, 105);
  ground.addColorStop(0, paper);
  ground.addColorStop(1, edge);
  g.fillStyle = ground;
  g.fillRect(0, 0, 100, TALL);

  if (photo) {
    const img = photo.texture.image as HTMLCanvasElement;
    const box = { w: 100, h: 97 };
    const k = Math.max(box.w / img.width, box.h / img.height);
    const pos = data.coverPos;
    const w = img.width * k;
    const h = img.height * k;
    // The same crop as object-position on the page; portraits keep a little more of the top, where faces are.
    const fx = (pos?.x ?? 50) / 100;
    const fy = (pos?.y ?? 32) / 100;
    const layer = sheet(size);
    layer.g.imageSmoothingQuality = "high";
    layer.g.drawImage(img, (box.w - w) * fx, (box.h - h) * fy, w, h);
    // The photo melts into the paper at the foot, and a little along the frame so the gold lines show on pale photos.
    layer.g.globalCompositeOperation = "destination-out";
    const melt = (x0: number, y0: number, x1: number, y1: number, from: number, to: number) => {
      const m = layer.g.createLinearGradient(x0, y0, x1, y1);
      // Eased by hand: a two-stop gradient shows a visible line where it starts.
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        m.addColorStop(t, `rgba(0,0,0,${from + (to - from) * t * t * (3 - 2 * t)})`);
      }
      layer.g.fillStyle = m;
      layer.g.fillRect(0, 0, 100, TALL);
    };
    melt(0, 60, 0, 96, 0, 1);
    melt(0, 0, 0, 13, 0.5, 0);
    melt(0, 0, 10, 0, 0.42, 0);
    melt(100, 0, 90, 0, 0.42, 0);
    g.drawImage(layer.canvas, 0, 0, 100, TALL);
  }

  /** Draws the same marks as print on the card and on the foil mask, `metal` telling how strongly they catch light. */
  const print = (colour: string, metal: string, draw: (c: CanvasRenderingContext2D) => void) => {
    for (const c of [g, shine.g]) {
      c.save();
      c.fillStyle = c.strokeStyle = c === g ? colour : metal;
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      draw(c);
      c.restore();
    }
  };
  const heart = (c: CanvasRenderingContext2D, x: number, y: number, width: number) => {
    c.beginPath();
    for (let i = 0; i <= 60; i++) {
      const [hx, hy] = heartAt((i / 60) * TAU);
      c.lineTo(x + (hx * width) / 32, y - ((hy - HEART_MID) * width) / 32);
    }
    c.closePath();
  };
  /** Largest font size up to `max` at which the text is at most `width` wide. */
  const fit = (text: string, family: string, width: number, max: number) => {
    g.font = `${max}px ${family}`;
    return Math.min(max, (max * width) / Math.max(1, g.measureText(text).width));
  };

  // Frame: two fine lines with a small flourish in every corner.
  print(gold, "#fff", (c) => {
    c.lineWidth = 0.42;
    c.beginPath();
    c.roundRect(3.4, 3.4, 93.2, TALL - 6.8, 3.4);
    c.stroke();
    c.lineWidth = 0.18;
    const inset = 5;
    const arm = 9;
    c.beginPath();
    for (const [sx, sy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const x = sx ? 100 - inset : inset;
      const y = sy ? TALL - inset : inset;
      const dx = sx ? -1 : 1;
      const dy = sy ? -1 : 1;
      c.moveTo(x, y + dy * (arm + 10));
      c.lineTo(x, y + dy * arm);
      c.quadraticCurveTo(x + dx * arm, y + dy * arm, x + dx * arm, y);
      c.lineTo(x + dx * (arm + 10), y);
      c.moveTo(x + dx * 5.4, y + dy * 3.2);
      c.arc(x + dx * 3.2, y + dy * 3.2, 2.2, 0, TAU);
    }
    c.stroke();
  });
  print(gold, "#fff", (c) => {
    for (const x of [5 + 3.2, 100 - 5 - 3.2]) {
      for (const y of [5 + 3.2, TALL - 5 - 3.2]) {
        heart(c, x, y, 2.3);
        c.fill();
      }
    }
  });

  if (!photo) {
    const x = 50;
    const y = 48;
    print(gold, "#fff", (c) => {
      c.lineWidth = 0.35;
      c.beginPath();
      c.arc(x, y, 23.5, 0, TAU);
      c.stroke();
      c.lineWidth = 0.16;
      c.beginPath();
      c.arc(x, y, 21.6, 0, TAU);
      c.stroke();
      // Two laurel branches from the foot of the ring, open at the top.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 17; i++) {
          const a = Math.PI / 2 + side * (0.16 + i * 0.158);
          const size = 5.6 - i * 0.16;
          for (const lean of [-1, 1]) {
            c.save();
            c.translate(x + Math.cos(a) * 27, y + Math.sin(a) * 27);
            c.rotate(a + side * (Math.PI / 2) + lean * 0.62);
            c.globalAlpha = lean > 0 ? 0.95 : 0.6;
            c.beginPath();
            c.moveTo(0, 0);
            c.quadraticCurveTo(size * 0.5, -size * 0.34, size, 0);
            c.quadraticCurveTo(size * 0.5, size * 0.34, 0, 0);
            c.fill();
            c.restore();
          }
        }
      }
      heart(c, x, y + 27.4, 4.4);
      c.fill();
    });
    print(tint(palette.white, palette.c2, 0.35), "#333", (c) => {
      const letters = [initial(data.first), initial(data.second)];
      const big = Math.min(...letters.map((l) => fit(l, fonts.script, 13.5, 19)));
      c.font = `${big}px ${fonts.script}`;
      c.fillText(letters[0], x - 9.2, y + big * 0.3);
      c.fillText(letters[1], x + 8, y + big * 0.3);
    });
    print(gold, "#fff", (c) => {
      heart(c, x, y + 1.6, 3);
      c.fill();
    });
  }

  const names = [data.first, data.second].map((n) => n.normalize("NFC").trim());
  const sizes = names.map((n) => fit(n, fonts.script, 80, 16.5));
  const least = Math.min(...sizes);
  print(tint(palette.white, palette.c2, 0.35), "#333", (c) => {
    names.forEach((name, i) => {
      // One long name must not leave the other far bigger.
      c.font = `${Math.min(sizes[i], least * 1.3)}px ${fonts.script}`;
      if (c === g) {
        c.shadowColor = edge;
        c.shadowBlur = size * 0.012;
      }
      c.fillText(name, 50, i ? 114.6 : 97.2);
    });
  });
  print(gold, "#fff", (c) => {
    heart(c, 50, 103.4, 3.4);
    c.fill();
    if (least < 11) {
      // Smaller names leave room for a rule; larger ones reach into it with their tails.
      c.lineWidth = 0.22;
      c.beginPath();
      for (const s of [-1, 1]) {
        c.moveTo(50 + s * 4.5, 103.2);
        c.lineTo(50 + s * 15, 103.2);
      }
      c.stroke();
    }
    const line = spaced("THIỆP MỜI CƯỚI");
    const date = data.date.trim();
    if (date) {
      c.font = `${fit(date, fonts.serif, 60, 5.6)}px ${fonts.serif}`;
      c.fillText(date, 50, 124.6);
    }
    c.font = `${fit(line, fonts.sans, 60, 2.9)}px ${fonts.sans}`;
    c.fillText(line, 50, date ? 131 : 127);
  });

  const map = new CanvasTexture(face.canvas);
  map.colorSpace = SRGBColorSpace;
  const foil = new CanvasTexture(shine.canvas);
  for (const t of [map, foil]) {
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 8;
  }
  return { map, foil };
}
