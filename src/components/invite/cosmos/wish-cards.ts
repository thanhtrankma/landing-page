import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, Mesh, ShaderMaterial, Vector2, type IUniform, type PlaneGeometry } from "three";
import type { PublicWish } from "@/lib/invites/types";
import { cardVertex, GLASS_GLSL, type CardMesh, type CardUniforms } from "./photo-cards";
import type { Kit } from "./types";

// A guest's wish as a small letter of dark glass hanging from its own star, and the little hearts that fill the
// orbits while there are few wishes.

export const WISH_MARGIN = 0.75;
/** Letters are laid out in pixels at this width; UNIT turns them into world units. */
const PAGE = 208;
const UNIT = 0.0178;
const PAD = 17;
const LINES = 4;

/** Splits a message into at most `most` lines that fit; words longer than a line are cut. */
function wrap(g: CanvasRenderingContext2D, text: string, width: number, most: number) {
  const fits = (s: string) => g.measureText(s).width <= width;
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/)) {
    if (fits(line ? `${line} ${word}` : word)) {
      line = line ? `${line} ${word}` : word;
      continue;
    }
    if (line) lines.push(line);
    while (!fits(word)) {
      const chars = [...word];
      let n = chars.length - 1;
      while (n > 1 && !fits(chars.slice(0, n).join(""))) n--;
      lines.push(chars.slice(0, n).join(""));
      word = chars.slice(n).join("");
    }
    line = word;
    if (lines.length > most) break;
  }
  if (line) lines.push(line);
  if (lines.length <= most) return lines;
  let end = [...lines[most - 1]];
  while (end.length && !fits(`${end.join("").trimEnd()}…`)) end = end.slice(0, -1);
  return [...lines.slice(0, most - 1), `${end.join("").replace(/[\s,.;:!?]+$/, "")}…`];
}

/** Writes a wish on a transparent canvas. */
function write(kit: Kit, wish: PublicWish) {
  const { fonts, palette } = kit;
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d")!;
  const inner = PAGE - PAD * 2;
  const message = wish.message.trim().normalize("NFC");
  const size = message.length < 40 ? 15 : 13.5;
  const lead = size * 1.42;
  const top = 22;
  const messageFont = `500 ${size}px ${fonts.sans}`;
  g.font = messageFont;
  let lines = message ? wrap(g, message, inner, LINES) : [];
  // Even lines read better than a last word on its own.
  for (let w = inner - 5; lines.length > 1 && w > inner * 0.5 && !lines[lines.length - 1].endsWith("…"); w -= 5) {
    const tighter = wrap(g, message, w, LINES + 1);
    if (tighter.length > lines.length) break;
    lines = tighter;
  }
  const y = top + lines.length * lead;
  const height = Math.round(y + 40);
  const scale = kit.quality === "high" ? 3 : 2;
  canvas.width = PAGE * scale;
  canvas.height = height * scale;
  g.scale(scale, scale);
  g.textAlign = "center";
  g.font = messageFont;
  g.fillStyle = palette.white;
  lines.forEach((line, i) => g.fillText(line, PAGE / 2, top + size * 0.95 + i * lead));

  let ns = 23;
  const nameFont = () => (g.font = `400 ${ns}px ${fonts.script}`);
  const name = wish.name.trim().normalize("NFC");
  nameFont();
  while (ns > 17 && g.measureText(name).width > inner) {
    ns--;
    nameFont();
  }
  // The accent can be close to the glass in tone (red on red): lighten it.
  g.fillStyle = `#${new Color(palette.c2).lerp(new Color(palette.white), 0.35).getHexString()}`;
  g.fillText(wrap(g, name, inner, 1)[0] ?? "", PAGE / 2, y + 26);

  const texture = new CanvasTexture(canvas);
  texture.premultiplyAlpha = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return { texture, w: PAGE * UNIT, h: height * UNIT };
}

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap; uniform vec2 uSize; uniform vec3 uTint, uLight, uDeep;
uniform float uAlpha, uDim, uGlow, uTime, uSeed;
varying vec2 vP;
${GLASS_GLSL}
void main(){
  vec2 half_ = uSize*.5;
  float d = box(vP, half_, .26);
  float aa = max(fwidth(d), .001);
  float inside = 1. - smoothstep(-aa, aa, d);
  float up = clamp(vP.y/uSize.y + .5, 0., 1.);
  float shine = .5 + .5*sin(atan(vP.y, vP.x)*2. + uTime*.4 + uSeed);
  vec3 glass = uDeep*1.5 + uTint*(.012 + .1*up*up*up + .1*exp(d*7.) + .06*uGlow);
  float line = 1. - smoothstep(aa*.5, aa*1.3 + .002, abs(d + .008));

  vec4 ink = texture2D(uMap, vP/uSize + .5, -.4);
  // The canvas is stored premultiplied, in sRGB. Light text grows bolder when blended in linear light: thin it.
  vec3 inkColour = sRGBTransferEOTF(vec4(ink.rgb/max(ink.a, .004), 1.)).rgb;
  float write = pow(ink.a, 1.35)*inside;
  float body = inside*.92;
  vec3 c = encode(glass)*body*(1. - write) + encode(min(inkColour, vec3(1.))*uDim)*write;
  c += encode(mix(uTint, uLight, .25 + .55*shine))*line*(.16 + .26*shine + .4*uGlow)*uDim;
  float far = max(d, 0.);
  c += encode(uTint)*(exp(-far*6.)*.1 + exp(-far*2.5)*.11)*(1. - inside)*(.7 + uGlow*.8)*(1. - smoothstep(${(WISH_MARGIN * 0.5).toFixed(2)}, ${(WISH_MARGIN - 0.03).toFixed(2)}, d))*uDim;

  // Its star, on the top edge.
  vec2 s = vP - vec2(0., half_.y);
  float r = length(s);
  float twinkle = .8 + .2*sin(uTime*1.7 + uSeed*3.);
  float ray = exp(-abs(s.x)*60.)*exp(-abs(s.y)*6.5) + exp(-abs(s.y)*60.)*exp(-abs(s.x)*6.5);
  float star = (exp(-r*r*260.) + ray*.7*twinkle + exp(-r*r*26.)*.28)*(1. - smoothstep(.45, ${(WISH_MARGIN - 0.05).toFixed(2)}, r));
  c += encode(mix(uTint, uLight, clamp(star, 0., 1.)))*star*(.8 + .4*uGlow)*uDim;
  gl_FragColor = vec4(c, max(body, write))*uAlpha;
}`;

type Look = { tint: Color; light: Color; deep: Color; time: IUniform<number>; seed: number };

/** Await kit.fontsReady before calling this. */
export function makeWishCard(kit: Kit, plane: PlaneGeometry, look: Look, wish: PublicWish): { mesh: CardMesh; w: number; h: number } {
  const { texture, w, h } = write(kit, wish);
  const uniforms: CardUniforms & { uDeep: IUniform } = {
    uMap: { value: texture }, uSize: { value: new Vector2(w, h) }, uTint: { value: look.tint }, uLight: { value: look.light }, uDeep: { value: look.deep },
    uAlpha: { value: 0 }, uDim: { value: 1 }, uGlow: { value: 0 }, uSweep: { value: -2 }, uTime: look.time, uSeed: { value: look.seed },
  };
  const mesh = new Mesh(plane, new ShaderMaterial({
    vertexShader: cardVertex(WISH_MARGIN), fragmentShader: FRAGMENT, uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false,
  }));
  return { mesh, w, h };
}

const HEART_FRAGMENT = /* glsl */ `
uniform vec2 uSize; uniform vec3 uTint, uLight; uniform float uAlpha, uDim, uGlow, uTime, uSeed;
varying vec2 vP;
float dot2(vec2 v){ return dot(v, v); }
// Distance to a heart one unit high, by Inigo Quilez.
float heart(vec2 p){
  p.x = abs(p.x);
  if (p.y + p.x > 1.) return sqrt(dot2(p - vec2(.25, .75))) - .35355;
  return sqrt(min(dot2(p - vec2(0., 1.)), dot2(p - .5*max(p.x + p.y, 0.)))) * sign(p.x - p.y);
}
${GLASS_GLSL}
void main(){
  float beat = 1. + .06*sin(uTime*2.2 + uSeed);
  float d = heart(vP/(uSize.y*beat) + vec2(0., .55));
  float r = length(vP)/uSize.y;
  float inside = 1. - smoothstep(-.03, .03, d);
  float a = inside*(.1 + .4*exp(d*7.)) + exp(-abs(d)*34.)*.3 + exp(-max(d, 0.)*4.5)*.2;
  a *= .75 + .25*vP.y/uSize.y + .25*uGlow;
  a *= 1. - smoothstep(.8, 1.4, r);
  vec3 c = mix(uTint, uLight, clamp(exp(-abs(d)*20.)*.5 + inside*.25, 0., 1.));
  gl_FragColor = vec4(encode(c)*a*uDim*uAlpha, inside*.12*uAlpha);
}`;

export function makeHeart(plane: PlaneGeometry, look: Look, size: number): CardMesh {
  const uniforms: CardUniforms = {
    uMap: { value: null }, uSize: { value: new Vector2(size, size) }, uTint: { value: look.tint }, uLight: { value: look.light },
    uAlpha: { value: 0 }, uDim: { value: 1 }, uGlow: { value: 0 }, uSweep: { value: -2 }, uTime: look.time, uSeed: { value: look.seed },
  };
  return new Mesh(plane, new ShaderMaterial({
    vertexShader: cardVertex(WISH_MARGIN), fragmentShader: HEART_FRAGMENT, uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false,
  }));
}
