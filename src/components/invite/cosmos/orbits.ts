import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Euler, Group, LineSegments, Matrix4, PlaneGeometry, Points, Quaternion, ShaderMaterial, Vector2, Vector3,
  type Intersection,
} from "three";
import type { PublicWish } from "@/lib/invites/types";
import { clamp, damp, lerp, rng, smooth } from "./kit";
import { makePhotoCard, PHOTO_MARGIN, type CardMesh } from "./photo-cards";
import { FOV, homeDistance, type Hit, type Photo, type WorldFactory } from "./types";
import { makeHeart, makeWishCard, WISH_MARGIN } from "./wish-cards";

// The couple's photos and the guests' wishes, circling the wedding card on tilted orbits. Orbits lie above and below
// the card rather than around its middle, so what passes in front seldom hides it; what still would, fades away.

type Vec2 = [wide: number, tall: number];
/** Radius, height above the card, tilt and speed; the first of each pair is for wide screens, the second for phones. */
const ORBITS: { r: Vec2; h: Vec2; tilt: Vec2; turn: number; speed: number }[] = [
  { r: [8.6, 7], h: [-3.2, -5.2], tilt: [0.13, 0.16], turn: 0.4, speed: 0.075 },
  { r: [10.6, 7.6], h: [4.3, 6.2], tilt: [0.16, 0.2], turn: 2.1, speed: -0.062 },
  { r: [13, 9.6], h: [-1.6, -8.4], tilt: [0.3, 0.24], turn: 3.7, speed: 0.05 },
  { r: [15.2, 10.4], h: [2.4, 9.8], tilt: [0.26, 0.26], turn: 5.2, speed: -0.044 },
  { r: [12, 9.6], h: [0.4, 0.6], tilt: [0.98, 1.05], turn: 1.2, speed: 0.052 },
  { r: [17, 12], h: [-0.6, 1.5], tilt: [0.55, 0.72], turn: 4.4, speed: -0.036 },
];
const K = ORBITS.length;
const MAX_WISHES = 18;

const RING_GLSL = /* glsl */ `
uniform mat4 uPlane[${K}]; uniform vec3 uRing[${K}]; // radius, how far it has turned, direction
vec3 onRing(int o, float a, float r){ return (uPlane[o] * vec4(cos(a)*r, 0., sin(a)*r, 1.)).xyz; }
// Two comets run along every orbit: 1 at the head, fading along the tail.
float comet(int o, float a){
  float behind = fract(((a - uRing[o].y*1.6)*-uRing[o].z + float(o)*2.4)/6.28318*2.)/2.;
  return exp(-behind*11.);
}
// 0 where a point would cross the face of the wedding card, seen from the camera.
float clearOfCard(vec4 mv){
  float home = length(cameraPosition);
  vec2 off = abs(mv.xy/mv.z)*home/vec2(2.3, 3.2);
  return mix(1., .12 + .88*smoothstep(.75, 1.15, max(off.x, off.y)), smoothstep(.5, 2.5, home + mv.z));
}`;

const LINE_VERT = /* glsl */ `
${RING_GLSL}
attribute vec2 aSeat; // angle, orbit
uniform float uOut;
varying float vA;
void main(){
  int o = int(aSeat.y);
  vec4 mv = modelViewMatrix * vec4(onRing(o, aSeat.x, uRing[o].x*uOut), 1.);
  gl_Position = projectionMatrix * mv;
  vA = (.16 + .84*comet(o, aSeat.x)) * smoothstep(2., 8., -mv.z) * mix(1., .4, smoothstep(24., 48., -mv.z)) * clearOfCard(mv);
}`;
const LINE_FRAG = /* glsl */ `
uniform vec3 uA, uB; uniform float uAlpha; varying float vA;
void main(){ gl_FragColor = vec4(mix(uA, uB, vA), vA*uAlpha);
  #include <colorspace_fragment>
}`;

const DUST_VERT = /* glsl */ `
${RING_GLSL}
attribute vec4 aSeed; // angle, orbit, scatter across the orbit
attribute vec2 aLook; // size, colour
uniform float uOut, uTime, uPixel;
varying float vA; varying float vC;
void main(){
  int o = int(aSeed.y);
  float a = aSeed.x + uRing[o].y*(.7 + aLook.y*.5);
  float c = comet(o, a);
  vec3 p = onRing(o, a, uRing[o].x*uOut + aSeed.z*(1.4 - c)) + vec3(0., aSeed.w*(1.2 - c), 0.);
  p += .12*sin(uTime*.5 + aSeed.wxz*7.);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  float px = aLook.x*(1. + c) * uPixel / max(-mv.z, 1.);
  gl_PointSize = clamp(px, 1.5, uPixel*.02);
  vA = min(1., px/1.5) * (.3 + .7*c) * smoothstep(2., 8., -mv.z) * clearOfCard(mv) * (.65 + .35*sin(uTime*(1. + aLook.y*2.) + aSeed.x*40.));
  vC = aLook.y;
}`;

const POINT_FRAG = /* glsl */ `
uniform vec3 uA, uB, uC; uniform float uAlpha;
varying float vA; varying float vC;
void main(){
  float d = length(gl_PointCoord - .5)*2.;
  vec3 c = vC < .5 ? mix(uA, uB, vC*2.) : mix(uB, uC, vC*2. - 1.);
  gl_FragColor = vec4(c, exp(-d*d*5.)*(1. - smoothstep(.8, 1., d))*vA*uAlpha);
  #include <colorspace_fragment>
}`;

// A new wish arrives as a shooting star: its trail, then a burst of sparks where it lands.
const METEOR_VERT = /* glsl */ `
attribute vec4 aSeed; // place in the trail (negative for sparks), direction
uniform vec3 uFrom, uTo; uniform float uT, uPixel;
varying float vA; varying float vC;
void main(){
  vec3 p; float size, a;
  if (aSeed.x >= 0.) {
    float t = uT - aSeed.x*.36*min(1., uT*3.);
    p = mix(uFrom, uTo, clamp(t, 0., 1.)) + aSeed.yzw*aSeed.x*.7;
    a = step(0., t)*pow(1. - aSeed.x, 1.5)*(1. - smoothstep(1.02, 1.32, uT));
    size = mix(.55, .07, sqrt(aSeed.x)); a *= .1 + .5*min(1., aSeed.x*9.);
  } else {
    float t = max(uT - 1., 0.);
    p = uTo + aSeed.yzw*(1. - exp(-t*3.))*6. - vec3(0., t*t*.8, 0.);
    a = step(1., uT)*exp(-t*2.2);
    size = .16 - aSeed.x*.2;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size*uPixel/max(-mv.z, 1.), 1.5, uPixel*.1);
  vA = a; vC = 1. - abs(aSeed.x)*.7;
}`;

type Item = {
  kind: "photo" | "wish" | "heart";
  id: string;
  /** Index in data.photos. */
  photo: number;
  wish: PublicWish | null;
  mesh: CardMesh | null;
  w: number;
  h: number;
  /** World height of the card, before perspective limits. */
  size: number;
  orbit: number;
  /** Angle on the orbit, and the one it is heading for when neighbours come or go. */
  seat: number;
  goal: number;
  /** Small offsets from the orbit, so nothing looks strung on a wire. */
  dr: number;
  dy: number;
  seed: number;
  /** Order in which items leave the centre, 0…1. */
  turn: number;
  fade: number;
  glow: number;
  /** Seconds since a new wish set out; below 0 for the rest. */
  arriving: number;
  /** Where it would be on the screen (centre, half size, distance), how far it is moved aside, and where that puts it. */
  sx: number;
  sy: number;
  hw: number;
  hh: number;
  depth: number;
  dodge: Vector2;
  px: number;
  py: number;
  spin: Quaternion;
};

const TAU = Math.PI * 2;
/** A new wish, in seconds: when its star lands, the letter is open, it leaves for its orbit, and has joined it. */
const FLIGHT = 1.9;
const LANDED = 3;
const LEAVE = 7;
const JOINED = 10;

const create: WorldFactory = (kit) => {
  const { data, palette, quality, reduced } = kit;
  const high = quality === "high";
  const random = rng(4242);
  const group = new Group();
  const c1 = new Color(palette.c1);
  const c2 = new Color(palette.c2);
  const tint = c1.clone().lerp(c2, 0.35);
  const light = new Color(palette.white);
  const deep = new Color(palette.deep);
  const time = { value: 0 };
  const pixel = { value: 800 };
  const buffer = new Vector2();
  const plane = new PlaneGeometry(1, 1, 10, 4);
  const look = (seed: number) => ({ tint, light, deep, time, seed });

  // What flies: every photo at least once, wishes, and hearts where wishes are few.
  const phone = window.innerWidth < window.innerHeight;
  const items: Item[] = [];
  const blank = (kind: Item["kind"], id: string): Item => ({
    kind, id, photo: -1, wish: null, mesh: null, w: 1, h: 1, size: 1, orbit: 0, seat: 0, goal: 0, dr: (random() - 0.5) * 1.3, dy: (random() - 0.5) * 1.5,
    seed: random() * 20, turn: 0, fade: 0, glow: 0, arriving: -1, sx: 9, sy: 9, hw: 0, hh: 0, depth: 0, dodge: new Vector2(), px: 9, py: 9, spin: new Quaternion(),
  });
  const maxWishes = high ? (phone ? 16 : MAX_WISHES) : 12;
  const total = data.photos.length;
  const want = (phone ? 12 : 20) - (high ? 0 : 3);
  const photoCount = !total ? 0 : Math.min(28, Math.max(total, Math.min(want, 6 + total * 2)));
  const photoItems = Array.from({ length: photoCount }, (_, i) => ({ ...blank("photo", `photo-${i}`), photo: i % total, size: lerp(2.6, 3.4, random()) }));
  const wishItems = data.wishes.slice(0, maxWishes).map((wish, i) => ({ ...blank("wish", `wish-${i}`), wish }));
  const hearts = Math.max(0, (total ? 9 : 16) - wishItems.length);
  const heartItems = Array.from({ length: hearts }, (_, i) => ({ ...blank("heart", `heart-${i}`), size: lerp(0.5, 0.95, random()) }));
  const others = [...wishItems, ...heartItems].map((x) => ({ x, k: random() })).sort((a, b) => a.k - b.k).map(({ x }) => x);

  // Deal them out: photos and the rest mixed evenly, more on the larger orbits, then spaced evenly on each.
  const all = photoItems.length + others.length;
  const mixed: Item[] = [];
  for (let i = 0, p = 0, o = 0; i < all; i++) mixed.push(p * others.length <= o * photoItems.length && p < photoItems.length ? photoItems[p++] : (others[o++] ?? photoItems[p++]));
  const side = phone ? 1 : 0;
  const girth = ORBITS.reduce((a, o) => a + o.r[side], 0);
  let from = 0;
  let sum = 0;
  const rings = ORBITS.map((o, k) => {
    sum += o.r[side];
    const to = Math.round((all * sum) / girth);
    const members = mixed.slice(from, to);
    from = to;
    members.forEach((it, i) => {
      it.orbit = k;
      it.seat = it.goal = o.turn * 1.7 + (i / members.length) * TAU;
    });
    return { members, angle: 0, pace: 1, matrix: new Matrix4(), /** Seconds to hold still for a wish that just arrived. */ hold: 0 };
  });
  mixed.map((it) => ({ it, k: random() })).sort((a, b) => a.k - b.k).forEach(({ it }, i) => (it.turn = i / Math.max(1, all - 1)));
  items.push(...mixed);

  /** Spreads an orbit's items evenly again, leaving `fixed` where it is. */
  const respace = (k: number, fixed?: Item) => {
    const { members } = rings[k];
    if (!members.length) return;
    const start = Math.max(0, fixed ? members.indexOf(fixed) : 0);
    const base = members[start].goal;
    members.forEach((_, i) => {
      const it = members[(start + i) % members.length];
      const a = base + (i / members.length) * TAU;
      it.goal = a + Math.round((it.seat - a) / TAU) * TAU;
    });
  };
  const free = (it: Item) => {
    if (!it.mesh) return;
    group.remove(it.mesh);
    // Photo textures are shared; the engine frees them.
    if (it.kind === "wish") it.mesh.material.uniforms.uMap.value.dispose();
    it.mesh.material.dispose();
    it.mesh = null;
  };
  const drop = (it: Item) => {
    free(it);
    items.splice(items.indexOf(it), 1);
    const { members } = rings[it.orbit];
    members.splice(members.indexOf(it), 1);
    respace(it.orbit);
  };
  const place = (it: Item, mesh: CardMesh, w: number, h: number) => {
    it.mesh = mesh;
    it.w = w;
    it.h = h;
    mesh.visible = false;
    // After the glow of the centre, which would wash out the photos behind it; the wedding card still hides them.
    mesh.renderOrder = 1;
    group.add(mesh);
  };

  const dress = (it: Item, { texture, aspect }: Photo) => {
    if (!it.mesh) return;
    // Landscape photos get about the same area as portraits.
    it.h = aspect > 0.8 ? it.size * Math.sqrt(0.72 / aspect) : it.size;
    it.w = it.h * aspect;
    it.mesh.material.uniforms.uMap.value = texture;
    it.mesh.material.uniforms.uSize.value.set(it.w, it.h);
  };

  // Photos load a few at a time, and at most one new texture reaches the graphics card per frame.
  let dead = false;
  const album: (Photo | undefined)[] = [];
  const loaded: { photo: number; data: Photo }[] = [];
  let next = 0;
  const load = () => {
    if (dead || next >= Math.min(total, photoCount)) return;
    const photo = next++;
    kit.loadPhoto(data.photos[photo]).then(
      (p) => loaded.push({ photo, data: p }),
      () => !dead && items.filter((it) => it.photo === photo).forEach(drop),
    ).then(load);
  };
  for (let i = 0; i < 4; i++) load();
  let ready = false;
  kit.fontsReady.then(() => (ready = true));
  for (const it of heartItems) place(it, makeHeart(plane, look(it.seed), it.size), it.size, it.size);

  // Orbit lines and the dust along them, each in one draw.
  const matrices = rings.map((r) => r.matrix);
  const ringInfo = ORBITS.map((o) => new Vector3(1, 0, Math.sign(o.speed)));
  const out = { value: 0 };
  const shared = { uPlane: { value: matrices }, uRing: { value: ringInfo }, uOut: out, uTime: time, uPixel: pixel, uAlpha: { value: 1 } };
  const glowing = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;
  const STEPS = 200;
  const lineShape = new BufferGeometry();
  const seats = new Float32Array(K * STEPS * 4);
  for (let i = 0; i < K * STEPS * 2; i++) {
    const k = Math.floor(i / (STEPS * 2));
    seats[i * 2] = (Math.floor(((i % (STEPS * 2)) + 1) / 2) / STEPS) * TAU;
    seats[i * 2 + 1] = k;
  }
  lineShape.setAttribute("position", new BufferAttribute(new Float32Array(K * STEPS * 6), 3));
  lineShape.setAttribute("aSeat", new BufferAttribute(seats, 2));
  const lines = new LineSegments(lineShape, new ShaderMaterial({ vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, uniforms: { ...shared, uA: { value: tint }, uB: { value: light }, uAlpha: { value: 0.6 } }, ...glowing }));

  const grains = high ? 11000 : 4500;
  const dustShape = new BufferGeometry();
  const dustSeeds: number[] = [];
  const dustLooks: number[] = [];
  const gauss = () => random() + random() + random() - 1.5;
  for (let i = 0; i < grains; i++) {
    dustSeeds.push(random() * TAU, i % K, gauss() * 0.7, gauss() * 0.5);
    dustLooks.push(0.03 + 0.04 * random() + 0.12 * random() ** 14, random());
  }
  dustShape.setAttribute("position", new BufferAttribute(new Float32Array(grains * 3), 3));
  dustShape.setAttribute("aSeed", new BufferAttribute(new Float32Array(dustSeeds), 4));
  dustShape.setAttribute("aLook", new BufferAttribute(new Float32Array(dustLooks), 2));
  const colours = { uA: { value: c1 }, uB: { value: c2 }, uC: { value: light } };
  const dust = new Points(dustShape, new ShaderMaterial({ vertexShader: DUST_VERT, fragmentShader: POINT_FRAG, uniforms: { ...shared, ...colours, uAlpha: { value: 0.9 } }, ...glowing }));
  // Points are sized in world units, whatever the resolution the engine renders at.
  dust.onBeforeRender = (renderer, _scene, camera) => {
    pixel.value = renderer.getDrawingBufferSize(buffer).y * 0.5 * camera.projectionMatrix.elements[5];
  };

  const meteorShape = new BufferGeometry();
  const meteorSeeds: number[] = [];
  for (let i = 0; i < 240; i++) meteorSeeds.push(i < 150 ? (i / 150) ** 1.4 : -random(), random() - 0.5, random() - 0.5, random() - 0.5);
  meteorShape.setAttribute("position", new BufferAttribute(new Float32Array(240 * 3), 3));
  meteorShape.setAttribute("aSeed", new BufferAttribute(new Float32Array(meteorSeeds), 4));
  const start = new Vector3();
  const land = new Vector3();
  const flight = { value: 0 };
  const meteor = new Points(meteorShape, new ShaderMaterial({
    vertexShader: METEOR_VERT, fragmentShader: POINT_FRAG, uniforms: { ...colours, uA: { value: c2 }, uFrom: { value: start }, uTo: { value: land }, uT: flight, uPixel: pixel, uAlpha: { value: 1 } }, ...glowing,
  }));
  meteor.visible = false;
  lines.renderOrder = -6;
  dust.renderOrder = -5;
  meteor.renderOrder = 50;
  for (const o of [lines, dust, meteor]) {
    o.frustumCulled = false;
    group.add(o);
  }

  // Scratch objects: nothing is allocated per frame.
  const pos = new Vector3();
  const eye = new Vector3();
  const facing = new Quaternion();
  const lean = new Quaternion();
  const euler = new Euler();
  const push = new Vector2();
  const hits: Intersection[] = [];
  let tall = phone ? 1 : 0;
  let launched = 0;
  const waiting: PublicWish[] = [];
  let sent = 0;
  // More wishes than letters: now and then one that is out of sight takes the next wish.
  let queued = wishItems.length;
  let sinceSwap = 0;
  let sinceMix = 0;

  /** Where an item belongs now, in world space. */
  const locate = (k: number, angle: number, dr: number, dy: number, reach: number) => {
    const r = (lerp(ORBITS[k].r[0], ORBITS[k].r[1], tall) + dr) * reach;
    return pos.set(Math.cos(angle) * r, dy * reach, Math.sin(angle) * r).applyMatrix4(rings[k].matrix);
  };

  /** Lets a new wish in: into the gap between two neighbours that is best in view, near the front. */
  const admit = (wish: PublicWish, view: Matrix4, aspect: number) => {
    const reachY = Math.tan((FOV * Math.PI) / 360);
    let best = { score: -Infinity, k: 0, at: 0, angle: 0 };
    rings.forEach((ring, k) => {
      const n = Math.max(1, ring.members.length);
      for (let i = 0; i < n; i++) {
        const a = ring.members[i]?.goal ?? 0;
        const b = ring.members.length > 1 ? (i + 1 < n ? ring.members[i + 1].goal : ring.members[0].goal + TAU) : a + TAU;
        const angle = a + ((((b - a) % TAU) + TAU) % TAU || TAU) / 2;
        locate(k, angle + ring.angle, 0, 0, 1);
        eye.copy(pos).applyMatrix4(view);
        const depth = -eye.z;
        const x = Math.abs(eye.x / (depth * reachY * aspect));
        const y = Math.abs(eye.y / (depth * reachY));
        const score = -Math.max(0, x - 0.45) * 6 - Math.max(0, y - 0.6) * 6 - Math.max(0, 0.42 - Math.max(y, x * aspect * 1.4)) * 5 - Math.abs(depth - homeDistance(aspect) * 0.62) * 0.08;
        if (depth > 6 && score > best.score) best = { score, k, at: i + 1, angle };
      }
    });
    const it: Item = { ...blank("wish", `wish-new-${sent++}`), wish, orbit: best.k, seat: best.angle, goal: best.angle, dr: 0, dy: 0, arriving: 0, fade: 1 };
    const ring = rings[best.k];
    ring.members.splice(best.at, 0, it);
    ring.hold = JOINED + 4;
    items.push(it);
    respace(best.k, it);
    // Room for it: a heart leaves, or the oldest wish.
    const spare = items.find((x) => x.kind === "heart") ?? (items.filter((x) => x.kind === "wish").length > maxWishes ? [...items].filter((x) => x.kind === "wish" && x.arriving < 0).pop() : undefined);
    if (spare) drop(spare);
  };

  /** How far to move an item across the screen so that it peeps out from behind the nearer ones. */
  const clearOf = (it: Item, home: number, halfW: number, halfH: number) => {
    push.set(0, 0);
    // In front of the wedding card, it slides off towards the nearest edge.
    const inX = it.hw + halfW - Math.abs(it.sx);
    const inY = it.hh + halfH - Math.abs(it.sy);
    if (inX > 0 && inY > 0 && it.depth < home - 2) {
      if (inY < inX) push.y += (it.sy < 0 ? -1 : 1) * inY;
      else push.x += (it.sx < 0 ? -1 : 1) * inX;
    }
    for (const x of items) {
      if (x === it || x.depth >= it.depth || x.hw === 0) continue;
      const dx = it.sx - x.px;
      const dy = it.sy - x.py;
      const overX = it.hw + x.hw - Math.abs(dx);
      const overY = it.hh + x.hh - Math.abs(dy);
      if (overX <= 0 || overY <= 0) continue;
      // Ease in along the other axis, so nothing jumps as two items start to cross.
      if (overY < overX) push.y += (dy < 0 ? -1 : 1) * overY * smooth(overX, 0, it.hw);
      else push.x += (dx < 0 ? -1 : 1) * overX * smooth(overY, 0, it.hh);
    }
    return push.multiplyScalar(it.depth).clampLength(0, 4.5);
  };

  const outOfSight = (it: Item, wideView: number) => !it.mesh?.visible || Math.abs(it.px) - it.hw > wideView * 1.08 || Math.abs(it.py) - it.hh > 0.52;

  /** Repeated photos: one that is out of sight and also in view elsewhere becomes a photo that is not in view. */
  const mixPhotos = (wideView: number) => {
    const uses = album.map(() => 0);
    const seen = album.map(() => 0);
    for (const it of items) {
      if (it.photo < 0 || !it.mesh) continue;
      uses[it.photo]++;
      if (!outOfSight(it, wideView)) seen[it.photo]++;
    }
    const it = items.find((x) => x.photo >= 0 && x.mesh && uses[x.photo] > 1 && seen[x.photo] > 0 && outOfSight(x, wideView));
    if (!it?.mesh) return;
    let other = -1;
    album.forEach((p, i) => {
      if (p && uses[i] && !seen[i] && (other < 0 || uses[i] < uses[other])) other = i;
    });
    const fresh = album[other];
    if (!fresh) return;
    it.photo = other;
    dress(it, fresh);
  };

  return {
    group,
    update(f) {
      const { camera, dt } = f;
      const slow = reduced ? 0.12 : 1;
      time.value += dt * slow;
      const t = time.value;
      tall = 1 - smooth(f.aspect, 0.75, 1.25);

      // They leave the centre one after another once the card is opened.
      launched = f.open < 0.12 ? 0 : reduced ? 1 : Math.min(1, launched + dt / 5);
      out.value = lerp(0.25, 1, smooth(launched, 0, 0.7));
      lines.material.uniforms.uAlpha.value = 0.6 * smooth(launched, 0.1, 0.8);
      dust.material.uniforms.uAlpha.value = 0.9 * smooth(launched, 0, 0.5);

      rings.forEach((ring, k) => {
        const o = ORBITS[k];
        const held = f.hover !== null && ring.members.some((it) => it.id === f.hover);
        ring.hold = Math.max(0, ring.hold - dt);
        ring.pace = damp(ring.pace, held ? 0 : ring.hold > 0 ? 0.12 : 1, held ? 6 : 1.5, dt);
        ring.angle += o.speed * dt * slow * ring.pace;
        // The plane itself sways a little, so the picture never repeats.
        euler.set(lerp(o.tilt[0], o.tilt[1], tall) + Math.sin(t * 0.05 + k * 2) * 0.03, o.turn, 0, "YXZ");
        ring.matrix.makeRotationFromEuler(euler).setPosition(0, lerp(o.h[0], o.h[1], tall), 0);
        ringInfo[k].x = lerp(o.r[0], o.r[1], tall);
        ringInfo[k].y = ring.angle;
      });
      if (waiting.length && ready && launched > 0.8) admit(waiting.shift()!, camera.matrixWorldInverse, f.aspect);

      const wideView = Math.tan((FOV * Math.PI) / 360) * f.aspect;

      sinceMix += dt;
      if (sinceMix > 0.25) {
        sinceMix = 0;
        if (photoCount > total) mixPhotos(wideView);
      }

      // New textures: one photo, or one letter, per frame.
      const fresh = loaded.shift();
      if (fresh) {
        const { texture } = fresh.data;
        album[fresh.photo] = fresh.data;
        for (const it of items) {
          if (it.photo !== fresh.photo) continue;
          place(it, makePhotoCard(plane, look(it.seed), texture, 1, 1), 1, 1);
          dress(it, fresh.data);
        }
      } else if (ready) {
        sinceSwap += dt;
        if (sinceSwap > 2.5 && data.wishes.length > wishItems.length) {
          const idle = items.find((x) => x.wish && x.mesh && x.arriving < 0 && x.id !== f.hover && !x.id.startsWith("wish-new") && outOfSight(x, wideView) && x.wish !== data.wishes[queued]);
          if (idle) {
            sinceSwap = 0;
            free(idle);
            idle.wish = data.wishes[queued];
            idle.fade = 0;
            queued = (queued + 1) % data.wishes.length;
          }
        }
        const it = items.find((x) => x.wish && !x.mesh);
        if (it?.wish) {
          const made = makeWishCard(kit, plane, look(it.seed), it.wish);
          place(it, made.mesh, made.w, made.h);
        }
      }

      const home = camera.position.length();
      // The wedding card on the screen, with some air around it.
      const halfH = 3.7 / home;
      const halfW = 2.7 / home;
      meteor.visible = false;

      for (const it of items) {
        const { mesh } = it;
        if (!mesh) continue;
        const ring = rings[it.orbit];
        const u = mesh.material.uniforms;
        it.fade = Math.min(1, it.fade + dt / 0.9);
        it.seat = damp(it.seat, it.goal, 1.6, dt);

        const born = smooth(clamp((launched - it.turn * 0.55) / 0.45));
        const reach = 1 - (1 - born) ** 2;
        const swirl = (1 - born) * 2.8 * Math.sign(ORBITS[it.orbit].speed);
        locate(it.orbit, it.seat + ring.angle - swirl, it.dr, it.dy + Math.sin(t * 0.55 + it.seed) * 0.22, reach);
        let grown = born * smooth(it.fade);
        if (it.arriving >= 0) {
          if (!it.arriving) start.set(9, 9, -70).applyMatrix4(camera.matrixWorld);
          it.arriving += dt;
          // It opens close to the visitor, below the wedding card, and from there glides to its orbit.
          eye.set(0, -0.27, -1).multiplyScalar(camera.position.length() * 0.55).applyMatrix4(camera.matrixWorld);
          pos.lerp(eye, 1 - smooth(it.arriving, LEAVE, JOINED));
          land.copy(pos);
          flight.value = it.arriving < FLIGHT ? (it.arriving / FLIGHT) ** 1.5 : 1 + (it.arriving - FLIGHT) / 1.6;
          meteor.visible = it.arriving < FLIGHT + 3;
          grown = smooth(it.arriving, FLIGHT * 0.96, LANDED);
          if (it.arriving > JOINED) it.arriving = -1;
        }

        // How it looks from the camera: distance, and whether it stands in front of the wedding card.
        eye.copy(pos).applyMatrix4(camera.matrixWorldInverse);
        const depth = Math.max(0.5, -eye.z);
        const hover = f.hover === it.id;
        it.glow = damp(it.glow, hover || (it.arriving > FLIGHT && it.arriving < LEAVE) ? 1 : 0, hover ? 9 : 3, dt);
        // Close to the camera it grows only up to about a third of the screen.
        const limit = Math.min(1, (0.27 * depth) / it.h, (Math.min(lerp(0.26, 0.32, tall), wideView * 1.35) * depth) / it.w);
        const far = smooth(depth, home - 1, home + 14);
        const scale = limit * lerp(1, 0.76, far * (1 - it.glow)) * (1 + it.glow * 0.12) * lerp(0.3, 1, grown);
        const gapX = (Math.abs((eye.x + it.dodge.x) / depth) - (it.w * scale * 0.5) / depth) / halfW;
        const gapY = (Math.abs((eye.y + it.dodge.y) / depth) - (it.h * scale * 0.5) / depth) / halfH;
        const front = smooth(home - depth, 1.5, 4);
        const clear = lerp(1, smooth(Math.max(gapX, gapY), 0.45, 0.88), front);
        const near = smooth(depth, 2.5, 5.5);
        const alpha = grown * clear * near;
        mesh.visible = alpha > 0.01;
        it.sx = eye.x / depth;
        it.sy = eye.y / depth;
        it.depth = depth;
        it.hw = alpha > 0.3 ? (it.w * scale * 0.5 + 0.22) / depth : 0;
        it.hh = (it.h * scale * 0.5 + 0.22) / depth;
        if (!mesh.visible) continue;
        clearOf(it, home, halfW, halfH);
        it.dodge.x = damp(it.dodge.x, push.x, 2.2, dt);
        it.dodge.y = damp(it.dodge.y, push.y, 2.2, dt);
        it.px = it.sx + it.dodge.x / depth;
        it.py = it.sy + it.dodge.y / depth;
        mesh.position.set(it.dodge.x, it.dodge.y, 0).applyQuaternion(camera.quaternion).add(pos);

        const m = it.kind === "photo" ? PHOTO_MARGIN : WISH_MARGIN;
        const s = scale * lerp(0.72, 1, clear);
        mesh.scale.set((it.w + m * 2) * s, (it.h + m * 2) * s, s);
        u.uAlpha.value = alpha;
        u.uGlow.value = it.glow;
        u.uDim.value = lerp(lerp(1, 0.24, far), 1, it.glow);
        u.uSweep.value = reduced ? -2 : ((t * 0.11 + it.seed) % 1) * 3.6 - 1.8;

        // Facing the visitor, turned a little towards the centre, and following with a slight delay.
        euler.set(clamp(eye.y / depth, -0.6, 0.6) * 0.3 + Math.sin(t * 0.5 + it.seed) * 0.05, -clamp(eye.x / depth, -0.7, 0.7) * 0.55 + Math.sin(t * 0.4 + it.seed * 2) * 0.12, Math.sin(t * 0.33 + it.seed) * 0.035, "XYZ");
        if (it.glow > 0.01) euler.set(euler.x * (1 - it.glow), euler.y * (1 - it.glow), euler.z * (1 - it.glow));
        facing.copy(camera.quaternion).multiply(lean.setFromEuler(euler));
        const off = it.spin.angleTo(facing);
        if (off > 0.55) it.spin.rotateTowards(facing, off - 0.55);
        it.spin.slerp(facing, reduced ? 1 : 1 - Math.exp(-5 * dt));
        mesh.quaternion.copy(it.spin);
      }
    },
    pick(ray): Hit | null {
      let best: Item | null = null;
      let distance = Infinity;
      for (const it of items) {
        const { mesh } = it;
        if (!mesh?.visible || it.kind === "heart" || mesh.material.uniforms.uAlpha.value < 0.35) continue;
        hits.length = 0;
        ray.intersectObject(mesh, false, hits);
        const uv = hits[0]?.uv;
        if (!uv || hits[0].distance >= distance) continue;
        // Only the card itself counts, not the halo around it.
        const m = it.kind === "photo" ? PHOTO_MARGIN : WISH_MARGIN;
        if (Math.abs(uv.x - 0.5) * (it.w + m * 2) > it.w / 2 + 0.1 || Math.abs(uv.y - 0.5) * (it.h + m * 2) > it.h / 2 + 0.1) continue;
        best = it;
        distance = hits[0].distance;
      }
      if (!best) return null;
      const { id, wish, photo } = best;
      return { id, distance, act: () => (wish ? kit.openWish(wish) : kit.openPhoto(photo)) };
    },
    addWish(wish) {
      waiting.push(wish);
    },
    dispose() {
      dead = true;
    },
  };
};
export default create;
