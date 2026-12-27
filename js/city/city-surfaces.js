import { THREE } from '../core/libs.js';
import { getQuality } from '../core/quality.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';

/**
 * Surfaces partagées : lumière des lampadaires et des vitrines (carte surfaces.png), eau de la Loyre et de l'Erde,
 * brins d'herbe autour du joueur, teinte des toits. Tout est calculé par les shaders, sans lumière supplémentaire.
 */
const HALF = 1400, _s = { map: { value: null }, on: { value: 0 }, lamp: { value: 0 }, mnt: { value: null }, time: { value: 0 }, rain: { value: 0 }, day: { value: 1 }, gold: { value: 0 }, cam: { value: new THREE.Vector2() }, lawn: null, grass: null };
export const surfaceUniforms = { uSurf: _s.map, uSurfOn: _s.on, uLampK: _s.lamp };
/** À insérer dans un shader de sol ou de mur : lumière reçue en `p` (xz monde). */
export const LAMP_GLSL = `uniform sampler2D uSurf; uniform float uSurfOn, uLampK;
    vec3 lampLight(vec2 p){ if (uSurfOn < 0.5 || uLampK < 0.01) return vec3(0.0); vec3 s = texture2D(uSurf, p / 2800.0 + 0.5).rgb; return (vec3(1.0, 0.58, 0.25) * s.r * 2.3 + vec3(1.0, 0.76, 0.48) * s.g * 1.7) * uLampK; }`;
export const surfacesReady = () => _s.on.value > 0.5;
/** Pelouse peinte dans le sol (trottoirs et terrain), au même niveau et sans raccord. */
export const LAWN_GLSL = `float lawnMask(vec2 p, float n){ return uSurfOn < 0.5 ? 0.0 : smoothstep(0.46, 0.54, texture2D(uSurf, p / 2800.0 + 0.5).b + (n - 0.5) * 0.16); }`;
export const mntUniform = { uMnt: _s.mnt };
export const MNT_GLSL = 'uniform sampler2D uMnt; float landY(vec2 p){ return max(0.12, texture2D(uMnt, ((p + 1400.0) / 50.0 + 0.5) / 57.0).r + 0.08); }';

export function loadSurfaces(root, mnt) {
    const n = mnt.n, d = new Uint16Array(n * n); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(mnt.heightsDm[i] * 0.1);
    const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; _s.mnt.value = t;
    new THREE.ImageLoader().load('./assets/nantes/surfaces.png', (img) => {
        const m = new THREE.Texture(img); m.flipY = false; m.generateMipmaps = false; m.minFilter = m.magFilter = THREE.LinearFilter; m.needsUpdate = true; _s.map.value = m; _s.on.value = 1;
        const c = document.createElement('canvas'), k = 350; c.width = c.height = k; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, k, k); const px = g.getImageData(0, 0, k, k).data; _s.lawn = new Uint8Array(k * k); for (let i = 0; i < k * k; i++) _s.lawn[i] = px[i * 4 + 2];
        buildGrass(root);
    }, undefined, () => console.warn('[Surfaces] carte indisponible : lumière et herbe simplifiées'));
}

// --- Herbe : touffes de cinq brins, répétées autour de la caméra et gardées seulement sur les pelouses ------------------
const FIELD = 34, TUFTS = 16000;
function buildGrass(root) {
    const p = [], u = [], r = (a) => { const v = Math.sin(a * 91.7) * 43758.5; return v - Math.floor(v); };
    for (let b = 0; b < 5; b++) { const a = r(b + 1) * 6.283, ox = (r(b + 7) - 0.5) * 0.17, oz = (r(b + 13) - 0.5) * 0.17, h = 0.55 + r(b + 19) * 0.45, w = 0.012, dx = Math.cos(a), dz = Math.sin(a), lean = (r(b + 29) - 0.5) * 0.7; p.push(ox - dx * w, 0, oz - dz * w, ox + dx * w, 0, oz + dz * w, ox - dz * lean * 0.10, h * 0.118, oz + dx * lean * 0.10); u.push(0, b, 0, b, 1, b); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(u, 2));
    const o = new Float32Array(TUFTS * 3); for (let i = 0; i < TUFTS; i++) { o[i * 3] = r(i * 1.37 + 0.3) * FIELD; o[i * 3 + 1] = r(i * 2.11 + 5.1) * FIELD; o[i * 3 + 2] = r(i * 3.7 + 9.4); } g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 3)); g.instanceCount = TUFTS;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, surfaceUniforms, mntUniform, { uCamG: _s.cam, uTimeG: _s.time });
        s.vertexShader = `attribute vec2 aB; attribute vec3 aO; varying float vTip; varying vec2 vGp; varying float vRnd; uniform vec2 uCamG; uniform float uTimeG; uniform sampler2D uSurf; ${MNT_GLSL}\n` + s.vertexShader.replace('#include <begin_vertex>', `
            float F = ${FIELD.toFixed(1)}; vec2 gp = uCamG + mod(aO.xy - uCamG, F) - F * 0.5; float dist = length(gp - uCamG), keep = step(0.62, texture2D(uSurf, gp / 2800.0 + 0.5).b) * (1.0 - smoothstep(F * 0.30, F * 0.5, dist + aO.z * 4.0));
            float ca = cos(aO.z * 6.283), sa = sin(aO.z * 6.283); vec3 q = position * (0.75 + 0.6 * fract(aO.z * 7.0)) * keep; q.xz = mat2(ca, sa, -sa, ca) * q.xz; q.xz += aB.x * keep * vec2(sin(uTimeG * 1.7 + gp.x * 0.35 + gp.y * 0.2), cos(uTimeG * 1.3 + gp.y * 0.4)) * 0.014;
            vec3 transformed = vec3(gp.x, landY(gp) + 0.005, gp.y) + q; vTip = aB.x; vGp = gp; vRnd = fract(aO.z * 13.0 + aB.y * 0.37);`);
        s.fragmentShader = `varying float vTip; varying vec2 vGp; varying float vRnd; ${LAMP_GLSL}\n` + s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vec3(0.032, 0.060, 0.014), mix(vec3(0.120, 0.190, 0.048), vec3(0.230, 0.225, 0.092), vRnd * vRnd), vTip);')
            .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * lampLight(vGp);');
    };
    m.customProgramCacheKey = () => 'grass-blades'; setupMaterialForCsm(m);
    const mesh = _s.grass = new THREE.Mesh(g, m); mesh.name = 'Herbe'; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.visible = false; mesh.userData.dynamic = true; root.add(mesh);
}
function lawnNear(x, z) { if (!_s.lawn) return false; const k = 350, i = Math.floor((x + HALF) / 8), j = Math.floor((z + HALF) / 8); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const X = i + a, Z = j + b; if (X >= 0 && Z >= 0 && X < k && Z < k && _s.lawn[Z * k + X] > 90) return true; } return false; }

// --- Eau ---------------------------------------------------------------------------------------------------------
export function makeWaterMaterial(shore = {}) {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.07, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, surfaceUniforms, shore, { uT: _s.time, uR: _s.rain, uDay: _s.day, uGold: _s.gold });
        s.vertexShader = 'varying vec3 vWw;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = `varying vec3 vWw; uniform float uT, uR, uDay, uGold; uniform sampler2D uWaterMap; uniform float uWaterOn; ${LAMP_GLSL} vec3 gWN; float gGust, gShore;
            float wh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
            vec3 wn(vec2 p){ vec2 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6.0-15.0)+10.0), du = 30.0*f*f*(f*(f-2.0)+1.0); float a = wh(i), b = wh(i+vec2(1,0)), c = wh(i+vec2(0,1)), d = wh(i+vec2(1,1)), k = a-b-c+d; return vec3(a+(b-a)*u.x+(c-a)*u.y+k*u.x*u.y, du*(vec2(b-a, c-a)+k*u.yx)); }
            vec2 slope(vec2 p){ float px = length(fwidth(p)); vec2 g = vec2(0.0); mat2 R = mat2(0.80, -0.60, 0.60, 0.80); vec2 q = p; float gust = 0.45 + 0.9 * wn(p * 0.013 + uT * 0.02).x;
                g += wn(q * 0.16 + vec2(uT * 0.22, uT * 0.05)).yz * 0.022; q = R * q; g += wn(q * 0.55 - vec2(uT * 0.40, uT * 0.11)).yz * 0.036 * gust * (1.0 - smoothstep(0.7, 2.0, px)); q = R * q; g += wn(q * 1.7 + vec2(uT * 0.75, -uT * 0.30)).yz * 0.040 * gust * (1.0 - smoothstep(0.22, 0.65, px)); q = R * q; g += wn(q * 5.2 - vec2(uT * 1.1, uT * 0.6)).yz * (0.022 + 0.09 * uR) * (1.0 - smoothstep(0.06, 0.20, px)); return g; }
            ` + s.fragmentShader.replace('#include <color_fragment>', `
            { vec2 p = vWw.xz; float loire = smoothstep(120.0, 240.0, p.y + max(0.0, p.x - 900.0) * 0.35), bank = wn(p * 0.035).x; diffuseColor.rgb = mix(vec3(0.014, 0.026, 0.018), vec3(0.070, 0.058, 0.036), loire) * mix(0.75, 1.2, bank); vec2 g = slope(p);
              // risées : plaques d'eau froissées par le vent, étirées dans le sens du courant
              gGust = smoothstep(0.46, 0.68, wn(vec2(p.x * 0.010 - uT * 0.035, p.y * 0.050)).x * 0.65 + wn(p * 0.045 + vec2(uT * 0.05, 0.0)).x * 0.35);
              vec2 chop = wn(vec2(p.x * 0.55 - uT * 0.9, p.y * 1.25)).yz; g += chop * (0.018 + 0.075 * gGust) * (1.0 - smoothstep(0.5, 2.2, length(fwidth(p))));
              g += wn(vec2(p.x * 0.07 - uT * 0.25, p.y * 0.22)).yz * 0.030 * gGust;
              gShore = uWaterOn > 0.5 ? (texture2D(uWaterMap, p / 2800.0 + 0.5).r * 2.0 - 1.0) * 12.0 : 12.0;
              // écume et débris au pied des quais, clapot qui lèche la pierre
              float lap = smoothstep(0.9, 0.0, gShore - 0.25 * sin(uT * 1.7 + p.x * 0.9 + p.y * 0.7)) * smoothstep(0.35, 0.75, wn(p * 1.9 + uT * 0.4).x);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.30, 0.26), lap * 0.75);
              gWN = normalize(vec3(-g.x, 1.0, -g.y)); }`)
            .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gWN, 0.0)).xyz);')
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(0.040 + 0.10 * smoothstep(0.1, 1.4, length(fwidth(vWw.xz))) + 0.10 * uR + 0.17 * gGust, 0.04, 0.45);')
            .replace('#include <opaque_fragment>', `
            { // reflet des rives : quais, arbres et immeubles, puis traînées des lampadaires la nuit
              vec3 V = normalize(cameraPosition - vWw), R = reflect(-V, gWN); float F = 0.02 + 0.98 * pow(1.0 - max(dot(V, gWN), 0.0), 5.0); outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.72, 0.76, 0.80), 0.8); outgoingLight *= mix(1.0, 0.62, gGust) * mix(0.55, 1.0, smoothstep(0.2, 7.0, gShore)); float el = R.y / max(length(R.xz), 0.05); vec2 dir = normalize(R.xz + 1e-4); float az = atan(dir.y, dir.x), town = 0.045 + 0.075 * wn(vec2(az * 26.0, 3.0)).x + 0.03 * wn(vec2(az * 90.0, 9.0)).x, band = 1.0 - smoothstep(town * 0.7, town * 1.25, el);
              vec3 bk = mix(vec3(0.10, 0.12, 0.075), vec3(0.42, 0.40, 0.36), step(0.45, wn(vec2(az * 40.0, 1.0)).x)) * (0.75 * uDay + vec3(0.75, 0.5, 0.36) * 0.6 * uGold + 0.035); outgoingLight = mix(outgoingLight, outgoingLight * 0.35 + bk * F, band * 0.85);
              if (uLampK > 0.01) { vec3 st = vec3(0.0); for (int i = 1; i <= 6; i++) { float d = float(i * i) * 2.6 + 3.0; st += lampLight(vWw.xz + dir * d) * exp(-d * 0.012); } outgoingLight += st * (0.05 + F) * 0.40 * smoothstep(0.0, 0.06, el + 0.03); } }
            #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'nantes-water'; return m;
}

/** Toits : gris d'ardoise, zinc et mousse, qui varient d'un immeuble à l'autre. */
export function varyRoofs(mat, key, tint = [1, 1, 1]) {
    mat.onBeforeCompile = (s) => {
        s.vertexShader = 'varying vec3 vRw;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vRw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = `varying vec3 vRw; float rh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); } float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(rh(i), rh(i+vec2(1,0)), f.x), mix(rh(i+vec2(0,1)), rh(i+vec2(1,1)), f.x), f.y); }\n` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
            { vec2 p = vRw.xz; float b = rn(p * 0.045 + 3.0), a = rn(p * 0.12), moss = smoothstep(0.62, 0.85, rn(p * 0.35 + 20.0)) * 0.5; float l = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); vec3 c = mix(diffuseColor.rgb, vec3(l), 0.55) * vec3(${tint.map((v) => v.toFixed(2)).join(', ')}); c *= mix(0.72, 1.55, b) * mix(0.90, 1.10, a); c = mix(c, c * vec3(1.18, 1.02, 0.84), smoothstep(0.55, 0.8, b)); c = mix(c, vec3(l) * vec3(0.95, 1.0, 0.62), moss * 0.5); diffuseColor.rgb = c; }`);
    };
    mat.customProgramCacheKey = () => `roof-${key}`; return mat;
}

export function updateSurfaces(cam, hour, tSec, rain) {
    const w = getDayWeights(hour); _s.time.value = tSec; _s.rain.value = rain; _s.day.value = w.day; _s.gold.value = w.golden; _s.lamp.value = Math.min(1, w.night + w.golden * 0.30); _s.cam.value.set(cam.x, cam.z);
    if (_s.grass) { const q = getQuality(); _s.grass.visible = q.pipeline && lawnNear(cam.x, cam.z); if (_s.grass.visible) _s.grass.geometry.instanceCount = Math.round(TUFTS * Math.min(1, q.dist)); }
}
