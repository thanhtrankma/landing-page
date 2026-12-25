import { CanvasTexture, Color, ImageLoader, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from "three";
import type { Palette, Photo, Quality } from "./types";

// Small helpers shared by the scenes.

/** Repeatable random numbers, so a scene looks the same on every visit. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (v: number, a = 0, b = 1) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent easing towards a target. */
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));

const mix = (a: string, b: string, t: number) => `#${new Color(a).lerp(new Color(b), t).getHexString()}`;

export const makePalette = (c1: string, c2: string): Palette => ({
  c1,
  c2,
  deep: mix("#03030a", c1, 0.07),
  white: mix("#ffffff", c2, 0.12),
  gold: "#ffd9a0",
});

export function makeGlow(): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.18, "rgba(255,255,255,0.75)");
  r.addColorStop(0.45, "rgba(255,255,255,0.18)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

export function photoLoader(quality: Quality) {
  const cache = new Map<string, Promise<Photo>>();
  const max = quality === "high" ? 1024 : 640;
  const loader = new ImageLoader();
  loader.setCrossOrigin("anonymous");
  const load = async (src: string): Promise<Photo> => {
    const url = new URL(src, window.location.href);
    // The page shows the same photo in an <img> without CORS; a separate address keeps that cached answer
    // (which has no CORS header) from being reused here.
    if (url.origin !== window.location.origin && url.protocol !== "data:" && url.protocol !== "blob:") url.searchParams.set("gl", "1");
    const img = await loader.loadAsync(url.href);
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 4;
    return { texture, aspect: c.width / c.height };
  };
  return {
    load(src: string) {
      let p = cache.get(src);
      if (!p) cache.set(src, (p = load(src)));
      return p;
    },
    dispose() {
      cache.forEach((p) => p.then((x) => x.texture.dispose()).catch(() => {}));
      cache.clear();
    },
  };
}

/** GLSL: value noise and fbm, for shader materials. */
export const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yzx+33.33); return fract((p.x+p.y)*p.z); }
float noise3(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise3(p); p=p*2.03+vec3(11.7,3.1,7.9); a*=.5; } return s; }
`;
