import type { Object3D, PerspectiveCamera, Raycaster, Texture } from "three";
import type { PhotoPos, PublicWish } from "@/lib/invites/types";

// Contract between the 3D engine and its scenes. The universe view of a card: the wedding card floats at the
// origin, the couple's photos and the guests' wishes orbit it, and the visitor drags to look from any side.

export type Quality = "low" | "high";

export type CosmosData = {
  /** Short names in display order ("Dũng Thành", "Thuỳ Trang"…). */
  first: string;
  second: string;
  /** "17 . 01 . 2027", or "" */
  date: string;
  /** The photo on the central card (may be ""), and the point of it to keep in view when cropped. */
  cover: string;
  coverPos: PhotoPos | null;
  /** The other photos, without the "#p=" focal point; 0 to about 28. */
  photos: string[];
  /** Newest first; none to 100+. */
  wishes: PublicWish[];
  /** The couple's "Hiệu ứng rơi" switch: meteor showers. */
  meteors: boolean;
};

export type Palette = {
  /** Main tint and light accent, from the card's own colours (see colors.ts), as #rrggbb. */
  c1: string;
  c2: string;
  /** Near-black space tint, warm star white and gold, derived from them. */
  deep: string;
  white: string;
  gold: string;
};

export type Photo = { texture: Texture; aspect: number };

/** Shared tools, the same object for every scene. */
export type Kit = {
  data: CosmosData;
  palette: Palette;
  quality: Quality;
  /** The visitor asked for less motion: keep scenes almost still. */
  reduced: boolean;
  /** Soft round white glow (transparent edges), for points and sprites. */
  glow: Texture;
  /** Loads a photo as an sRGB texture, scaled down for the device. Rejects when it cannot be used in WebGL. */
  loadPhoto(src: string): Promise<Photo>;
  /** CSS font families of the page, for text drawn on a 2D canvas. Await `fontsReady` first. */
  fonts: { script: string; serif: string; sans: string };
  fontsReady: Promise<unknown>;
  /** What a tap does: the photo viewer on data.photos[index], one wish in full, the card itself. */
  openPhoto(index: number): void;
  openWish(w: PublicWish): void;
  openCard(): void;
};

export type Frame = {
  /** Seconds since start, and since the last frame (at most 0.05). */
  time: number;
  dt: number;
  /** 0 behind the "Mở thiệp" cover, eases to 1 in about 3 s once the card is opened. */
  open: number;
  /** 0…1…0 light-speed jump while the card opens. */
  warp: number;
  camera: PerspectiveCamera;
  /** Width / height of the canvas; below 1 on phones. */
  aspect: number;
  /** Smoothed mouse position, -1…1 from the centre (y up); 0,0 on touch screens. */
  pointer: { x: number; y: number };
  /** The visitor is turning the universe by hand. */
  dragging: boolean;
  /** `id` of the thing under the mouse, from `pick`. */
  hover: string | null;
};

/** Something the visitor can tap. The nearest hit of all scenes wins. */
export type Hit = { id: string; distance: number; act(): void };

/** One part of the universe, built around the origin. */
export type World = {
  group: Object3D;
  update(f: Frame): void;
  pick?(ray: Raycaster): Hit | null;
  /** A guest just sent a wish. */
  addWish?(w: PublicWish): void;
  /** Free what the engine cannot find by walking `group` (it disposes geometries, materials and their textures). */
  dispose?(): void;
};
export type WorldFactory = (kit: Kit) => World;

/** The sky behind everything; its group follows the camera's position (not its rotation). */
export type Backdrop = {
  group: Object3D;
  update(f: Frame): void;
  /** Sparkle where the visitor tapped, in normalised device coordinates. */
  burst(x: number, y: number): void;
  dispose?(): void;
};
export type BackdropFactory = (kit: Kit) => Backdrop;

export const FOV = 50;
/** Camera distance from the origin at rest: phones stand farther back to fit the orbits. */
export const homeDistance = (aspect: number) => (aspect < 1 ? 27 : 21);
export const ZOOM = { min: 8, max: 46 };
