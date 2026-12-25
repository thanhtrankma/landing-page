import { Mesh, PlaneGeometry, ShaderMaterial, Vector2, type Color, type IUniform, type Texture } from "three";

// A photo as a pane of glass: rounded corners, a thin rim of light and a soft halo. Drawn whole, never cropped.

/** Shape and colour helpers for the glass cards. */
export const GLASS_GLSL = /* glsl */ `
float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec3 encode(vec3 c){ return linearToOutputTexel(vec4(c, 1.)).rgb; }
`;

/** The plane is a little larger than the card, to leave room for the halo. */
export const cardVertex = (margin: number) => /* glsl */ `
uniform vec2 uSize; uniform float uTime, uSeed;
varying vec2 vP;
void main(){
  vP = position.xy * (uSize + ${(margin * 2).toFixed(2)});
  vec3 p = position;
  p.z += sin(vP.x*1.1 + vP.y*.8 + uTime*.9 + uSeed)*.035 - vP.x*vP.x*.035;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;

export const PHOTO_MARGIN = 0.8;

// Premultiplied: the photo covers what is behind it while its halo adds light.
const FRAGMENT = /* glsl */ `
uniform sampler2D uMap; uniform vec2 uSize; uniform vec3 uTint, uLight;
uniform float uAlpha, uDim, uGlow, uSweep, uTime, uSeed;
varying vec2 vP;
${GLASS_GLSL}
void main(){
  float d = box(vP, uSize*.5, .13);
  float aa = max(fwidth(d), .001);
  float photo = 1. - smoothstep(-aa, aa, d);
  float rim = 1. - smoothstep(-aa, aa, d - .045);

  vec3 c = texture2D(uMap, vP/uSize + .5, -.5).rgb * uDim;
  float across = (vP.x + vP.y*.45) / (uSize.x + uSize.y*.45);
  float sweep = exp(-pow((across - uSweep)*7., 2.));
  c = min(c + uLight*(sweep*.05 + uGlow*.02), vec3(1.));

  float shine = .5 + .5*sin(atan(vP.y, vP.x)*2. + uTime*.5 + uSeed);
  vec3 glass = (mix(uTint*.3, uLight*.6, shine*shine*.7) + uLight*sweep*.2) * uDim;
  float line = 1. - smoothstep(aa*.6, aa*1.4 + .002, abs(d - .045));
  glass += mix(uTint, uLight, .3 + .5*shine) * line * (.42 + uGlow*.6) * uDim;

  float far = max(d - .045, 0.);
  float edge = 1. - smoothstep(${(PHOTO_MARGIN * 0.55).toFixed(2)}, ${(PHOTO_MARGIN - 0.03).toFixed(2)}, d);
  float halo = (exp(-far*7.)*.16 + exp(-far*2.6)*.16) * edge * (.55 + uGlow*.8) * uDim * (1. - rim);
  vec3 col = encode(c)*photo + encode(glass)*(rim - rim*photo) + encode(uTint)*halo;
  gl_FragColor = vec4(col*uAlpha, rim*uAlpha);
}`;

export type CardUniforms = Record<"uMap" | "uSize" | "uTint" | "uLight" | "uAlpha" | "uDim" | "uGlow" | "uSweep" | "uTime" | "uSeed", IUniform>;
export type CardMesh = Mesh<PlaneGeometry, ShaderMaterial & { uniforms: Record<string, IUniform> }>;

export function makePhotoCard(plane: PlaneGeometry, look: { tint: Color; light: Color; time: IUniform<number>; seed: number }, texture: Texture, w: number, h: number): CardMesh {
  const uniforms: CardUniforms = {
    uMap: { value: texture }, uSize: { value: new Vector2(w, h) }, uTint: { value: look.tint }, uLight: { value: look.light },
    uAlpha: { value: 0 }, uDim: { value: 1 }, uGlow: { value: 0 }, uSweep: { value: -2 }, uTime: look.time, uSeed: { value: look.seed },
  };
  return new Mesh(plane, new ShaderMaterial({
    vertexShader: cardVertex(PHOTO_MARGIN), fragmentShader: FRAGMENT, uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false,
  }));
}
