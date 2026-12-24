import * as THREE from 'three';
import { startMusic } from './music.js';
import { createWalker } from './walk.js';

const TOUCH = matchMedia('(pointer: coarse)').matches;   // phones and tablets: touch controls, lighter graphics
const NEAR_TREES = TOUCH ? 120 : 220;           // metres: full tree models inside, sprites outside
const FOG_NEAR = 1500, FOG_FAR = 9000;
const SKY = new THREE.Color(0xb4c6d0);           // horizon haze; the fog uses the same colour
const SUN = new THREE.Vector3(), MOON = new THREE.Vector3();
const LIGHT = new THREE.Vector3(0, 1, 0);          // whichever of the two is lighting the scene
const HOUR_SECONDS = 5;                            // real seconds per hour while time is running
const SHADOW = 350, SHADOW_MAP = TOUCH ? 2048 : 4096;             // metres either side of the shadow centre, texels
const $ = id => document.getElementById(id);
const get = async (url, kind) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r[kind]();
};

// fade shadows out at the edge of the shadow map instead of ending in a hard line
{
  const c = THREE.ShaderChunk, a = 'return mix( 1.0, shadow, shadowIntensity );', k = 'shadowmap_pars_fragment';
  if (!c[k].includes(a)) console.warn('shadow fade not applied: three.js shader changed');
  c[k] = c[k].replace(a, `vec2 e = abs( shadowCoord.xy * 2.0 - 1.0 );
    return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( 0.8, 0.98, max( e.x, e.y ) ) ) );`);
}

const makeSky = () => {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { sun: { value: SUN }, moon: { value: MOON }, haze: { value: SKY }, time: { value: 0 }, day: { value: 1 }, dusk: { value: 0 } },
    vertexShader: `varying vec3 dir; void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 dir; uniform vec3 sun, moon, haze; uniform float time, day, dusk;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return v; }
      void main(){
        vec3 d = normalize(dir); float up = max(d.y, 0.), s = max(dot(d, sun), 0.);
        vec3 c = mix(haze, mix(vec3(.004, .008, .022), vec3(.10, .24, .50), day), 1. - exp(-up * 3.2));
        vec2 q = d.xz / (up + .35) * 90.; vec2 cell = floor(q); float star = hash(cell);
        vec2 off = vec2(hash(cell + 7.3), hash(cell + 3.1)) * .6 + .2;
        c += vec3(.8, .88, 1.) * step(.965, star) * smoothstep(.13, .02, length(fract(q) - off)) * (star - .955) * 22. * (1. - smoothstep(0., .3, day)) * smoothstep(.02, .3, up);
        float mo = max(dot(d, moon), 0.);
        c += vec3(.55, .65, .85) * (pow(mo, 60.) * .05 + smoothstep(.99965, .9998, mo) * .9) * (1. - day);
        c += vec3(1., .38, .12) * dusk * pow(s, 5.) * exp(-up * 3.) * .55;
        c += vec3(1., .78, .5) * (pow(s, 8.) * .10 + pow(s, 90.) * .22) * max(day, dusk * .6);
        c += vec3(1., .93, .8) * smoothstep(.99955, .9998, s) * 3.;
        vec2 p = d.xz / (up + .12) * 1.6 + time * vec2(.004, .0015);
        float n = fbm(p), cover = smoothstep(.50, .78, n);
        float lit = clamp(.62 + (n - fbm(p + sun.xz * .22)) * 2.2, 0., 1.);
        vec3 cloud = mix(vec3(.42, .47, .53), vec3(1., .97, .92), lit) + vec3(1., .85, .6) * pow(s, 12.) * .25;
        cloud *= mix(vec3(.022, .028, .045), vec3(1.), day) * mix(vec3(1.), vec3(1.15, .72, .52), dusk);
        c = mix(c, cloud, cover * .9 * smoothstep(.02, .22, d.y));
        gl_FragColor = vec4(mix(haze, c, smoothstep(0., .10, d.y)), 1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder = -1; sky.frustumCulled = false; sky.name = 'sky';
  return sky;
};

async function start() {
  const [S, geo, hbuf] = await Promise.all([
    get('data/scene.json', 'json'), get('data/geo.bin', 'arrayBuffer'), get('data/height.bin', 'arrayBuffer')]);
  const H = new Uint16Array(hbuf), RES = S.res, CELL = S.size / (RES - 1), HS = S.ymax / 65535;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = SKY;
  const sky = makeSky(); scene.add(sky);
  scene.fog = new THREE.Fog(SKY, FOG_NEAR, FOG_FAR);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.5, 12000);
  camera.rotation.order = 'YXZ';
  const hemi = new THREE.HemisphereLight(0xcfe0f2, 0x6b6350, 1.5);
  const sun = new THREE.DirectionalLight(0xffe9c8, 3.4);
  scene.add(hemi, sun, sun.target);
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false;
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: 1, far: 3000 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.25;
  const shades = m => { m.castShadow = m.receiveShadow = true; return m; };

  // ---------- textures and materials ----------
  const manager = new THREE.LoadingManager(), loader = new THREE.TextureLoader(manager);
  const texturesReady = new Promise((ok, bad) => {
    manager.onLoad = ok; manager.onError = u => bad(new Error('Texture failed: ' + u));
  });
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const tex = (file, srgb = true) => {
    const t = loader.load('data/tex/' + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const mats = {};
  for (const [k, m] of Object.entries(S.mats)) {
    const o = { side: THREE.DoubleSide, color: new THREE.Color().setRGB(...m.color, THREE.SRGBColorSpace) };
    if (m.tex) { o.map = tex(m.tex); o.map.repeat.set(m.st[0], m.st[1]); o.map.offset.set(m.st[2], m.st[3]); }
    if (m.cut) o.alphaTest = 0.45;
    if (m.name === 'roadMat') {   // the game's road shader has no texture; draw plain asphalt just above ground
      o.color = new THREE.Color(0x55534e); o.polygonOffset = true; o.polygonOffsetFactor = -4; o.polygonOffsetUnits = -8;
    }
    mats[k] = new THREE.MeshLambertMaterial(o);
  }
  const fallback = new THREE.MeshLambertMaterial({ color: 0x888888, side: THREE.DoubleSide });
  const matList = keys => keys.map(k => mats[k] || fallback);

  // ---------- meshes ----------
  const geos = {};
  const geometry = (k, slots) => {
    const id = k + '|' + slots;
    if (geos[id]) return geos[id];
    const m = S.meshes[k], g = new THREE.BufferGeometry();
    const attr = (off, size) => new THREE.BufferAttribute(new Float32Array(geo, off, m.n * size), size);
    g.setAttribute('position', attr(m.pos, 3));
    if (m.uv !== undefined) g.setAttribute('uv', attr(m.uv, 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(geo, m.idx, m.ni), 1));
    if (m.nrm !== undefined) g.setAttribute('normal', attr(m.nrm, 3)); else g.computeVertexNormals();
    for (const [s, c, i] of m.groups) g.addGroup(s, c, Math.min(i, slots - 1));
    return geos[id] = g;
  };
  for (const o of S.objs) {
    const mesh = new THREE.Mesh(geometry(o.mesh, o.mats.length), matList(o.mats));
    shades(mesh).name = o.name; mesh.matrixAutoUpdate = false; mesh.matrix.fromArray(o.m);
    scene.add(mesh);
  }
  // rocks: instanced, split into 2 km cells so off-screen ones are culled
  for (const r of S.rocks) {
    const all = new Float32Array(geo, r.off, r.count * 16), cells = new Map();
    for (let i = 0; i < r.count; i++) {
      const id = Math.floor(all[i * 16 + 12] / 2000) + ',' + Math.floor(all[i * 16 + 14] / 2000);
      (cells.get(id) || cells.set(id, []).get(id)).push(i);
    }
    for (const list of cells.values()) {
      const im = new THREE.InstancedMesh(geometry(r.mesh, r.mats.length), matList(r.mats), list.length);
      list.forEach((i, n) => im.instanceMatrix.array.set(all.subarray(i * 16, i * 16 + 16), n * 16));
      im.computeBoundingSphere(); shades(im).name = 'rocks'; scene.add(im);
    }
  }

  // ---------- terrain ----------
  const hAt = (r, c) => H[Math.min(RES - 1, Math.max(0, r)) * RES + Math.min(RES - 1, Math.max(0, c))] * HS;
  const ground = (x, z) => {
    const c = (x - S.ox) / CELL, r = (-z - S.oz) / CELL, c0 = Math.floor(c), r0 = Math.floor(r), u = c - c0, v = r - r0;
    if (c < 0 || r < 0 || c > RES - 1 || r > RES - 1) return 0;
    return (hAt(r0, c0) * (1 - u) + hAt(r0, c0 + 1) * u) * (1 - v) + (hAt(r0 + 1, c0) * (1 - u) + hAt(r0 + 1, c0 + 1) * u) * v;
  };
  const splat = tex('splat.png', false); splat.wrapS = splat.wrapT = THREE.ClampToEdgeWrapping;
  const terrainMat = new THREE.MeshLambertMaterial();
  terrainMat.onBeforeCompile = s => {
    s.uniforms.splat = { value: splat };
    for (let i = 0; i < 4; i++) s.uniforms['g' + i] = { value: groundTex[i] };
    s.uniforms.org = { value: new THREE.Vector3(S.ox, S.oz, S.size) };
    s.uniforms.tile = { value: new THREE.Vector4(...S.tiles) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = vec2(position.x, -position.z);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vW; uniform sampler2D splat, g0, g1, g2, g3; uniform vec3 org; uniform vec4 tile;`)
      .replace('#include <map_fragment>', `
      vec2 gp = vW - org.xy; vec3 w = texture2D(splat, gp / org.z).rgb;
      diffuseColor.rgb = texture2D(g0, gp / tile.x).rgb * w.r + texture2D(g1, gp / tile.y).rgb * w.g
        + texture2D(g2, gp / tile.z).rgb * w.b + texture2D(g3, gp / tile.w).rgb * max(0., 1. - w.r - w.g - w.b);`);
  };
  const groundTex = [0, 1, 2, 3].map(i => tex(`ground${i}.jpg`));
  const Q = 128, indexCache = {};
  const terrainIndex = n => {             // n quads per side plus a one-quad skirt that hides LOD cracks
    if (indexCache[n]) return indexCache[n];
    const w = n + 3, a = [];
    for (let r = 0; r < w - 1; r++) for (let c = 0; c < w - 1; c++) {
      const i = r * w + c; a.push(i, i + 1, i + w, i + 1, i + w + 1, i + w);
    }
    return indexCache[n] = new THREE.BufferAttribute(new Uint16Array(a), 1);
  };
  const terrainGeo = (cr, cc, step) => {
    const n = Q / step, w = n + 3, pos = new Float32Array(w * w * 3), nrm = new Float32Array(w * w * 3), v = new THREE.Vector3();
    for (let i = 0, p = 0; i < w; i++) for (let j = 0; j < w; j++, p += 3) {
      const r = cr * Q + Math.min(n, Math.max(0, i - 1)) * step, c = cc * Q + Math.min(n, Math.max(0, j - 1)) * step;
      const skirt = i === 0 || j === 0 || i === w - 1 || j === w - 1;
      pos[p] = S.ox + c * CELL; pos[p + 1] = hAt(r, c) - (skirt ? 12 * step : 0); pos[p + 2] = -(S.oz + r * CELL);
      v.set(hAt(r, c - 1) - hAt(r, c + 1), 2 * CELL, hAt(r + 1, c) - hAt(r - 1, c)).normalize().toArray(nrm, p);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(terrainIndex(n)); g.computeBoundingSphere();
    return g;
  };
  let shadowsDirty = true;
  const chunks = [];
  for (let r = 0; r < (RES - 1) / Q; r++) for (let c = 0; c < (RES - 1) / Q; c++) {
    let top = 0;
    for (let i = 0; i <= Q; i += 2) for (let j = 0; j <= Q; j += 2) top = Math.max(top, hAt(r * Q + i, c * Q + j));
    if (top < S.sea - 5) continue;        // fully under water
    const lod = { 8: terrainGeo(r, c, 8) }, mesh = new THREE.Mesh(lod[8], terrainMat), k = Q * CELL;
    scene.add(shades(mesh));
    chunks.push({ r, c, lod, mesh, x0: S.ox + c * k, x1: S.ox + (c + 1) * k, z0: -(S.oz + (r + 1) * k), z1: -(S.oz + r * k) });
  }
  const updateTerrain = budget => {
    const p = camera.position;
    for (const k of chunks) {
      const d = Math.hypot(Math.max(k.x0 - p.x, 0, p.x - k.x1), Math.max(k.z0 - p.z, 0, p.z - k.z1));
      const step = d < 700 ? 1 : d < 1800 ? 2 : d < 4000 ? 4 : 8;
      if (!k.lod[step]) { if (budget-- <= 0) continue; k.lod[step] = terrainGeo(k.r, k.c, step); }
      if (k.mesh.geometry !== k.lod[step]) { k.mesh.geometry = k.lod[step]; shadowsDirty = true; }
    }
  };
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(50000, 50000), new THREE.MeshLambertMaterial({ color: 0x3d6b7a }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = S.sea; scene.add(sea);

  await texturesReady;

  // ---------- trees ----------
  const T = new Float32Array(geo, S.trees.off, S.trees.count * 6), nearCentre = { value: new THREE.Vector3(1e9, 0, 0) };
  const near = [], cells = new Map(), CS = 250, m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const cellId = (x, z) => Math.floor(x / CS) + ',' + Math.floor(z / CS);
  for (let i = 0; i < S.trees.count; i++) {
    const id = cellId(T[i * 6 + 1], T[i * 6 + 3]);
    (cells.get(id) || cells.set(id, []).get(id)).push(i);
  }
  const spriteScenes = [], plainSun = new THREE.DirectionalLight(), plainHemi = new THREE.HemisphereLight();
  plainSun.position.set(0.62, 0.62, 0.42);
  S.protos.forEach((p, type) => {
    const g = geometry(p.mesh, p.mats.length), list = matList(p.mats);
    g.computeBoundingBox();
    const b = g.boundingBox, half = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z), h = b.max.y;
    const im = new THREE.InstancedMesh(g, list, 4000);
    im.frustumCulled = false; im.count = 0; shades(im).name = 'trees'; scene.add(im); near.push(im);
    // photograph the model once to make its distant sprite
    const rt = new THREE.WebGLRenderTarget(256, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const s2 = new THREE.Scene(), cam = new THREE.OrthographicCamera(-half, half, h, 0, 0.1, half * 4 + 2);
    cam.position.set(0, 0, half * 2 + 1);
    s2.add(new THREE.Mesh(g, list)); spriteScenes.push([s2, cam, rt]);

    const idx = []; for (let i = 0; i < S.trees.count; i++) if (T[i * 6] === type) idx.push(i);
    const data = new Float32Array(idx.length * 4), size = new Float32Array(idx.length);
    idx.forEach((i, n) => { data.set([T[i * 6 + 1], T[i * 6 + 2], T[i * 6 + 3], T[i * 6 + 5]], n * 4); size[n] = T[i * 6 + 4]; });
    const q = new THREE.InstancedBufferGeometry();
    q.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    q.setAttribute('inst', new THREE.InstancedBufferAttribute(data, 4));
    q.setAttribute('wide', new THREE.InstancedBufferAttribute(size, 1));
    const sprites = new THREE.Mesh(q, new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { map: { value: rt.texture }, dim: { value: new THREE.Vector2(half * p.scale[0], h * p.scale[1]) }, nearCentre,
        fogColor: { value: SKY }, fogNear: { value: FOG_NEAR }, fogFar: { value: FOG_FAR } },
      vertexShader: `attribute vec4 inst; attribute float wide; uniform vec2 dim; uniform vec3 nearCentre; varying vec2 vUv; varying float vD;
        void main(){ vUv = vec2(position.x * .5 + .5, position.y);
          vec2 to = normalize(cameraPosition.xz - inst.xz + vec2(1e-4)); vec3 side = vec3(to.y, 0., -to.x);
          vec3 w = inst.xyz + side * position.x * dim.x * wide + vec3(0., position.y * dim.y * inst.w, 0.);
          vec4 mv = viewMatrix * vec4(w, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv;
          if (distance(inst.xz, nearCentre.xz) < ${NEAR_TREES.toFixed(1)}) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 fogColor; uniform float fogNear, fogFar; varying vec2 vUv; varying float vD;
        void main(){ vec4 t = texture2D(map, vUv); if (t.a < .35) discard;
          gl_FragColor = vec4(mix(t.rgb / t.a, fogColor, smoothstep(fogNear, fogFar, vD)), 1.);
          #include <colorspace_fragment>
        }`
    }));
    sprites.frustumCulled = false; sprites.name = 'sprites'; scene.add(sprites);
  });
  const bakeSprites = () => {              // relight the distant tree sprites for the current hour
    plainSun.color.copy(sun.color); plainSun.intensity = sun.intensity * (0.25 + 0.75 * THREE.MathUtils.smoothstep(LIGHT.y, 0.1, 0.55));   // low sun is mostly blocked by hills and other trees
    plainHemi.color.copy(hemi.color); plainHemi.groundColor.copy(hemi.groundColor); plainHemi.intensity = hemi.intensity;
    renderer.setClearColor(0, 0);
    for (const [s2, cam, rt] of spriteScenes) {
      s2.add(plainSun, plainHemi); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(s2, cam);
    }
    renderer.setRenderTarget(null);
  };
  const updateTrees = () => {
    const p = camera.position;
    if (Math.hypot(p.x - nearCentre.value.x, p.z - nearCentre.value.z) < 15) return;
    nearCentre.value.copy(p); near.forEach(n => n.count = 0);
    for (let x = p.x - CS; x <= p.x + CS; x += CS) for (let z = p.z - CS; z <= p.z + CS; z += CS)
      for (const i of cells.get(cellId(x, z)) || []) {
        const o = i * 6, im = near[T[o]], s = S.protos[T[o]].scale;
        if (Math.hypot(T[o + 1] - p.x, T[o + 3] - p.z) >= NEAR_TREES || im.count >= 4000) continue;
        quat.setFromAxisAngle(UP, (i * 2.399963) % 6.283185);
        m4.compose(new THREE.Vector3(T[o + 1], T[o + 2], T[o + 3]), quat, new THREE.Vector3(T[o + 4] * s[0], T[o + 5] * s[1], T[o + 4] * s[2]));
        im.setMatrixAt(im.count++, m4);
      }
    near.forEach(n => n.instanceMatrix.needsUpdate = true); shadowsDirty = true;
  };

  // The shadow map is redrawn only when the view has moved on, and shifts by whole texels so edges do not shimmer.
  const sc = new THREE.Vector3(1e9, 0, 0), aim = new THREE.Vector3(), right = new THREE.Vector3(), upv = new THREE.Vector3();
  const updateShadows = () => {
    camera.getWorldDirection(aim); aim.y = 0;
    if (aim.lengthSq() > 1e-6) aim.normalize();
    aim.multiplyScalar(SHADOW * 0.55).add(camera.position); aim.y = Math.max(ground(aim.x, aim.z), S.sea);
    if (!shadowsDirty && aim.distanceTo(sc) < 25) return;
    if (aim.distanceTo(sc) >= 25) {
      sc.copy(aim);
      const t = 2 * SHADOW / SHADOW_MAP, a = sc.dot(right), b = sc.dot(upv);
      sun.target.position.copy(sc).addScaledVector(right, Math.round(a / t) * t - a).addScaledVector(upv, Math.round(b / t) * t - b);
      sun.position.copy(sun.target.position).addScaledVector(LIGHT, 1500);
    }
    shadowsDirty = false; renderer.shadowMap.needsUpdate = true;
  };

  // ---------- time of day ----------
  const ramp = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b), col = h => new THREE.Color(h);
  const HAZE_DAY = col(0xb4c6d0), HAZE_DUSK = col(0xd9936a), HAZE_NIGHT = col(0x0d1524), SUN_HIGH = col(0xffe9c8), SUN_LOW = col(0xff8a42);
  const MOONLIGHT = col(0x9db8ee), AMB_DAY = col(0xcfe0f2), AMB_NIGHT = col(0x7f9ad0), GROUND_DAY = col(0x6b6350), GROUND_NIGHT = col(0x2a3040);
  let hour = 9, running = false;
  const setHour = h => {
    hour = ((h % 24) + 24) % 24;
    const a = (hour - 6) / 12 * Math.PI, tilt = 0.61;      // rises in the east at 6, due south at 12, sets in the west at 18
    SUN.set(Math.cos(a), Math.sin(a) * Math.cos(tilt), Math.sin(a) * Math.sin(tilt)); MOON.copy(SUN).negate();
    const e = SUN.y, day = ramp(-0.12, 0.25, e), dusk = Math.exp(-((e / 0.17) ** 2));
    SKY.copy(HAZE_NIGHT).lerp(HAZE_DAY, day).lerp(HAZE_DUSK, dusk * 0.6); scene.fog.color.copy(SKY);
    // sun and moon share one light; both are at zero when it swaps over at the horizon
    if (e >= 0) { LIGHT.copy(SUN); sun.color.copy(SUN_LOW).lerp(SUN_HIGH, ramp(0.03, 0.42, e)); sun.intensity = 3.4 * ramp(0, 0.2, e); }
    else { LIGHT.copy(MOON); sun.color.copy(MOONLIGHT); sun.intensity = 1.7 * ramp(0, 0.25, -e); }
    hemi.color.copy(AMB_NIGHT).lerp(AMB_DAY, day); hemi.groundColor.copy(GROUND_NIGHT).lerp(GROUND_DAY, day);
    hemi.intensity = 1.0 + 0.5 * day + 0.45 * dusk;
    sky.material.uniforms.day.value = day; sky.material.uniforms.dusk.value = dusk;
    right.crossVectors(UP, LIGHT).normalize(); upv.crossVectors(LIGHT, right); sc.set(1e9, 0, 0);   // forces a shadow redraw
    bakeSprites();
    const m = Math.floor(hour * 60 + 1e-6);
    $('clock').textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    if (document.activeElement !== $('hour') || running) $('hour').value = hour;
  };
  const setRunning = on => { running = on; $('run').textContent = on ? 'Pause' : 'Play'; };
  $('hour').addEventListener('input', e => { setRunning(false); setHour(+e.target.value % 24); });
  $('hour').addEventListener('change', e => e.target.blur());       // give the keyboard back to the camera
  $('run').addEventListener('click', e => { setRunning(!running); e.target.blur(); });
  setHour(hour);

  // ---------- free cam ----------
  const walker = createWalker({ S, geo, ground, treesNear: (x, z) => {
    const out = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of cells.get(cellId(x + i * 20, z + j * 20)) || [])
      if (Math.hypot(T[t * 6 + 1] - x, T[t * 6 + 3] - z) < 20 && !out.some(o => o.id === t)) out.push({ id: t, bush: /bush/i.test(S.protos[T[t * 6]].name), x: T[t * 6 + 1], y: T[t * 6 + 2], z: T[t * 6 + 3], r: 0.35 * T[t * 6 + 4] });
    return out;
  } });
  let mode = 'fly', playing = false, started = false;      // mode: explore | fly
  let walking = false;
  const keys = new Set(), vel = new THREE.Vector3(), want = new THREE.Vector3();
  let speed = 40, drag = false;
  const canvas = renderer.domElement;
  // [x, z, distance, height] in game coordinates; 1-5 are building sites, 6 is a high view
  const spots = [[5178, -4795, 170, 70], [6370, -4622, 150, 60], [6126, -3617, 150, 60], [6667, -4266, 150, 60], [6757, -3877, 150, 60], [3500, -3000, 3500, 1500]];
  const jump = n => {
    const [x, gz, d, h] = spots[n], z = -gz, y = Math.max(ground(x, z), S.sea);
    camera.position.set(x + d * 0.7, y + h, z + d * 0.7); camera.lookAt(x, y, z); vel.set(0, 0, 0); updateTerrain(1e9);
  };
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape' && playing) return pause();
    if (playing) keys.add(e.code);
    if (playing && e.code === 'KeyF' && !e.repeat && mode === 'explore') { walking = !walking; vel.set(0, 0, 0); if (walking) walker.place(camera.position.x, camera.position.y - 1.65, camera.position.z); }
    const n = playing && !walking && e.code.match(/^Digit([1-6])$/); if (n) jump(n[1] - 1);
    if (e.code === 'KeyH') $('panel').hidden = $('hud').hidden = !$('hud').hidden;
    if (e.code === 'KeyM' && !e.repeat) music?.toggle();
    if (e.code === 'KeyN' && !e.repeat && music?.tracks.length > 1) music.next();
    if (e.code === 'KeyT' && !e.repeat) setRunning(!running);
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') setHour(hour + (e.code === 'BracketLeft' ? -0.25 : 0.25));
    if (e.code === 'Space') e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); drag = false; });
  canvas.addEventListener('mousedown', () => { drag = true; try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* drag still works */ } });
  addEventListener('mouseup', () => drag = false);
  addEventListener('mousemove', e => {
    if (!drag && document.pointerLockElement !== canvas) return;
    camera.rotation.y -= e.movementX * 0.0022;
    camera.rotation.x = Math.max(-1.55, Math.min(1.55, camera.rotation.x - e.movementY * 0.0022));
  });
  addEventListener('wheel', e => speed = Math.min(1000, Math.max(2, speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2))));
  const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize(); jump(0);

  const stick = { x: 0, y: 0 };                           // thumbstick, set by touch.js
  const axis = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
  let last = performance.now(), frames = 0, since = last, fps = 0;
  const step = dt => {
    if (walking) {
      walker.step(dt, axis('KeyW', 'KeyS') + stick.y, axis('KeyD', 'KeyA') + stick.x, camera.rotation.y, keys.has('ShiftLeft'), keys.has('Space'));
      camera.position.copy(walker.pos); camera.position.y += 1.65;
    } else fly(dt);
    if (running && playing) setHour(hour + dt / HOUR_SECONDS);
    updateTerrain(2); updateTrees(); updateShadows();
    sky.position.copy(camera.position); sky.material.uniforms.time.value += dt;
  };
  const fly = dt => {
    want.set(axis('KeyD', 'KeyA') + stick.x, 0, axis('KeyS', 'KeyW') - stick.y).applyQuaternion(camera.quaternion);
    want.y += Math.sign(axis('KeyE', 'KeyQ') + axis('Space', 'KeyC'));
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(speed * (keys.has('ShiftLeft') ? 5 : 1));
    vel.lerp(want, 1 - Math.exp(-dt * 9));
    camera.position.addScaledVector(vel, dt);
    camera.position.y = Math.max(camera.position.y, ground(camera.position.x, camera.position.z) + 1.6, S.sea + 0.8);
  };
  // ---------- menu ----------
  const menu = on => { document.body.classList.toggle('menu', on); $('menu').hidden = !on; };
  const resume = () => { playing = true; keys.clear(); menu(false); canvas.focus?.(); try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* drag to look still works */ } };
  function pause() {
    playing = false; keys.clear(); drag = false; $('resume').hidden = !started; $('message').textContent = started ? 'Paused' : ''; menu(true);
    if (document.pointerLockElement) document.exitPointerLock();
  }
  const begin = m => {
    mode = m; started = true; walking = m !== 'fly'; vel.set(0, 0, 0);
    if (m === 'fly') jump(0);
    else {
      const p = { x: 5304, y: ground(5304, 4795), z: 4795 };      // open ground beside the first building site
      walker.place(p.x, p.y, p.z); camera.rotation.set(0, Math.atan2(p.x - spots[0][0], p.z + spots[0][1]), 0);
      camera.position.set(p.x, p.y + 1.65, p.z); updateTerrain(1e9);
    }
    resume();
  };
  $('explore').addEventListener('click', () => begin('explore'));
  $('fly').addEventListener('click', () => begin('fly'));
  $('resume').addEventListener('click', resume);
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && playing) pause(); });

  const hud = () => {
    const p = camera.position;
    $('hud').textContent = walking ? `${fps} fps   x ${p.x.toFixed(0)}  y ${p.y.toFixed(0)}  z ${(-p.z).toFixed(0)}
WASD walk   Shift run   Space jump   Esc menu   F fly
[ ] change time   T run time   M music   V visitors   H hide all` : `${fps} fps   speed ${Math.round(speed)} m/s   x ${p.x.toFixed(0)}  y ${p.y.toFixed(0)}  z ${(-p.z).toFixed(0)}
WASD move   E/Space up   Q/C down   Shift faster   wheel speed
${mode === 'explore' ? 'F walk' : 'click to look'}   Esc menu   1-5 buildings   6 high view   H hide all
[ ] change time   T run time   M music   V visitors`;
  };
  renderer.setAnimationLoop(now => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    step(playing ? dt : 0); renderer.render(scene, camera);
    if (++frames && now - since > 500) { fps = Math.round(frames * 1000 / (now - since)); frames = 0; since = now; hud(); }
  });
  hud(); $('load').remove(); $('hud').hidden = $('panel').hidden = false;
  const music = await startMusic($);
  menu(true);
  window.freecam = { walker, begin, pause, resume, keys, stick, state: () => ({ mode, playing, walking }), music, setHour, setRunning, step, sun, sky, THREE, scene, camera, renderer, ground, jump, near, chunks, S };   // console access
  if (TOUCH) (await import('./touch.js')).startTouch(window.freecam);
}
start().catch(e => { console.error(e); $('load').textContent = 'Could not load the island.\n' + e.message; });
