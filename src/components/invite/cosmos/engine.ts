import { Color, HalfFloatType, Material, Object3D, PerspectiveCamera, Raycaster, Scene, SRGBColorSpace, Texture, Vector2, WebGLRenderer, WebGLRenderTarget } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { PublicWish } from "@/lib/invites/types";
import createBackdrop from "./backdrop";
import createCenter from "./center";
import { clamp, damp, lerp, makeGlow, makePalette, photoLoader, smooth } from "./kit";
import createOrbits from "./orbits";
import { FOV, homeDistance, ZOOM, type CosmosData, type Hit, type Kit, type Quality, type World } from "./types";

// The renderer of the universe view: one canvas, a camera that circles the origin, and the scenes. Drag (or one
// finger) turns it, the wheel or two fingers zoom, moving the mouse leans it, and left alone it turns slowly.
// Loaded on demand by CosmosCanvas, so ordinary cards do not download three.js.

export type CosmosOptions = {
  /** Element with the page's font variables. */
  root: HTMLElement;
  data: CosmosData;
  c1: string;
  c2: string;
  opened: boolean;
  /** Part of a scrolling page (editor preview): leave the wheel and vertical swipes to the page. */
  embedded?: boolean;
  /** Default: chosen for the device. */
  quality?: Quality;
  onPhoto(index: number): void;
  onWish(w: PublicWish): void;
  onCard(): void;
  /** The visitor turned or zoomed for the first time. */
  onExplore?(): void;
  /** The graphics context was lost: show the plain background instead. */
  onFail(): void;
};
export type CosmosHandle = { setOpened(v: boolean): void; addWish(w: PublicWish): void; dispose(): void };

const PITCH = { home: 0.24, min: -1.15, max: 1.2 };
const DRAG_SLOP = 7;

const pickQuality = (): Quality => {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const weak = (nav.deviceMemory ?? 8) <= 3 || (nav.hardwareConcurrency ?? 8) < 4 || nav.connection?.saveData;
  return weak ? "low" : "high";
};

function disposeTree(root: Object3D) {
  root.traverse((o) => {
    const mesh = o as Object3D & { geometry?: { dispose(): void }; material?: Material | Material[] };
    mesh.geometry?.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) {
      const uniforms = Object.values((m as Material & { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {}).map((x) => x.value);
      for (const v of [...Object.values(m), ...uniforms]) if (v instanceof Texture) v.dispose();
      m.dispose();
    }
  });
}

export function mountCosmos(canvas: HTMLCanvasElement, opts: CosmosOptions): CosmosHandle {
  const { root, embedded = false } = opts;
  const quality = opts.quality ?? pickQuality();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const renderer = new WebGLRenderer({ canvas, antialias: quality === "low", powerPreference: "high-performance" });
  renderer.outputColorSpace = SRGBColorSpace;

  const palette = makePalette(opts.c1, opts.c2);
  const photos = photoLoader(quality);
  const css = getComputedStyle(root);
  const family = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const fonts = { script: family("--iv-script", "cursive"), serif: family("--iv-serif", "serif"), sans: family("--iv-sans", "sans-serif") };
  const glyphs = "ÂâĂăĐđƠơƯưếộạ Aa";
  const kit: Kit = {
    data: opts.data,
    palette,
    quality,
    reduced,
    glow: makeGlow(),
    loadPhoto: photos.load,
    fonts,
    fontsReady: Promise.all(Object.values(fonts).map((f) => document.fonts.load(`40px ${f}`, glyphs).catch(() => null))),
    openPhoto: opts.onPhoto,
    openWish: opts.onWish,
    openCard: opts.onCard,
  };

  const scene = new Scene();
  scene.background = new Color(palette.deep);
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 700);
  const backdrop = createBackdrop(kit);
  const worlds: World[] = [createCenter(kit), createOrbits(kit)];
  scene.add(backdrop.group, ...worlds.map((w) => w.group));

  let ratio = Math.min(window.devicePixelRatio || 1, quality === "low" ? 1.1 : touch ? 1.6 : 1.75);
  let composer: EffectComposer | null = null;
  if (quality === "high") {
    composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new Vector2(256, 256), 0.5, 0.65, 1));
    composer.addPass(new OutputPass());
  }
  const resize = () => {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(ratio);
    composer?.setSize(w, h);
    camera.aspect = w / h;
  };

  let time = 0;
  let opened = opts.opened;
  let open = opened ? 1 : 0;
  let openedAt = -10;

  // Where the camera is, where it is heading, and the speed left over from a flick.
  const eye = { yaw: 0, pitch: PITCH.home, zoom: 1 };
  const goal = { ...eye };
  const spin = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  const aim = { x: 0, y: 0 };
  let touchedAt = -10;
  let explored = false;
  const explore = () => {
    touchedAt = time;
    if (explored) return;
    explored = true;
    opts.onExplore?.();
  };
  const distance = (zoom: number) => clamp(homeDistance(camera.aspect) * zoom, ZOOM.min, ZOOM.max);
  const zoomBy = (k: number) => {
    const home = homeDistance(camera.aspect);
    goal.zoom = clamp(goal.zoom * k, ZOOM.min / home, ZOOM.max / home);
    explore();
  };
  const turnBy = (x: number, y: number) => {
    goal.yaw -= x;
    goal.pitch = clamp(goal.pitch + y, PITCH.min, PITCH.max);
  };

  const ray = new Raycaster();
  const at = new Vector2();
  const toNdc = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return at.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  };
  const pick = (p: Vector2): Hit | null => {
    ray.setFromCamera(p, camera);
    let best: Hit | null = null;
    for (const w of worlds) {
      const hit = w.pick?.(ray);
      if (hit && (!best || hit.distance < best.distance)) best = hit;
    }
    return best;
  };

  // Pointers on the canvas: one drags, two pinch. A press that barely moves is a tap.
  const down = new Map<number, { x: number; y: number }>();
  const mouse = { x: 0, y: 0, over: false };
  let travelled = 0;
  let gap = 0;
  let hover: Hit | null = null;
  const spread = () => {
    const [a, b] = [...down.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const onDown = (e: PointerEvent) => {
    if (!opened || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (!down.size) travelled = 0;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (down.size === 2) gap = spread();
    spin.x = spin.y = 0;
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "touch") {
      toNdc(e);
      mouse.x = aim.x = at.x;
      mouse.y = aim.y = at.y;
      mouse.over = true;
    }
    const p = down.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    travelled += Math.hypot(dx, dy);
    if (down.size === 2) {
      const now = spread();
      if (gap > 0 && now > 0) zoomBy(gap / now);
      gap = now;
      travelled = 99;
      return;
    }
    if (down.size > 2 || travelled < DRAG_SLOP) return;
    // A swipe across the canvas is a little over half a turn, on any screen.
    const k = 3.6 / Math.min(900, Math.max(360, canvas.clientWidth));
    turnBy(dx * k, dy * k);
    spin.x = lerp(spin.x, dx * k * 60, 0.35);
    spin.y = lerp(spin.y, dy * k * 60, 0.35);
    explore();
  };
  const onUp = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    if (down.size) {
      travelled = 99;
      return;
    }
    if (e.type === "pointercancel" || travelled >= DRAG_SLOP) return;
    toNdc(e);
    const hit = pick(at);
    if (hit) hit.act();
    else backdrop.burst(at.x, at.y);
  };
  const onLeave = () => {
    mouse.over = false;
    aim.x = aim.y = 0;
  };
  const onWheel = (e: WheelEvent) => {
    if (embedded || !opened) return;
    e.preventDefault();
    zoomBy(Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * 0.0016));
  };
  const onKey = (e: KeyboardEvent) => {
    const turn = { ArrowLeft: [0.25, 0], ArrowRight: [-0.25, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] }[e.key];
    if (turn) turnBy(turn[0], turn[1]);
    else if (e.key === "+" || e.key === "=") zoomBy(0.85);
    else if (e.key === "-") zoomBy(1.18);
    else return;
    e.preventDefault();
    explore();
  };

  let last = 0;
  let raf = 0;
  let tick = 0;
  let alive = true;
  let onScreen = true;
  // Slow devices: lower the resolution first, then drop the glow pass.
  let pace = 1 / 60;
  let calm = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const raw = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    const dt = Math.min(0.05, raw);
    time += dt;

    if (opened && open < 1) open = Math.min(1, open + dt / (reduced ? 0.6 : 3.2));
    const eased = smooth(open);
    const warp = reduced ? 0 : Math.sin(Math.PI * clamp((time - openedAt) / 2.4)) ** 2;

    const dragging = down.size > 0 && travelled >= DRAG_SLOP;
    if (!down.size) {
      turnBy(spin.x * dt, spin.y * dt);
      const keep = Math.exp(-2.6 * dt);
      spin.x *= keep;
      spin.y *= keep;
      // Left alone, it drifts on and settles back to a pleasant height.
      const rest = reduced ? 0 : smooth(time - touchedAt, 1.5, 4);
      goal.yaw += 0.07 * rest * dt * (hover ? 0.2 : 1);
      if (time - touchedAt > 9) goal.pitch = damp(goal.pitch, PITCH.home, 0.25, dt);
    }
    eye.yaw = damp(eye.yaw, goal.yaw, 9, dt);
    eye.pitch = damp(eye.pitch, goal.pitch, 9, dt);
    eye.zoom = damp(eye.zoom, goal.zoom, 6, dt);
    const lift = dragging || reduced ? 0 : 1;
    lean.x = damp(lean.x, aim.x * lift, 3, dt);
    lean.y = damp(lean.y, aim.y * lift, 3, dt);

    // The arrival: from far above, circling down to the card.
    const away = 1 - eased;
    const yaw = eye.yaw + lean.x * 0.32 - away * 2.2;
    const pitch = clamp(eye.pitch - lean.y * 0.2 + away * 0.42, -1.35, 1.35);
    const d = distance(eye.zoom) + away * 44;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d);
    camera.lookAt(0, 0, 0);
    camera.fov = lerp(FOV, FOV + 34, warp);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    // The mouse is still but things move under it, so look again now and then.
    if (!touch && ++tick % 5 === 0) {
      hover = mouse.over && opened && !dragging ? pick(at.set(mouse.x, mouse.y)) : null;
      canvas.style.cursor = dragging ? "grabbing" : hover ? "pointer" : "grab";
    }

    const f = { time, dt, open: eased, warp, camera, aspect: camera.aspect, pointer: lean, dragging, hover: hover?.id ?? null };
    backdrop.group.position.copy(camera.position);
    backdrop.update(f);
    for (const w of worlds) w.update(f);

    if (composer) composer.render(dt);
    else renderer.render(scene, camera);

    if (raw < 0.25) pace = lerp(pace, raw, 0.04);
    calm += dt;
    if (calm > 3 && pace > 1 / 36) {
      calm = 0;
      pace = 1 / 60;
      if (ratio > 0.85) {
        ratio = Math.max(0.8, ratio * 0.75);
        resize();
      } else if (composer) {
        composer.dispose();
        composer = null;
      }
    }
  };

  const run = () => {
    const go = alive && onScreen && !document.hidden;
    if (go && !raf) {
      last = 0;
      raf = requestAnimationFrame(frame);
    } else if (!go && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const seen = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    run();
  });
  const sized = new ResizeObserver(resize);
  const onLost = (e: Event) => {
    e.preventDefault();
    if (alive) opts.onFail();
  };
  canvas.style.touchAction = embedded ? "pan-y" : "none";
  canvas.tabIndex = 0;
  const events: [string, (e: never) => void][] = [
    ["pointerdown", onDown],
    ["pointermove", onMove],
    ["pointerup", onUp],
    ["pointercancel", onUp],
    ["pointerleave", onLeave],
    ["keydown", onKey],
    ["webglcontextlost", onLost],
  ];
  events.forEach(([type, fn]) => canvas.addEventListener(type, fn as EventListener));
  canvas.addEventListener("wheel", onWheel, { passive: false });
  document.addEventListener("visibilitychange", run);
  resize();
  seen.observe(canvas);
  sized.observe(canvas);
  run();

  return {
    setOpened(v) {
      if (v === opened) return;
      opened = v;
      if (v) openedAt = time;
      else open = 0;
    },
    addWish(w) {
      worlds.forEach((x) => x.addWish?.(w));
    },
    dispose() {
      alive = false;
      run();
      seen.disconnect();
      sized.disconnect();
      events.forEach(([type, fn]) => canvas.removeEventListener(type, fn as EventListener));
      canvas.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", run);
      worlds.forEach((w) => w.dispose?.());
      backdrop.dispose?.();
      disposeTree(scene);
      photos.dispose();
      kit.glow.dispose();
      composer?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
