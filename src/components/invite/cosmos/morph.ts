import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Points, ShaderMaterial, Vector2, type IUniform, type Texture } from "three";
import type { Kit } from "./types";

// Particle tools for the centre of the universe: soft round points moved entirely by a vertex shader, and the
// heart curve in TypeScript and GLSL.

/** The heart outline, about 32 wide (x ±16) and 29 tall (y -17…12), t in 0…2π from the cleft clockwise. */
export const heartAt = (t: number): [number, number] => [
  16 * Math.sin(t) ** 3,
  13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
];
/** Turns an evenly spaced angle into one that is evenly spaced along the outline (the curve lingers at the cleft and the tip). */
export const heartEven = (s: number) => s + 0.34 * Math.sin(2 * s);
/** Centre and radius of the largest circle that fits inside that outline (y of the centre). */
export const HEART_MID = -3.4;

export const HEART_GLSL = /* glsl */ `
vec2 heartAt(float a){
  float t = a + .34 * sin(2. * a); /* even speed, as heartEven */
  float s = sin(t);
  return vec2(16.*s*s*s, 13.*cos(t)-5.*cos(2.*t)-2.*cos(3.*t)-cos(4.*t));
}
`;

const VERTEX_HEAD = /* glsl */ `
uniform float uPx;
uniform float uTime;
uniform float uAlpha;
uniform float uMaxPx;
varying vec4 vC;
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
/* size is the diameter in world units. Points under 2 px keep that size and dim instead, so they do not flicker. */
void emit(vec3 p, float size, vec3 color, float alpha){
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  float px = size * projectionMatrix[1][1] * uPx * .5 / max(.1, -mv.z);
  float s = clamp(px, 2., uPx * uMaxPx);
  gl_PointSize = s;
  vC = vec4(color, alpha * uAlpha * min(1., px * px / (s * s)) * smoothstep(.6, 5., -mv.z));
}
`;

/** Without the glow pass colours are blended in sRGB, where faint light needs a higher alpha to look the same. */
export const lift = (kit: Kit) => ({ value: kit.quality === "low" ? 0.72 : 1 });

const FRAGMENT = /* glsl */ `
uniform float uLift;
varying vec4 vC;
void main(){
  float d = length(gl_PointCoord - .5) * 2.;
  float a = max(0., 1. - d);
  a = a * a * (.55 + .45 * smoothstep(.5, 1., a)) * 1.25;
  a = pow(a * max(vC.a, 0.), uLift);
  if (a < .003) discard;
  gl_FragColor = vec4(vC.rgb, min(a, 1.));
  #include <colorspace_fragment>
}
`;

type Uniforms = Record<string, IUniform>;
const buffer = new Vector2();

/**
 * Soft light points. `vertex` declares its attributes and a main() that calls emit(position, size, colour, alpha).
 * One attribute must be called "position". Set uTime and uAlpha every frame.
 */
export function lightPoints<U extends Uniforms>(kit: Kit, o: {
  attributes: Record<string, { data: Float32Array; size: number }>;
  vertex: string;
  uniforms: U;
  fragment?: string;
  /** Largest point, as a share of the screen height. */
  maxSize?: number;
}) {
  const geometry = new BufferGeometry();
  for (const [name, a] of Object.entries(o.attributes)) geometry.setAttribute(name, new BufferAttribute(a.data, a.size));
  const uniforms = { uPx: { value: 844 }, uTime: { value: 0 }, uAlpha: { value: 1 }, uMaxPx: { value: o.maxSize ?? 0.05 }, uLift: lift(kit), ...o.uniforms };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_HEAD + o.vertex,
    fragmentShader: o.fragment ?? FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => {
    uniforms.uPx.value = renderer.getDrawingBufferSize(buffer).y;
  };
  return { points, uniforms, geometry };
}

/**
 * One star of the particle heart, in outline units around its centre: an inflated shell, dense near the outline and
 * thin in front of and behind the middle, where a photo sits.
 */
export function heartStar(rand: () => number): [number, number, number] {
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
  const [x, y] = heartAt(heartEven(rand() * Math.PI * 2));
  const kind = rand();
  const s = kind < 0.62 ? 1 + gauss() * 0.07 : kind < 0.9 ? 1 - rand() ** 1.6 * 0.3 : 1 + rand() ** 2 * 0.32;
  const depth = 7.5 * Math.sqrt(1 - Math.min(1, s) ** 2);
  return [x * s, (y - HEART_MID) * s, (rand() < 0.5 ? -depth : depth) + gauss() * 1.3];
}

/** A blurred white heart outline on a transparent square; HEART_SPREAD curve units from its centre to its edge. */
export const HEART_SPREAD = 26;
export function heartGlow(blur: number, width: number): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const k = 128 / HEART_SPREAD;
  g.translate(-1000, 0);
  g.beginPath();
  for (let i = 0; i <= 120; i++) {
    const [x, y] = heartAt((i / 120) * Math.PI * 2);
    g.lineTo(128 + x * k, 128 - (y - HEART_MID) * k);
  }
  g.closePath();
  g.lineWidth = width;
  g.lineJoin = "round";
  // Canvas blur filters do not exist in Safari; a shadow does the same. The sharp stroke itself falls outside the canvas.
  g.shadowColor = "#fff";
  g.shadowBlur = blur;
  g.shadowOffsetX = 1000;
  g.strokeStyle = "#fff";
  g.stroke();
  g.stroke();
  return new CanvasTexture(c);
}

/** Two soft beats, then a rest: 0…1. */
export const heartbeat = (time: number, period = 1.9) => {
  const t = (time % period) / period;
  const bump = (at: number, w: number) => Math.exp(-(((t - at) / w) ** 2));
  return Math.min(1, bump(0.16, 0.06) + 0.6 * bump(0.36, 0.08));
};
