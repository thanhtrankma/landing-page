import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  CylinderGeometry,
  DataTexture,
  DataUtils,
  DoubleSide,
  Group,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  Object3D,
  PlaneGeometry,
  Points,
  type Quaternion,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLCubeRenderTarget,
} from "three";
import { clamp, damp, lerp, rng, smooth } from "./kit";
import type { BackdropFactory, Kit } from "./types";

// The sky all around the scene; the visitor can look in every direction. Far things (nebula, stars, galaxies) hang
// in `sky`; near things (dust, light-speed streaks, meteors, tap sparkles) are placed around the camera itself.

const TAU = Math.PI * 2;

let noise: DataTexture | null = null;

/** Seamlessly repeating noise, made once: r and g soft clouds, b fine ridges, a high-frequency grain. Clouds built
 *  from a few reads of it cost far less per pixel on phones than computing noise in the shader. */
function noiseTexture(): Texture {
  if (noise) return noise;
  const N = 256;
  const random = rng(77);
  const grad = Array.from({ length: 4096 }, () => {
    const a = random() * TAU;
    return [Math.cos(a), Math.sin(a)] as const;
  });
  const hash = (x: number, y: number, s: number) => grad[(Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177) + (Math.imul(x ^ (y << 5), 2246822519) >>> 13)) & 4095];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (x: number, y: number, period: number, s: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const at = (dx: number, dy: number) => {
      const g = hash((ix + dx) % period, (iy + dy) % period, s);
      return g[0] * (fx - dx) + g[1] * (fy - dy);
    };
    const u = fade(fx);
    return lerp(lerp(at(0, 0), at(1, 0), u), lerp(at(0, 1), at(1, 1), u), fade(fy));
  };
  const data = new Uint16Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let o = 0, f = 4, a = 0.5; o < 5; o++, f *= 2, a *= 0.5) {
        r += a * perlin((x / N) * f, (y / N) * f, f, o);
        g += a * perlin((x / N) * f, (y / N) * f, f, 20 + o);
        b += a * (1 - Math.abs(perlin((x / N) * f, (y / N) * f, f, 40 + o)) * 2.6);
      }
      const i = (y * N + x) * 4;
      data[i] = DataUtils.toHalfFloat(clamp(0.5 + r * 0.95));
      data[i + 1] = DataUtils.toHalfFloat(clamp(0.5 + g * 0.95));
      data[i + 2] = DataUtils.toHalfFloat(clamp(b));
      data[i + 3] = DataUtils.toHalfFloat(random());
    }
  }
  noise = new DataTexture(data, N, N, RGBAFormat, HalfFloatType);
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

const buffer = new Vector2();
/** Keeps `px` at the height of the picture in real pixels, which point sizes depend on. */
function trackPixels(o: Object3D, px: { value: number }) {
  o.onBeforeRender = (renderer) => {
    px.value = renderer.getDrawingBufferSize(buffer).y;
  };
}

/** `c` with its hue turned by `h` (0…1) and lightness multiplied by `l`. */
const tint = (c: string, h: number, l = 1) => {
  const hsl = { h: 0, s: 0, l: 0 };
  new Color(c).getHSL(hsl);
  return new Color().setHSL((hsl.h + h + 1) % 1, hsl.s, clamp(hsl.l * l));
};

const LIGHT = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;

// ---- Far sky ----

/** Pole of the milky way: it runs diagonally across the first view and climbs overhead at the sides. */
const POLE = new Vector3(0.7, -0.66, 0.16).normalize();

/** Seamless 3D noise. Only used while painting the sky, where its cost does not matter. */
const GAS_GLSL = /* glsl */ `
  vec3 hash33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)*2.-1.; }
  float grad3(vec3 p){
    vec3 i = floor(p), f = p-i, u = f*f*f*(f*(f*6.-15.)+10.);
    #define G(a) dot(hash33(i+a),f-a)
    return mix(mix(mix(G(vec3(0,0,0)),G(vec3(1,0,0)),u.x),mix(G(vec3(0,1,0)),G(vec3(1,1,0)),u.x),u.y),
               mix(mix(G(vec3(0,0,1)),G(vec3(1,0,1)),u.x),mix(G(vec3(0,1,1)),G(vec3(1,1,1)),u.x),u.y),u.z);
  }
  // Roughly 0…1 around .5.
  float gas(vec3 p, int octaves){ float a = .5, s = 0.; for(int i=0;i<octaves;i++){ s += a*grad3(p); p = p*2.03+vec3(11.7,3.1,7.9); a *= .5; } return .5+s*1.05; }
  float ridged(vec3 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*(1.-abs(grad3(p))*2.7); p = p*2.03+vec3(5.3,9.1,2.7); a *= .5; } return s; }
`;

/**
 * The nebula is painted once into a cube map, one face per frame, with far more detail than a phone could compute per
 * frame. Afterwards the sky costs one texture read per pixel; bending that read a little makes the gas drift.
 */
function makeNebula(kit: Kit) {
  const { c1, c2, deep } = kit.palette;
  // Two neighbouring hues join the theme colour. The further that one is from blue-violet, the more the sky leans
  // back to indigo: a sky all in red, brown or green looks like anything but space.
  const { h } = new Color(c1).getHSL({ h: 0, s: 0, l: 0 });
  const away = ((0.68 - h + 1.5) % 1) - 0.5;
  const towards = away > 0 && h > 0.22 ? 1 : -1;
  const lean = smooth(Math.abs(away), 0.1, 0.24);

  const target = new WebGLCubeRenderTarget(kit.quality === "high" ? 1024 : 640, { depthBuffer: false });
  const paint = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uFace: { value: 0 },
      uPole: { value: POLE },
      uRich: { value: 1.2 - 0.2 * lean },
      uDeep: { value: new Color(deep).lerp(new Color("#07071a"), lean * 0.75) },
      uA: { value: new Color(c1) },
      uB: { value: new Color(c2) },
      uC: { value: tint(c1, 0.045).lerp(new Color("#464bee"), lean * 0.85) },
      uD: { value: tint(c1, lerp(-0.1, towards * 0.11, lean), 0.9).lerp(new Color(towards < 0 ? "#6a2f9c" : "#1f6fa8"), lean * 0.6) },
    },
    vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy,0.,1.); }",
    fragmentShader: /* glsl */ `
      uniform int uFace; uniform float uRich; uniform vec3 uPole, uDeep, uA, uB, uC, uD; varying vec2 vP;
      ${GAS_GLSL}
      void main(){
        float s = vP.x, t = vP.y;
        // Direction of this texel, by the cube map face layout of OpenGL.
        vec3 d = normalize(uFace==0 ? vec3(1.,-t,-s) : uFace==1 ? vec3(-1.,-t,s) : uFace==2 ? vec3(s,1.,t) : uFace==3 ? vec3(s,-1.,-t) : uFace==4 ? vec3(s,-t,1.) : vec3(-s,-t,-1.));
        // Clouds bent by clouds: the folds make it read as gas, not as fog.
        vec3 q = vec3(gas(d*1.7,4),gas(d*1.7+17.3,4),gas(d*1.7+41.9,4))-.5;
        vec3 r = vec3(gas(d*3.2+q*1.7+5.1,4),gas(d*3.2+q*1.7+23.7,4),gas(d*3.2+q*1.7+61.3,4))-.5;
        float big = gas(d*2.+q*1.6+r*.8+3.3,5);
        float mid = gas(d*5.4+r*1.5+13.1,5);
        float fine = gas(d*14.+r*2.2+q*1.4+29.,5);
        float ridge = ridged(d*4.2+r*1.3+7.7);
        float veil = ridged(d*8.5+q*3.-r*1.2+19.);

        float off = dot(d,uPole)+q.y*.35+.06*sin(d.x*5.+d.z*3.);
        float band = exp(-off*off*9.);
        float core = exp(-off*off*55.);
        // Gas gathers in a few large clouds; between them space stays black.
        float cloud = smoothstep(.40,.70, big+band*.10+(mid-.5)*.35);
        float body = cloud*smoothstep(.25,.85, mid*.55+fine*.45+(big-.5)*.5);
        float lace = smoothstep(.62,1.02, veil)*cloud;
        // Dark dust: a crooked rift along the band and scattered filaments.
        float rift = smoothstep(.52,.95, ridge+core*.10+(mid-.5)*.5+(fine-.5)*.4);
        float dark = 1.-rift*(.55+band*.4);

        // Each cloud is mostly one neighbouring hue; the theme colour lights its dense, bright parts.
        float hue = smoothstep(-.22,.18, q.x*1.2+r.y*.7+.10*sin(d.x*3.+1.)+.08*d.y);
        vec3 side = mix(uD, uC, hue);
        float hot = body*body*(.3+.9*band);
        vec3 col = uDeep*(.18+.5*big);
        col += side*body*(.05+.16*band);
        col += mix(side,uA,.75)*hot*.42;
        col += mix(uA,uB,.4)*lace*(.02+.20*body)*(.3+band);
        // Warm heart of the band, brighter in a few places only.
        float glow = core*smoothstep(.48,.78,big);
        col += mix(uB,vec3(1.,.86,.72),.35)*glow*fine*fine*.24;
        col = max(mix(vec3(dot(col,vec3(.3,.5,.2))), col, uRich), 0.)*.85;
        col *= dark*dark;
        col /= 1.+col*1.1;
        // Stored as a square root: 8 bits are then enough for the darkest parts.
        gl_FragColor = vec4(sqrt(col),1.);
      }`,
  });
  const easel = new Scene();
  const sheet = new Mesh(new PlaneGeometry(2, 2), paint);
  sheet.frustumCulled = false;
  easel.add(sheet);
  const eye = new Camera();

  const uniforms = { uSky: { value: target.texture }, uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uGain: { value: 0 } };
  const mesh = new Mesh(
    new SphereGeometry(500, 24, 16),
    new ShaderMaterial({
      uniforms,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `
        uniform samplerCube uSky; uniform sampler2D uNoise; uniform float uTime, uGain; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          d += .022*sin(d.yzx*4.1+uTime*vec3(.043,-.037,.031)+vec3(0.,2.,4.))+.008*sin(d.zxy*11.+uTime*vec3(-.061,.053,.071));
          vec3 col = textureCube(uSky,d).rgb;
          col *= col*uGain;
          // Grain of about one 8-bit step, against banding in the dark gradients.
          float g = texture2D(uNoise, gl_FragCoord.xy/256.).a-.5;
          col += g*(.0012+sqrt(col)*.007);
          gl_FragColor = vec4(max(col,0.),1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  const state = { faces: 0 };
  mesh.onBeforeRender = (renderer) => {
    if (state.faces >= 6) return;
    const back = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    paint.uniforms.uFace.value = state.faces;
    renderer.setRenderTarget(target, state.faces++);
    renderer.render(easel, eye);
    renderer.setRenderTarget(back, face);
  };
  return {
    mesh,
    uniforms,
    state,
    dispose() {
      target.dispose();
      paint.dispose();
      sheet.geometry.dispose();
    },
  };
}

function makeStars(kit: Kit, uPx: { value: number }) {
  const { palette, quality } = kit;
  const random = rng(4);
  const COUNT = quality === "high" ? 15000 : 8000;
  const BRIGHT = quality === "high" ? 210 : 150;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const info = new Float32Array(COUNT * 4); // size, light, twinkle phase, spikes
  const tones = [new Color("#ffffff"), new Color("#ffffff"), new Color(palette.white), new Color("#cfe0ff"), new Color(palette.gold), new Color(palette.c2), tint(palette.c1, 0, 1.35).lerp(new Color(palette.white), 0.45)];
  const d = new Vector3();
  for (let i = 0; i < COUNT; i++) {
    const bright = i < BRIGHT;
    // Even over the whole sky, but more crowded along the milky way.
    for (let k = 0; k < 6; k++) {
      const y = random() * 2 - 1;
      const a = random() * TAU;
      d.set(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
      const off = d.dot(POLE) / 0.2;
      if (random() < (bright ? 0.5 : 0.22) + 0.8 * Math.exp(-off * off)) break;
    }
    d.multiplyScalar(430);
    d.toArray(pos, i * 3);
    const m = random();
    const c = tones[Math.floor(random() * tones.length)];
    c.toArray(col, i * 3);
    const medium = !bright && m > 0.9;
    info[i * 4] = bright ? 26 + 40 * random() ** 3 : medium ? 4 + 3 * random() : 1.7 + 1.6 * random();
    info[i * 4 + 1] = bright ? 0.75 + 0.25 * random() : medium ? 0.7 + 0.3 * random() : 0.16 + 0.6 * random() ** 2.4;
    info[i * 4 + 2] = random() * TAU;
    info[i * 4 + 3] = bright ? 1 : 0;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("aCol", new BufferAttribute(col, 3));
  geometry.setAttribute("aInfo", new BufferAttribute(info, 4));
  const uniforms = { uTime: { value: 0 }, uPx, uGain: { value: 1 } };
  const points = new Points(
    geometry,
    new ShaderMaterial({
      ...LIGHT,
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aCol; attribute vec4 aInfo;
        uniform float uTime, uPx, uGain;
        varying vec3 vCol; varying float vSpike;
        void main(){
          float s = aInfo.z;
          float tw = .5+.5*sin(uTime*(.5+fract(s*7.3)*1.7)+s*9.);
          float a = aInfo.y*mix(1., .35+.65*tw, .55+.35*fract(s*3.7));
          float size = aInfo.x*uPx/1000.*mix(1., .8+.35*tw, aInfo.w);
          vCol = aCol*a*uGain*min(1.,size/1.6);
          vSpike = aInfo.w;
          gl_PointSize = clamp(size,1.6,110.);
          gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vSpike;
        void main(){
          vec2 p = gl_PointCoord*2.-1.;
          float r = length(p);
          float soft = smoothstep(1.,.0,r); soft *= soft;
          vec2 a = abs(p);
          float fall = max(0.,1.-r);
          // Four long hair-thin rays, four short diagonal ones, a tight core and a faint halo.
          float rays = (exp(-a.y*70.)+exp(-a.x*70.))*fall*fall*.75;
          vec2 g = abs(vec2(p.x+p.y,p.x-p.y))*.707;
          rays += (exp(-g.x*80.)+exp(-g.y*80.))*pow(max(0.,1.-r*2.),2.)*.35;
          float star = exp(-r*r*330.)*1.3+exp(-r*13.)*.45*fall+rays;
          vec3 c = mix(vCol, vec3(dot(vCol,vec3(.34))), .55*exp(-r*22.)*vSpike);
          gl_FragColor = vec4(c*mix(soft,star,vSpike),1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.renderOrder = -90;
  points.frustumCulled = false;
  trackPixels(points, uPx);
  return { points, uniforms };
}

/** Far spiral galaxies: tilted discs drawn by a shader. */
function makeGalaxies(kit: Kit) {
  const { c1, c2 } = kit.palette;
  const uniforms = { uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uGain: { value: 1 }, uA: { value: tint(c1, 0.03, 1.1) }, uB: { value: new Color(c2) } };
  const material = new ShaderMaterial({
    ...LIGHT,
    uniforms,
    side: DoubleSide,
    vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime, uGain; uniform vec3 uA, uB; varying vec2 vP;
      void main(){
        float r = length(vP);
        if(r>1.) discard;
        float a = atan(vP.y,vP.x);
        float w = a*2.-log(r+.035)*5.4-uTime*.02;
        float arm = pow(.5+.5*cos(w),2.2);
        float thin = pow(.5+.5*cos(w+1.1),9.);
        vec2 q = vP*mat2(cos(r*2.),-sin(r*2.),sin(r*2.),cos(r*2.));
        float n = texture2D(uNoise,q*.4+.2,1.5).r;
        float knots = smoothstep(.55,.85,texture2D(uNoise,q*1.6).g)*arm;
        float disc = exp(-r*3.8)*smoothstep(.95,.25,r);
        vec3 c = mix(uB,uA,smoothstep(.05,.5,r))*disc*(.16+1.0*arm*smoothstep(.1,.8,n));
        c *= 1.-.55*thin*smoothstep(.06,.2,r);
        c += mix(uB,vec3(1.),.3)*knots*disc*.9;
        c += mix(uB,vec3(1.,.93,.82),.6)*(exp(-r*r*190.)*1.1+exp(-r*13.)*.5);
        gl_FragColor = vec4(c*uGain,1.);
        #include <colorspace_fragment>
      }`,
  });
  // Longitude (0 = first view, positive to the right) and height in the sky, size, tilt, turn. A few large ones all
  // around, then many far smudges.
  const places = [
    [-0.36, 0.3, 76, 1.02, 0.5],
    [0.95, -0.28, 88, 0.85, -0.6],
    [2.0, 0.42, 70, 1.15, 2.4],
    [3.05, -0.12, 96, 0.95, 0.9],
    [-1.75, -0.5, 74, 1.2, 1.7],
    [-2.2, 0.62, 82, 0.6, -1.2],
    [0.6, 1.02, 80, 0.9, 0.2],
    [-0.5, -1.05, 78, 1.05, 2.0],
  ];
  const random = rng(12);
  for (let i = 0; i < 26; i++) places.push([random() * TAU, Math.asin(random() * 2 - 1), 7 + 15 * random() ** 2, 0.4 + random() * 0.95, random() * TAU]);
  const galaxies = new InstancedMesh(new PlaneGeometry(1, 1), material, places.length);
  const at = new Object3D();
  places.forEach(([lon, lat, size, tilt, turn], i) => {
    at.position.set(Math.sin(lon) * Math.cos(lat), Math.sin(lat), -Math.cos(lon) * Math.cos(lat)).multiplyScalar(420);
    at.scale.setScalar(size);
    at.lookAt(0, 0, 0);
    at.rotateZ(turn);
    at.rotateX(tilt);
    at.updateMatrix();
    galaxies.setMatrixAt(i, at.matrix);
  });
  galaxies.renderOrder = -95;
  galaxies.frustumCulled = false;
  return { mesh: galaxies, uniforms };
}

// ---- Near space ----

/** Specks in a box that repeats around the camera: they stream past as it flies. */
function makeDust(kit: Kit, uPx: { value: number }) {
  const { palette, quality } = kit;
  const random = rng(9);
  const COUNT = quality === "high" ? 4200 : 1900;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 4);
  const tones = [new Color(palette.white), new Color(palette.c2), new Color(palette.gold), tint(palette.c1, 0, 1.25).lerp(new Color(palette.white), 0.3)];
  for (let i = 0; i < COUNT; i++) {
    pos.set([random(), random(), random()], i * 3);
    tones[Math.floor(random() * 4)].toArray(col, i * 4);
    col[i * 4 + 3] = random();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("aCol", new BufferAttribute(col, 4));
  const uniforms = { uTime: { value: 0 }, uPx, uGain: { value: 1 }, uCam: { value: new Vector3() } };
  const points = new Points(
    geometry,
    new ShaderMaterial({
      ...LIGHT,
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aCol; uniform float uTime, uPx, uGain; uniform vec3 uCam;
        varying vec3 vCol; varying float vBlur;
        void main(){
          const float BOX = 84.;
          // Slow currents, so the specks keep floating while the camera rests.
          vec3 drift = vec3(sin(uTime*.11+aCol.a*40.),cos(uTime*.09+aCol.a*70.),sin(uTime*.10+aCol.a*55.))*1.1+vec3(.30,.16,.10)*uTime*(.5+aCol.a);
          vec3 p = mod(position*BOX+drift-uCam, BOX)-BOX*.5;
          vec4 mv = modelViewMatrix*vec4(p,1.);
          float dist = max(.1,-mv.z);
          float edge = smoothstep(42.,28.,length(p))*smoothstep(1.5,6.,dist);
          float size = (.035+.10*pow(aCol.a,5.))*projectionMatrix[1][1]*uPx*.5/dist;
          float tw = .65+.35*sin(uTime*(.6+aCol.a)+aCol.a*90.);
          // Very near specks are out of focus: larger and fainter.
          vBlur = smoothstep(14.,4.,dist);
          size *= 1.+vBlur*1.2;
          vCol = aCol.rgb*edge*tw*uGain*mix(.7,.10,vBlur)*min(1.,size/1.5);
          gl_PointSize = clamp(size*1.8,1.5,44.);
          gl_Position = projectionMatrix*mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vBlur;
        void main(){
          float r = length(gl_PointCoord*2.-1.);
          float a = mix(pow(max(0.,1.-r),2.), smoothstep(1.,.35,r)*.8, vBlur);
          gl_FragColor = vec4(vCol*a,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = -80;
  trackPixels(points, uPx);
  return { points, uniforms };
}

/** A flat strip per instance; the vertex shader stretches it between two points and turns it to the camera. */
const strips = (count: number) => {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count;
  return g;
};

/** Light speed: long streaks rushing past inside a tunnel of light. Only drawn while `warp` is above zero. */
function makeWarp(kit: Kit) {
  const { palette, quality } = kit;
  const random = rng(21);
  const COUNT = quality === "high" ? 1100 : 550;
  const seed = new Float32Array(COUNT * 4);
  const col = new Float32Array(COUNT * 3);
  const tones = [new Color("#ffffff"), new Color("#dfe9ff"), new Color(palette.c2), new Color(palette.c2), tint(palette.c1, 0, 1.2), new Color(palette.gold)];
  for (let i = 0; i < COUNT; i++) {
    seed.set([random() * TAU, 2.5 + 46 * random() ** 1.3, random(), random()], i * 4);
    tones[Math.floor(random() * tones.length)].toArray(col, i * 3);
  }
  const geometry = strips(COUNT);
  geometry.setAttribute("aSeed", new InstancedBufferAttribute(seed, 4));
  geometry.setAttribute("aCol", new InstancedBufferAttribute(col, 3));
  const uniforms = {
    uNoise: { value: noiseTexture() },
    uWarp: { value: 0 },
    uTravel: { value: 0 },
    uA: { value: new Color(palette.c1) },
    uB: { value: new Color(palette.c2) },
  };
  const streaks = new Mesh(
    geometry,
    new ShaderMaterial({
      ...LIGHT,
      uniforms,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; attribute vec3 aCol; uniform float uWarp, uTravel;
        varying vec3 vCol; varying vec2 vP;
        void main(){
          float L = 320.;
          float z = mod(aSeed.z*L+uTravel*(.7+.6*aSeed.w), L)-L+4.;
          float len = (1.5+95.*uWarp*uWarp)*(.35+.9*aSeed.w);
          vec2 xy = vec2(cos(aSeed.x),sin(aSeed.x))*aSeed.y;
          vec4 a = modelViewMatrix*vec4(xy,min(z,-.6),1.);
          vec4 b = modelViewMatrix*vec4(xy,z-len,1.);
          vec4 v = mix(b,a,position.y);
          vec3 side = normalize(cross(a.xyz-b.xyz, v.xyz));
          float w = max(.018+.05*aSeed.w*aSeed.w, -v.z*.0011);
          v.xyz += side*position.x*w*1.6;
          vP = position.xy;
          vCol = aCol*smoothstep(-L,-L*.55,z)*(.35+.9*aSeed.w)*smoothstep(.03,.75,uWarp)*1.25;
          gl_Position = projectionMatrix*v;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying vec2 vP;
        void main(){
          float x = 1.-abs(vP.x);
          float a = x*x*pow(max(vP.y,0.),1.6)*smoothstep(1.,.94,vP.y);
          gl_FragColor = vec4(mix(vCol,vec3(dot(vCol,vec3(.4))),.4*x*vP.y)*a*1.5,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  streaks.frustumCulled = false;
  streaks.renderOrder = 60;

  const tunnel = new Mesh(
    new CylinderGeometry(20, 20, 420, 40, 1, true).rotateX(Math.PI / 2),
    new ShaderMaterial({
      ...LIGHT,
      uniforms,
      side: BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vP; void main(){ vP = position-vec3(0.,0.,200.); vec4 v = modelViewMatrix*vec4(vP,1.); gl_Position = projectionMatrix*v; }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uWarp, uTravel; uniform vec3 uA, uB; varying vec3 vP;
        void main(){
          float ang = atan(vP.y,vP.x)/6.28318;
          float far = clamp(-vP.z/400.,0.,1.);
          float t = uTravel*.0011;
          float n = texture2D(uNoise, vec2(ang*3., far*.45+t)).r;
          float m = texture2D(uNoise, vec2(ang*8.+n*.05, far*.35+t*1.6)).g;
          float k = texture2D(uNoise, vec2(ang*2.+.3, far*.8+t*.8)).b;
          float silk = smoothstep(.42,.8,n*.55+m*.45)*.8+smoothstep(.7,1.,k)*.35;
          float depth = smoothstep(.0,.22,far);
          vec3 c = mix(uA, uB, smoothstep(.35,.8,m))*silk*depth*(.20+1.1*far);
          c += mix(uB,vec3(1.),.4)*pow(far,5.)*.7;
          c *= smoothstep(1.,.45,far); // no visible rim where the tunnel ends
          gl_FragColor = vec4(c*pow(uWarp,1.7),1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  tunnel.frustumCulled = false;
  tunnel.renderOrder = -70;

  // The light at the end of the tunnel, and the ring it throws out on arrival.
  const flare = { ...uniforms, uRing: { value: 0 }, uAspect: { value: 1 } };
  const core = new Mesh(
    new PlaneGeometry(460, 460),
    new ShaderMaterial({
      ...LIGHT,
      depthTest: false,
      uniforms: flare,
      vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `
        uniform float uWarp, uRing; uniform vec3 uA, uB; varying vec2 vP;
        void main(){
          float r = length(vP), edge = smoothstep(1.,.6,r);
          float w = uWarp*uWarp;
          vec3 c = mix(uB,vec3(1.),.7)*exp(-r*r*(1500.-1100.*w))*w*1.2+mix(uA,uB,.45)*exp(-r*11.)*w*.75;
          float at = uRing*.95, d = r-at;
          float ring = exp(-d*d*2600.)+.35*exp(-d*d*160.)*step(d,.0)+.12*exp(-d*d*120.);
          c += mix(uB,vec3(1.),.35)*ring*pow(1.-uRing,1.6)*step(.001,uRing)*.38;
          gl_FragColor = vec4(c*edge,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  core.position.z = -260;
  core.frustumCulled = false;
  core.renderOrder = 61;
  const group = new Group();
  group.add(streaks, tunnel, core);
  return { group, streaks, tunnel, core, uniforms, ring: flare.uRing };
}

const METEORS = 8;
function makeMeteors(kit: Kit) {
  const from = new InstancedBufferAttribute(new Float32Array(METEORS * 3), 3);
  const dir = new InstancedBufferAttribute(new Float32Array(METEORS * 3), 3);
  // Start time, duration, tail length, brightness.
  const life = new InstancedBufferAttribute(new Float32Array(METEORS * 4).fill(-100), 4);
  const geometry = strips(METEORS);
  geometry.setAttribute("aFrom", from);
  geometry.setAttribute("aDir", dir);
  geometry.setAttribute("aLife", life);
  const uniforms = { uTime: { value: 0 }, uGain: { value: 1 }, uB: { value: new Color(kit.palette.c2) } };
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      ...LIGHT,
      uniforms,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aFrom, aDir; attribute vec4 aLife; uniform float uTime;
        varying vec2 vP; varying float vA, vLen;
        void main(){
          float t = clamp((uTime-aLife.x)/max(.01,aLife.y),0.,1.);
          float go = 1.-pow(1.-t,1.7);
          float len = aLife.z*smoothstep(0.,.35,t);
          vec3 head = aFrom+aDir*go*(aLife.z*1.7);
          vec4 a = modelViewMatrix*vec4(head+aDir*.9,1.), b = modelViewMatrix*vec4(head-aDir*len,1.);
          vec4 v = mix(b,a,position.y);
          v.xyz += normalize(cross(a.xyz-b.xyz,v.xyz))*position.x*1.5;
          vP = vec2(position.x*1.5, (1.-position.y)*(len+.9));
          vLen = len+.9;
          vA = sin(3.14159*pow(t,.7))*aLife.w*step(.0001,t)*step(t,.9999);
          gl_Position = projectionMatrix*v;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGain; uniform vec3 uB; varying vec2 vP; varying float vA, vLen;
        void main(){
          float y = max(0.,vP.y-.9), k = clamp(1.-y/max(.01,vLen-.9),0.,1.);
          float w = .05+.13*k;
          float tail = exp(-vP.x*vP.x/(w*w))*pow(k,2.2)*step(.9,vP.y);
          float halo = exp(-abs(vP.x)*3.4)*pow(k,4.)*.16*step(.9,vP.y);
          float r = length(vec2(vP.x,vP.y-.9));
          float head = exp(-r*r*32.)*1.4+exp(-r*4.5)*.35;
          vec3 c = mix(uB,vec3(1.),pow(k,3.))*(tail+halo)+vec3(1.)*head;
          c *= smoothstep(1.5,1.1,abs(vP.x));
          gl_FragColor = vec4(c*vA*uGain,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -60;

  const random = rng(33);
  let next = 0;
  let due = 2.5;
  let left = 0;
  const v = new Vector3();
  const w = new Vector3();
  const spawn = (time: number, aspect: number, turn: Quaternion) => {
    const i = next++ % METEORS;
    const z = -85 - random() * 40;
    const hh = -z * 0.466;
    const hw = hh * aspect;
    const slope = aspect < 1 ? 0.95 + random() * 0.25 : 0.42 + random() * 0.18;
    // Across what the visitor is looking at right now.
    v.set(-Math.cos(slope), -Math.sin(slope), 0.06).normalize().applyQuaternion(turn);
    w.set((random() * 1.5 - 0.35) * hw + (aspect < 1 ? 8 : 14), hh * (0.35 + random() * 0.8), z).applyQuaternion(turn);
    from.setXYZ(i, w.x, w.y, w.z);
    dir.setXYZ(i, v.x, v.y, v.z);
    life.setXYZW(i, time, 1.1 + random() * 0.9, (aspect < 1 ? 22 : 30) + random() * 18, 0.45 + random() * 0.55);
    from.needsUpdate = dir.needsUpdate = life.needsUpdate = true;
  };
  return {
    mesh,
    uniforms,
    update(time: number, aspect: number, turn: Quaternion) {
      uniforms.uTime.value = time;
      if (time < due) return;
      spawn(time, aspect, turn);
      // One at a time with quiet pauses; now and then a shower.
      if (left > 0) left--;
      else if (random() < 0.24) left = 4 + Math.floor(random() * 3);
      due = time + (left > 0 ? 0.18 + random() * 0.5 : 3 + random() * 4.5);
    },
  };
}

const BURSTS = 6;
const SPARKS = 44;
/** Tap sparkles: small stars and hearts that bloom outwards and sink a little. */
function makeBursts(kit: Kit, uPx: { value: number }) {
  const { palette } = kit;
  const random = rng(55);
  const n = BURSTS * SPARKS;
  const pos = new Float32Array(n * 3);
  const info = new Float32Array(n * 4); // burst, size, kind (0 speck, 1 star, 2 heart, 3 flash), seed
  const col = new Float32Array(n * 3);
  const tones = [new Color(palette.white), new Color(palette.c2), new Color(palette.gold), tint(palette.c1, 0, 1.3).lerp(new Color(palette.white), 0.25)];
  for (let i = 0; i < n; i++) {
    const k = i % SPARKS;
    const kind = k === 0 ? 3 : k < 9 ? 2 : k < 23 ? 1 : 0;
    const a = (k / SPARKS) * TAU * 7.3 + random();
    const r = kind === 3 ? 0 : (kind === 2 ? 0.7 : 0.45) + random() * 1.5;
    pos.set([Math.cos(a) * r, Math.sin(a) * r, (random() - 0.5) * 1.2], i * 3);
    info.set([Math.floor(i / SPARKS), kind === 3 ? 4.2 : kind === 2 ? 0.34 + random() * 0.24 : kind === 1 ? 0.3 + random() * 0.5 : 0.09 + random() * 0.12, kind, random()], i * 4);
    tones[kind === 2 ? 1 + 2 * (k % 2) : k % 4].toArray(col, i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("aInfo", new BufferAttribute(info, 4));
  geometry.setAttribute("aCol", new BufferAttribute(col, 3));
  const at = Array.from({ length: BURSTS }, () => new Vector4(0, 0, -20, -100));
  const uniforms = { uTime: { value: 0 }, uPx, uAt: { value: at }, uSpread: { value: kit.reduced ? 0.35 : 1 } };
  const points = new Points(
    geometry,
    new ShaderMaterial({
      ...LIGHT,
      depthTest: false,
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aInfo; attribute vec3 aCol; uniform float uTime, uPx, uSpread; uniform vec4 uAt[${BURSTS}];
        varying vec3 vCol; varying float vKind, vTurn;
        void main(){
          vec4 b = uAt[int(aInfo.x+.5)];
          float s = aInfo.w, dur = aInfo.z>2.5 ? .55 : 1.1+.9*s;
          float t = (uTime-b.w)/dur;
          float on = step(0.,t)*step(t,1.);
          t = clamp(t,0.,1.);
          float out1 = 1.-pow(1.-t,3.2);
          vec3 p = b.xyz+position*out1*uSpread;
          p.y -= t*t*(.35+.5*s)*uSpread;
          p.x += sin(t*5.+s*20.)*.10*t*uSpread;
          vec4 mv = modelViewMatrix*vec4(p,1.);
          float grow = aInfo.z>2.5 ? .4+.6*out1 : smoothstep(0.,.18,t)*(1.-.55*t);
          float tw = aInfo.z>1.5 ? 1. : .55+.45*sin(uTime*(9.+8.*s)+s*50.);
          vKind = aInfo.z; vTurn = (s-.5)*1.1+sin(uTime*1.7+s*9.)*.25;
          vCol = aCol*on*tw*(aInfo.z>2.5 ? .55*pow(1.-t,2.) : smoothstep(1.,.45,t));
          gl_PointSize = on*clamp(aInfo.y*grow*projectionMatrix[1][1]*uPx*.5/-mv.z,1.,240.);
          gl_Position = on>.5 ? projectionMatrix*mv : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vKind, vTurn;
        void main(){
          vec2 p = gl_PointCoord*2.-1.; p.y = -p.y;
          float r = length(p), a;
          if(vKind>2.5) a = pow(max(0.,1.-r),2.5);
          else if(vKind>1.5){
            float c = cos(vTurn), s = sin(vTurn); p = mat2(c,-s,s,c)*p*1.35; p.y += .18; p.x = abs(p.x);
            // Heart distance (Inigo Quilez).
            p.y += .42; vec2 h = p*.86;
            float d = h.y+h.x>1. ? length(h-vec2(.25,.75))-.35355 : sqrt(min(dot(h-vec2(0.,1.),h-vec2(0.,1.)),dot(h-.5*max(h.x+h.y,0.),h-.5*max(h.x+h.y,0.))))*sign(h.x-h.y);
            a = smoothstep(.03,-.05,d)*.75+exp(-max(d,0.)*9.)*.3*smoothstep(1.,.75,r);
          } else if(vKind>.5){
            vec2 q = abs(p);
            a = (exp(-q.x*16.)+exp(-q.y*16.))*pow(max(0.,1.-r),2.)*.8+exp(-r*r*40.);
          } else a = pow(max(0.,1.-r),1.6);
          gl_FragColor = vec4(vCol*a,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 100;
  points.visible = false;
  trackPixels(points, uPx);
  return { points, uniforms, at };
}

const create: BackdropFactory = (kit) => {
  const { reduced } = kit;
  const uPx = { value: 1000 };
  const group = new Group();
  const sky = new Group();
  const nebula = makeNebula(kit);
  const stars = makeStars(kit, uPx);
  const galaxies = makeGalaxies(kit);
  sky.add(nebula.mesh, stars.points, galaxies.mesh);
  const dust = makeDust(kit, uPx);
  const warp = makeWarp(kit);
  const bursts = makeBursts(kit, uPx);
  const meteors = kit.data.meteors && !reduced ? makeMeteors(kit) : null;
  group.add(sky, dust.points, warp.group, bursts.points);
  if (meteors) group.add(meteors.mesh);

  let slow = 0; // time as the far sky sees it: nearly stopped for visitors who want less motion
  let now = 0;
  let dawn = 0; // the nebula fades in once it is painted
  let nextBurst = 0;
  let lastBurst = -100;
  let jumped = false;
  let arrivedAt = -100;
  let camera: Camera | null = null;
  const spot = new Vector3();

  return {
    group,
    update(f) {
      now = f.time;
      slow += f.dt * (reduced ? 0.08 : 1);
      camera = f.camera;

      sky.rotation.y = slow * 0.0025;
      if (nebula.state.faces >= 6) dawn = Math.min(1, dawn + f.dt / 1.2);
      nebula.uniforms.uTime.value = slow;
      nebula.uniforms.uGain.value = 0.82 * smooth(dawn) * (1 - 0.55 * smooth(f.warp, 0.3, 1));
      stars.uniforms.uTime.value = slow;
      stars.uniforms.uGain.value = 1 - 0.7 * smooth(f.warp, 0.3, 1);
      galaxies.uniforms.uTime.value = slow;
      galaxies.uniforms.uGain.value = 0.8 - 0.6 * f.warp;

      dust.uniforms.uTime.value = slow;
      dust.uniforms.uCam.value.copy(group.position);
      dust.uniforms.uGain.value = 1 - 0.8 * smooth(f.warp, 0.2, 0.8);

      if (f.warp > 0.8) jumped = true;
      else if (jumped && f.warp < 0.45) {
        jumped = false;
        arrivedAt = now;
      }
      const ring = clamp((now - arrivedAt) / 1.8);
      warp.ring.value = ring >= 1 ? 0 : 1 - (1 - ring) ** 2.2;
      warp.group.quaternion.copy(f.camera.quaternion);
      warp.uniforms.uWarp.value = f.warp;
      warp.uniforms.uTravel.value += f.dt * (20 + 620 * f.warp * f.warp);
      warp.streaks.visible = warp.tunnel.visible = f.warp > 0.02;
      warp.core.visible = f.warp > 0.02 || (ring > 0 && ring < 1);

      if (meteors) {
        meteors.uniforms.uGain.value = damp(meteors.uniforms.uGain.value, f.warp > 0.3 ? 0 : 1, 6, f.dt);
        meteors.update(now, f.aspect, f.camera.quaternion);
      }
      bursts.uniforms.uTime.value = now;
      bursts.points.visible = now - lastBurst < 2.2;
    },
    burst(x, y) {
      if (!camera) return;
      // Slightly in front of the scenes, at the tapped point; it then travels with the camera.
      const depth = 12;
      const lens = camera.projectionMatrix.elements;
      spot.set((x / lens[0]) * depth, (y / lens[5]) * depth, -depth).applyQuaternion(camera.quaternion);
      bursts.at[nextBurst++ % BURSTS].set(spot.x, spot.y, spot.z, now);
      lastBurst = now;
    },
    dispose: nebula.dispose,
  };
};
export default create;
