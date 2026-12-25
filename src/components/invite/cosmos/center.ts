import { AdditiveBlending, Color, DoubleSide, ExtrudeGeometry, Group, Matrix3, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Shape, ShapeGeometry, Sprite, SpriteMaterial, Vector2, Vector3 } from "three";
import { CARD, drawCardFace } from "./card-face";
import { clamp, damp, NOISE_GLSL, rng, smooth } from "./kit";
import { HEART_GLSL, HEART_MID, HEART_SPREAD, heartbeat, heartGlow, heartStar, lift, lightPoints } from "./morph";
import type { WorldFactory } from "./types";

// The heart of the universe: the wedding card floating at the origin, always turned towards the visitor, inside a
// beating heart of light, above the core of a spiral galaxy that spreads out in the plane where the photos and
// wishes orbit. When the card opens, part of the galaxy's stars swirl in and become the heart.

const TAU = Math.PI * 2;
/** Radius of the galaxy. */
const SPAN = 30;
/** How tightly its arms are wound; the stars and the soft light of the disc share it. */
const WIND = 2.5;
/** World units per heart unit, across and up: the outline just clears the card and fits a phone's width. */
const FIT = new Vector2(0.335, 0.4);
const HEART_Y = 0.35;

/** The disc sinks like a gravity well under the card, so its near side never covers the printed face. */
const WELL_GLSL = /* glsl */ `
uniform float uOpen;
float well(float r){ return -4.2 * exp(-r * r / 90.) * uOpen; }
`;

/** 0 for points between the visitor and the printed card, so nothing sparkles over the faces; 1 elsewhere. */
const CLEAR_GLSL = /* glsl */ `
float offCard(vec3 p){
  float card = -(modelViewMatrix * vec4(0., 0., 0., 1.)).z;
  vec3 seen = (modelViewMatrix * vec4(p, 1.)).xyz;
  vec2 off = smoothstep(vec2(${(CARD.w / 2 + 0.1).toFixed(2)}, ${(CARD.h / 2 + 0.1).toFixed(2)}), vec2(${(CARD.w / 2 + 0.7).toFixed(2)}, ${(CARD.h / 2 + 0.7).toFixed(2)}), abs(seen.xy / max(.1, -seen.z) * card));
  return max(max(off.x, off.y), step(card + 1.4, -seen.z));
}
`;

const STARS = /* glsl */ `
attribute vec4 aGal;
attribute vec4 aRnd;
uniform float uBeat, uSpin;
uniform vec2 uFit;
uniform mat3 uFace;
uniform vec3 uMid, uC1, uC2, uWhite, uGold;
${WELL_GLSL}
${CLEAR_GLSL}
void main(){
  float r = aGal.x;
  float hot = step(.5, aGal.w) * step(aGal.w, 1.5);
  float drawn = step(1.5, aGal.w);
  float halo = step(2.5, aGal.w);

  /* In the galaxy. */
  float a = aGal.y - uSpin;
  vec3 g = vec3(cos(a) * r, aGal.z, sin(a) * r) * ${SPAN.toFixed(1)};
  g.y += well(length(g.xz));
  vec3 gc = mix(uGold, uC2, smoothstep(.02, .22, r));
  gc = mix(gc, uC1, smoothstep(.2, .7, r + (aRnd.y - .5) * .35));
  gc = mix(gc, uWhite, step(.78, aRnd.z) * .75);

  /* In the heart: a breathing shell, or a few stars that keep circling it. */
  vec3 h = position * vec3(uFit, uFit.x);
  h += .06 * vec3(sin(uTime * .9 + aRnd.x * 40.), cos(uTime * .7 + aRnd.y * 40.), sin(uTime * .8 + aRnd.z * 40.));
  h *= 1. + uBeat * .035;
  h = uFace * h + uMid;
  float o = position.x + uTime * (.05 + .06 * aRnd.y);
  vec3 ring = vec3(cos(o) * position.y, position.z, sin(o) * position.y) * uFit.x;
  ring.yz = rot(-.34) * ring.yz;
  ring.xy = rot(-.3) * ring.xy;
  h = mix(h, ring + uMid, halo);

  /* The journey: each star leaves at its own time and spirals in. */
  float t = clamp((uOpen - .2 - aRnd.x * .3) / .5, 0., 1.) * drawn;
  float e = t * t * t * (t * (t * 6. - 15.) + 10.);
  float mid = e * (1. - e) * 4.;
  vec3 p = mix(g, h, e);
  p.xz = rot(mid * (1. + aRnd.y * 1.8)) * p.xz * (1. + mid * .5 * aRnd.z);
  p.y += mid * (aRnd.w - .4) * 7.;

  float tw = .62 + .38 * sin(uTime * (1. + aRnd.y * 2.6) + aRnd.w * 60.);
  float flash = pow(max(0., sin(uTime * (.5 + aRnd.z * .6) + aRnd.y * 90.)), 40.);
  vec3 hc = mix(uC1, uC2, clamp(aRnd.y * 1.1 + position.y * .012, 0., 1.));
  hc = mix(hc, uWhite, step(.72, aRnd.z) * .8);
  hc = mix(hc, mix(uC2, uGold, .5), halo * .8);

  float gs = mix(.1 + .2 * pow(aRnd.w, 6.), .7, hot * aRnd.y);
  float hs = .05 + .13 * pow(aRnd.w, 6.);
  float size = mix(gs, hs, e) * (1. + mid * .9 + flash * 1.4 * e);
  float ga = mix(.66, .2, hot) * (1. - .7 * smoothstep(.55, 1., r)) * mix(.3, 1., smoothstep(0., .18, r));
  ga *= mix(1., .85 * smoothstep(.1, .24, r), uOpen);
  float ha = mix(.62, .5, halo) * (.85 + .3 * uBeat);

  float clear = mix(1., offCard(p), .95 * smoothstep(.4, .8, uOpen));
  emit(p, size, mix(gc, hc, e) * (1. + flash * e), mix(ga, ha, e) * tw * (1. + mid * .8) * clear);
}
`;

const DISC_VERTEX = /* glsl */ `
${WELL_GLSL}
varying vec2 vP;
void main(){
  vP = position.xy;
  vec2 at = position.xy * ${SPAN.toFixed(1)};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at.x, well(length(at)), at.y, 1.);
}
`;
const DISC_FRAGMENT = /* glsl */ `
uniform float uSpin, uLift, uOpen, uSlant; uniform vec3 uC1, uC2, uGold;
varying vec2 vP;
${NOISE_GLSL}
void main(){
  float r = length(vP);
  if (r > 1.) discard;
  float c = cos(uSpin), s = sin(uSpin);
  vec2 q = vec2(vP.x * c - vP.y * s, vP.x * s + vP.y * c);
  float wind = atan(q.y, q.x) - ${WIND.toFixed(1)} * log(r + .05);
  float n = fbm(vec3(q * 5., 3.));
  float fine = noise3(vec3(q * 16. + n * 2., 9.)) * .6 + noise3(vec3(q * 37. + n * 3., 5.)) * .4;
  float arm = pow(.5 + .5 * cos(2. * wind + (n - .5) * 2.4), 1.7);
  float lane = smoothstep(.25, .8, .5 + .5 * cos(2. * wind + 1.3 + (n - .5) * 3.)) * fine;
  float fall = exp(-r * 3.) * smoothstep(1., .5, r);
  float disc = fall * (.12 + 1.15 * arm * (.35 + fine)) * (1. - .75 * lane * smoothstep(.05, .2, r));
  float core = exp(-r * r * 220.) * .5 + exp(-r * 15.) * .3;
  vec3 col = mix(uC2, uC1, smoothstep(.04, .42, r + (n - .5) * .25));
  float a = disc * .75 + core;
  col = mix(col, uGold, clamp(core / (a + .001) * 1.1, 0., 1.));
  /* Once the card floats there, the disc steps back. */
  a *= mix(1., .5 * smoothstep(.03, .26, r) + .07, uOpen) * uSlant;
  gl_FragColor = vec4(col, pow(clamp(a, 0., 1.), uLift));
  #include <colorspace_fragment>
}
`;

/* Comets: each is a string of points that share one path, every point a little later on it. */
const TRAILS = /* glsl */ `
attribute vec3 aRnd;
uniform vec2 uFit; uniform vec3 uMid, uC1, uC2, uWhite; uniform float uBeat; uniform mat3 uFace;
${HEART_GLSL}
${CLEAR_GLSL}
void main(){
  float id = position.x, lag = position.y;
  vec3 p;
  if (id < 1.5) {
    float dir = id < .5 ? 1. : -1.;
    vec2 h = heartAt(dir * (uTime * .5 - lag * 1.7) + id * 2.6);
    h.y -= ${HEART_MID.toFixed(1)};
    p = uFace * vec3(h * uFit * 1.035 * (1. + uBeat * .035), .8 * sin(uTime * .8 + id * 3. - lag * 3.));
  } else {
    float a = (uTime * (.36 + .06 * id) - lag * 1.6) * (id < 2.5 ? 1. : -1.) + id * 2.1;
    p = vec3(cos(a), 0., sin(a)) * (id < 2.5 ? 5.9 : 6.6);
    p.yz = rot(id < 2.5 ? -.5 : -.3) * p.yz;
    p.xy = rot(id < 2.5 ? .5 : -.62) * p.xy;
  }
  float w = 1. - lag;
  p += (aRnd - .5) * (.02 + .22 * lag * lag);
  float head = smoothstep(.02, 0., lag);
  vec3 col = mix(mix(uC1, uC2, w), uWhite, w * w * w);
  p += uMid;
  emit(p, .05 + .09 * w + .14 * head, col, (.5 * w * w + head * .5) * mix(.2, 1., offCard(p)));
}
`;

/* Every burst: sparks on straight rays, each followed by a short tail; the first few climb before it. */
const FIREWORKS = /* glsl */ `
attribute vec4 aRnd;
uniform vec3 uC1, uC2, uWhite, uGold;
float h(float n){ return fract(sin(n * 91.345) * 47453.5453); }
void main(){
  float id = position.x, lag = position.y;
  float at = uTime / (9. + id * 1.7) + id * .381, k = floor(at), ph = (at - k) * 1.8;
  float seed = k * 7.13 + id * 31.7;
  float turn = h(seed) * 6.2832;
  vec3 c = vec3(cos(turn), 0., sin(turn)) * mix(17., 25., h(seed + 1.)) + vec3(0., mix(4., 11., h(seed + 2.)), 0.);
  float rise = clamp(ph / .24, 0., 1.), blow = clamp((ph - .24 - lag * .045) / .6, 0., 1.);
  float up = 1. - pow(1. - clamp(rise - lag * .16, 0., 1.), 2.);
  vec3 climb = c - vec3(sin(up * 5. + id) * .15, (1. - up) * 11., 0.);
  float cosz = aRnd.x * 2. - 1., a = aRnd.y * 6.2832, sinz = sqrt(1. - cosz * cosz);
  vec3 dir = vec3(cos(a) * sinz, sin(a) * sinz, cosz) * (.82 + .18 * aRnd.z);
  vec3 burst = c + dir * mix(2., 3.8, h(seed + 3.)) * (1. - exp(-3.6 * blow)) - vec3(0., blow * blow * 1.8, 0.);
  float open = step(.24, ph);
  float first = step(position.z, .5);
  float fade = pow(1. - blow, 1.7) * smoothstep(0., .02, blow) * (.75 + .25 * sin(uTime * 9. + aRnd.w * 60.));
  float hue = h(seed + 4.);
  vec3 col = hue < .4 ? uC1 : hue < .75 ? uC2 : uGold;
  col = mix(col, uWhite, (1. - blow) * .45 * (1. - lag));
  float alpha = mix(first * (1. - lag) * (1. - lag) * .4 * smoothstep(1., .8, rise), fade * (1. - lag * .75) * .75, open);
  emit(mix(climb, burst, open), .13 * (1. - .4 * lag * open), col, alpha);
}
`;

const LANTERNS = /* glsl */ `
attribute vec4 aRnd;
uniform vec3 uC2, uGold;
void main(){
  float y = fract(position.y + uTime * (.01 + .008 * aRnd.x));
  float a = position.x + uTime * .012;
  vec3 p = vec3(cos(a) * position.z + sin(uTime * .3 + aRnd.y * 20.) * .4, mix(-13., 15., y), sin(a) * position.z);
  float flame = .88 + .12 * sin(uTime * (2.5 + aRnd.w * 2.) + aRnd.z * 30.);
  float near = smoothstep(7., 15., distance(cameraPosition, p));
  emit(p, 1.9 + aRnd.z, mix(uGold, uC2, aRnd.w * .45), near * flame * smoothstep(0., .2, y) * smoothstep(1., .7, y));
}
`;
const LANTERN_FRAGMENT = /* glsl */ `
uniform float uLift;
varying vec4 vC;
void main(){
  vec2 q = (gl_PointCoord - .5) * vec2(2., -2.);
  /* A paper lantern, wider at the top, lit from below, inside its own glow. */
  float w = .15 + .035 * smoothstep(-.22, .2, q.y);
  vec2 b = abs(q) - vec2(w - .05, .16);
  float d = length(max(b, 0.)) + min(max(b.x, b.y), 0.) - .05;
  float body = smoothstep(.025, -.02, d);
  float light = body * mix(.95, .4, smoothstep(-.2, .22, q.y)) * (1. - .35 * pow(abs(q.x) / .19, 2.));
  float glow = pow(max(0., 1. - length(q + vec2(0., .06))), 3.) * .3;
  float a = pow(clamp((light + glow) * vC.a * .8, 0., 1.), uLift);
  if (a < .004) discard;
  gl_FragColor = vec4(mix(vC.rgb, vec3(1., .95, .85), body * smoothstep(0., -.2, q.y) * .6), a);
  #include <colorspace_fragment>
}
`;

const FACE_VERTEX = /* glsl */ `
varying vec2 vUv; varying vec3 vEye;
void main(){
  vUv = uv;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz - position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}
`;
const FACE_FRAGMENT = /* glsl */ `
uniform sampler2D uMap, uFoil; uniform float uTime, uFlash, uHover; uniform vec3 uGold;
varying vec2 vUv; varying vec3 vEye;
void main(){
  vec3 col = texture2D(uMap, vUv).rgb;
  float foil = texture2D(uFoil, vUv).r;
  vec3 e = normalize(vEye);
  /* Gold print answers to the viewing angle; a slow band of light crosses the card now and then. */
  float slant = vUv.x * .8 + vUv.y * .5 + e.x * 1.4 - e.y * .8;
  float glint = pow(.5 + .5 * sin(slant * 9. + uTime * .35), 6.);
  float band = fract(uTime / 7.) * 3.4 - 1.;
  float sweep = exp(-pow((vUv.x + vUv.y * .55 - band) * 7., 2.));
  col += uGold * foil * (.55 * glint + .7 * sweep + .15 * uHover);
  col += mix(uGold, vec3(1.), .5) * sweep * .07;
  col = mix(col, vec3(1., .97, .92) * 1.3, uFlash);
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}
`;
const RIM_VERTEX = /* glsl */ `
varying vec3 vP, vN;
void main(){ vP = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`;
const RIM_FRAGMENT = /* glsl */ `
uniform float uTime, uHover; uniform vec3 uC2, uGold;
varying vec3 vP, vN;
void main(){
  /* A light runs around the edge, on top of a polished sheen. */
  float a = atan(vP.y / ${(CARD.h / 2).toFixed(2)}, vP.x / ${(CARD.w / 2).toFixed(2)});
  float run = pow(.5 + .5 * cos(a - uTime * .7), 12.) + pow(.5 + .5 * cos(a - uTime * .7 + 3.1416), 12.);
  float sheen = .5 + .5 * dot(normalize(vN), normalize(vec3(.3, .8, .5)));
  vec3 col = mix(uC2, uGold, .55) * (.32 + .5 * sheen + 1.1 * run + .7 * uHover);
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}
`;
/* Light spilling out from behind the card's edge. */
const AURA_FRAGMENT = /* glsl */ `
uniform float uAlpha, uHover, uTime, uLift; uniform vec3 uC1, uC2;
varying vec3 vP;
void main(){
  vec2 b = abs(vP.xy) - vec2(${(CARD.w / 2 - CARD.r).toFixed(2)}, ${(CARD.h / 2 - CARD.r).toFixed(2)});
  float d = max(0., length(max(b, 0.)) - ${CARD.r.toFixed(2)});
  float glow = exp(-d * 6.) * .5 + exp(-d * 1.9) * .4;
  glow *= smoothstep(2.3, .8, d) * (1. + .5 * uHover + .1 * sin(uTime * 1.2));
  gl_FragColor = vec4(mix(uC1, uC2, exp(-d * 3.5)), pow(clamp(glow * uAlpha, 0., 1.), uLift));
  #include <colorspace_fragment>
}
`;

const cardShape = () => {
  const { w, h, r } = CARD;
  const x = w / 2;
  const y = h / 2;
  const s = new Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
};

const create: WorldFactory = (kit) => {
  const high = kit.quality === "high";
  const rand = rng(77);
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
  const group = new Group();
  const c1 = new Color(kit.palette.c1);
  const c2 = new Color(kit.palette.c2);
  const colours = { uC1: { value: c1 }, uC2: { value: c2 }, uWhite: { value: new Color(kit.palette.white) }, uGold: { value: new Color(kit.palette.gold) } };
  const shared = {
    uOpen: { value: 0 },
    uSpin: { value: 0 },
    uBeat: { value: 0 },
    uFit: { value: FIT },
    uMid: { value: new Vector3(0, HEART_Y, 0) },
    uFace: { value: new Matrix3() },
  };

  // ── Galaxy and heart ──
  const count = high ? 22000 : 10000;
  const home = new Float32Array(count * 3);
  const gal = new Float32Array(count * 4);
  const rnd = new Float32Array(count * 4).map(() => rand());
  for (let i = 0; i < count; i++) {
    // A round core, then stars scattered around two strong and two faint arms.
    let r: number;
    let a = rand() * TAU;
    let y: number;
    let kind = 0;
    if (rand() < 0.14) {
      r = Math.abs(gauss()) * 0.16;
      y = gauss() * 0.06 * Math.exp(-r * 6);
    } else {
      r = 0.05 + 0.95 * Math.min(1, -Math.log(1 - rand() * 0.97) / 3.2);
      const arm = rand() < 0.76 ? (rand() < 0.5 ? 0 : Math.PI) : rand() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
      if (rand() < 0.8) {
        a = WIND * Math.log(r + 0.05) + arm + gauss() * (0.42 + 0.12 / (r + 0.2)) * (rand() < 0.5 ? 0.45 : 1);
        if (rand() < 0.035) kind = 1;
      }
      y = gauss() * 0.018;
    }
    if (rand() < 0.4) kind = rand() < 0.08 ? 3 : 2;
    // A halo star keeps circling the heart: angle, radius, height.
    if (kind === 3) home.set([rand() * TAU, 16.5 + Math.abs(gauss()) * 5, gauss() * 0.35], i * 3);
    else home.set(heartStar(rand), i * 3);
    gal.set([r, a, y, kind], i * 4);
  }
  const stars = lightPoints(kit, {
    attributes: { position: { data: home, size: 3 }, aGal: { data: gal, size: 4 }, aRnd: { data: rnd, size: 4 } },
    vertex: STARS,
    uniforms: { ...colours, ...shared },
    maxSize: 0.035,
  });

  const disc = new Mesh(
    new PlaneGeometry(2, 2, 40, 40),
    new ShaderMaterial({
      uniforms: { ...colours, uOpen: shared.uOpen, uSpin: shared.uSpin, uSlant: { value: 1 }, uLift: lift(kit) },
      vertexShader: DISC_VERTEX,
      fragmentShader: DISC_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    }),
  );
  disc.frustumCulled = false;
  disc.renderOrder = -1;

  const trailCount = 4;
  const perTrail = high ? 420 : 240;
  const path = new Float32Array(trailCount * perTrail * 3);
  for (let i = 0; i < trailCount * perTrail; i++) path.set([Math.floor(i / perTrail), (i % perTrail) / perTrail, 0], i * 3);
  const trails = lightPoints(kit, {
    attributes: { position: { data: path, size: 3 }, aRnd: { data: new Float32Array(path.length).map(() => rand()), size: 3 } },
    vertex: TRAILS,
    uniforms: { ...colours, uFit: shared.uFit, uMid: shared.uMid, uBeat: shared.uBeat, uFace: shared.uFace },
  });

  // ── Now and then: fireworks and sky lanterns far around ──
  const bursts = high ? 3 : 2;
  const rays = high ? 80 : 50;
  const tail = 6;
  const spark = new Float32Array(bursts * rays * tail * 3);
  const sparkRnd = new Float32Array(bursts * rays * tail * 4);
  for (let b = 0, i = 0; b < bursts; b++) {
    for (let r = 0; r < rays; r++) {
      const ray = [rand(), rand(), rand(), rand()];
      for (let t = 0; t < tail; t++, i++) {
        spark.set([b, r < 8 ? (r * tail + t) / (8 * tail) : t / tail, r < 8 ? 0 : 1], i * 3);
        sparkRnd.set(ray, i * 4);
      }
    }
  }
  const fireworks = lightPoints(kit, { attributes: { position: { data: spark, size: 3 }, aRnd: { data: sparkRnd, size: 4 } }, vertex: FIREWORKS, uniforms: { ...colours } });
  fireworks.points.visible = !kit.reduced;

  const lamps = high ? 16 : 10;
  const lamp = new Float32Array(lamps * 3);
  for (let i = 0; i < lamps; i++) lamp.set([((i + rand() * 0.7) / lamps) * TAU, rand(), 17 + rand() * 9], i * 3);
  const lanterns = lightPoints(kit, {
    attributes: { position: { data: lamp, size: 3 }, aRnd: { data: new Float32Array(lamps * 4).map(() => rand()), size: 4 } },
    vertex: LANTERNS,
    fragment: LANTERN_FRAGMENT,
    uniforms: { ...colours },
    maxSize: 0.14,
  });

  // ── The card and the flat lights behind it ──
  const card = new Group();
  const shape = cardShape();
  const rimUniforms = { ...colours, uTime: { value: 0 }, uHover: { value: 0 } };
  const thick = 0.07;
  const lip = 0.035;
  const body = new Mesh(
    new ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: lip, bevelSize: lip, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, -thick / 2),
    new ShaderMaterial({ uniforms: rimUniforms, vertexShader: RIM_VERTEX, fragmentShader: RIM_FRAGMENT }),
  );
  const sheet = new ShapeGeometry(shape, 14);
  const at = sheet.getAttribute("position");
  const uv = sheet.getAttribute("uv");
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / CARD.w + 0.5, at.getY(i) / CARD.h + 0.5);
  const faceUniforms = { ...rimUniforms, uMap: { value: kit.glow }, uFoil: { value: kit.glow }, uFlash: { value: 1 } };
  const print = new ShaderMaterial({ uniforms: faceUniforms, vertexShader: FACE_VERTEX, fragmentShader: FACE_FRAGMENT });
  // The same print on both sides, so no view shows a blank or mirrored back.
  for (const side of [1, -1]) {
    const face = new Mesh(sheet, print);
    face.position.z = side * (thick / 2 + lip + 0.004);
    if (side < 0) face.rotation.y = Math.PI;
    card.add(face);
  }
  const aura = new Mesh(
    new PlaneGeometry(CARD.w + 5, CARD.h + 5),
    new ShaderMaterial({ uniforms: { ...rimUniforms, uAlpha: { value: 0 }, uLift: lift(kit) }, vertexShader: RIM_VERTEX, fragmentShader: AURA_FRAGMENT, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }),
  );
  card.add(body, aura);

  const love = new Group();
  love.position.y = HEART_Y;
  const plane = new PlaneGeometry(2 * HEART_SPREAD, 2 * HEART_SPREAD);
  const light = (map: MeshBasicMaterial["map"], color: Color) => {
    const m = new Mesh(plane, new MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, opacity: 0 }));
    love.add(m);
    return m;
  };
  const haze = light(heartGlow(44, 14), c1);
  const line = light(heartGlow(14, 3), c2);
  const echo = light(heartGlow(6, 2), c2);
  const bloom = new Sprite(new SpriteMaterial({ map: kit.glow, color: c1, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0 }));
  bloom.scale.setScalar(19);
  group.add(disc, stars.points, trails.points, fireworks.points, lanterns.points, bloom, love, card);

  // ── The print: text needs the page's fonts, the photo may be slow or missing ──
  let gone = false;
  let ready = false;
  const show = (photo: Parameters<typeof drawCardFace>[1]) => {
    if (gone) return;
    const old = [faceUniforms.uMap.value, faceUniforms.uFoil.value];
    const face = drawCardFace(kit, photo);
    faceUniforms.uMap.value = face.map;
    faceUniforms.uFoil.value = face.foil;
    if (ready) old.forEach((t) => t.dispose());
    ready = true;
  };
  const { script, serif, sans } = kit.fonts;
  const text = `${kit.data.first}${kit.data.second} ${kit.data.date} THIỆP MỜI CƯỚI`;
  const fonts = kit.fontsReady.then(() => Promise.all([script, serif, sans].map((f) => document.fonts.load(`40px ${f}`, text).catch(() => null))));
  const cover = kit.data.cover ? kit.loadPhoto(kit.data.cover).catch(() => null) : Promise.resolve(null);
  const patience = new Promise<"late">((done) => setTimeout(() => done("late"), 3500));
  fonts.then(async () => {
    const first = await Promise.race([cover, patience]);
    show(first === "late" ? null : first);
    if (first !== "late") return;
    const photo = await cover;
    if (photo) show(photo);
  });

  const turn = new Matrix4();
  const period = 1.9;
  let yaw = 0;
  let shown = 0;
  let hover = 0;

  return {
    group,
    update(f) {
      const { open, camera, dt } = f;
      const move = kit.reduced ? 0 : 1;
      const now = f.time * move;
      const eye = camera.position;

      // The card follows the visitor around with a soft delay, using whichever side is nearer.
      const around = Math.atan2(eye.x, eye.z);
      const off = Math.atan2(Math.sin(around - yaw), Math.cos(around - yaw));
      const nearest = off > Math.PI / 2 ? off - Math.PI : off < -Math.PI / 2 ? off + Math.PI : off;
      const height = Math.asin(clamp(eye.y / eye.length(), -1, 1));
      yaw += nearest * (1 - Math.exp(-(kit.reduced ? 12 : 1.7 + 4 * Math.abs(height)) * dt));
      const facing = Math.cos(around - yaw);

      shown = ready ? damp(shown, smooth(open, 0.3, 0.72), 5, dt) : 0;
      hover = damp(hover, f.hover === "card" ? 1 : 0, 7, dt);
      card.visible = shown > 0.004;
      card.rotation.set(-height * 0.7 * facing, yaw + (Math.sin(now * 0.5) * 0.1 - (1 - shown) * 4.5) * move, Math.sin(now * 0.37) * 0.018, "YXZ");
      card.position.y = Math.sin(now * 0.7) * 0.11;
      card.scale.setScalar(Math.max(0.001, shown) * (1 + hover * 0.015));
      faceUniforms.uTime.value = now;
      faceUniforms.uHover.value = hover;
      faceUniforms.uFlash.value = 1 - smooth(shown, 0.55, 0.98);
      const back = facing < 0 ? 1 : -1;
      aura.position.z = back * 0.12;
      aura.material.uniforms.uAlpha.value = shown * 0.65;

      const beat = heartbeat(now, period) * smooth(open, 0.9, 1) * move;
      shared.uBeat.value = beat;
      shared.uOpen.value = open;
      // Seen from the side, the thin disc would show as a hard fold.
      disc.material.uniforms.uSlant.value = 0.06 + 0.94 * smooth(Math.abs(height), 0.03, 0.34);
      shared.uSpin.value = now * 0.03 + open * open * 1.6 * move;
      love.rotation.set(-height * 0.7 * facing, yaw + Math.sin(now * 0.31) * 0.12, 0, "YXZ");
      shared.uFace.value.setFromMatrix4(turn.makeRotationFromEuler(love.rotation));

      const formed = smooth(open, 0.75, 1);
      const flat = Math.abs(facing);
      // Up close the soft lights would tint the whole screen.
      const near = 0.25 + 0.75 * smooth(eye.length(), 9, 18);
      const wave = Math.max(0, ((now % period) / period - 0.16) / 0.84);
      const lights = [
        [haze, (0.3 + 0.18 * beat) * formed * near, 1 + beat * 0.03, 0.7],
        [line, (0.2 + 0.2 * beat) * formed, 1 + beat * 0.035, 0.3],
        // Every beat sends one faint outline of light outwards.
        [echo, 0.2 * (1 - wave) ** 2 * smooth(wave, 0, 0.12) * smooth(open, 0.97, 1) * move, 1 + wave * 0.32, 0.3],
      ] as const;
      for (const [m, opacity, k, z] of lights) {
        m.material.opacity = opacity * flat;
        m.position.z = back * z;
        m.scale.set(FIT.x * k, FIT.y * k, 1);
        m.visible = m.material.opacity > 0.002;
      }
      // Kept behind the card, seen from anywhere.
      bloom.position.copy(eye).normalize().multiplyScalar(-3);
      bloom.material.opacity = 0.2 * shown * near;

      stars.uniforms.uTime.value = trails.uniforms.uTime.value = fireworks.uniforms.uTime.value = lanterns.uniforms.uTime.value = now;
      trails.uniforms.uAlpha.value = formed;
      trails.points.visible = formed > 0;
      fireworks.uniforms.uAlpha.value = lanterns.uniforms.uAlpha.value = smooth(open, 0.6, 1);
    },
    pick(ray) {
      if (shown < 0.5) return null;
      const hit = ray.intersectObject(body, false)[0];
      return hit ? { id: "card", distance: hit.distance, act: kit.openCard } : null;
    },
    dispose() {
      gone = true;
    },
  };
};
export default create;
