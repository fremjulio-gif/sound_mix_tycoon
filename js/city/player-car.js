import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Coupé 42e du joueur : coupé 2+2 de 4,6 m, gris nardo, modèle inventé et sans marque.
 * Carrosserie et pavillon lissés par sections ; optiques, joints, calandre et vitrages dessinés au pixel.
 * Repère : +Z = avant, y = 0 au sol. Utilisé en ville et dans le teaser.
 */
const FRONT = 1.42, REAR = -1.40, R = 0.348, ARCH = 0.392, SILL = 0.175;
/** Interpolation d'Hermite : pas de marches entre deux cotes. */
export function curve(K, z) {
    const n = K.length - 1; if (z <= K[0][0]) return K[0][1]; if (z >= K[n][0]) return K[n][1]; let i = 1; while (K[i][0] < z) i++;
    const d = (k) => (K[k + 1][1] - K[k][1]) / (K[k + 1][0] - K[k][0]), m = (k) => { if (k === 0) return d(0); if (k === n) return d(n - 1); const a = d(k - 1), b = d(k); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
    const h = K[i][0] - K[i - 1][0], t = (z - K[i - 1][0]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * K[i - 1][1] + (t3 - 2 * t2 + t) * h * m(i - 1) + (3 * t2 - 2 * t3) * K[i][1] + (t3 - t2) * h * m(i);
}
const WIDTH = [[-2.29, 0.70], [-2.25, 0.79], [-2.12, 0.865], [-1.85, 0.915], [-1.4, 0.935], [-0.5, 0.905], [0.5, 0.90], [1.42, 0.925], [1.85, 0.905], [2.06, 0.85], [2.19, 0.76], [2.26, 0.66], [2.30, 0.55]];
const BELT = [[-2.29, 0.74], [-2.24, 0.875], [-2.12, 0.935], [-1.5, 0.935], [-0.6, 0.885], [0.5, 0.86], [1.42, 0.815], [1.9, 0.745], [2.14, 0.68], [2.24, 0.61], [2.30, 0.50]];
const DECK = [[-2.29, 0.76], [-2.24, 0.90], [-2.15, 0.985], [-1.95, 0.985], [-1.6, 0.985], [-0.8, 0.95], [0.7, 0.92], [1.05, 0.915], [1.5, 0.865], [1.95, 0.78], [2.16, 0.71], [2.25, 0.635], [2.30, 0.515]];
const LOW = [[-2.29, 0.33], [-2.15, 0.25], [-1.9, 0.19], [-1.6, SILL], [1.9, SILL], [2.2, 0.165], [2.30, 0.20]];
const ROOF = [[-1.86, 0.955], [-1.55, 1.075], [-1.15, 1.235], [-0.7, 1.338], [-0.3, 1.368], [0.0, 1.352], [0.22, 1.300], [0.55, 1.140], [0.85, 0.990], [1.04, 0.90]];
const RAIL = [[-1.86, 0.70], [-1.2, 0.60], [-0.5, 0.555], [0.0, 0.56], [0.5, 0.63], [1.04, 0.74]];

/** Coque par demi-sections [x, y, a, b] ; a et b vont au shader. */
export function loft(sections, part) {
    const p = [], q = [], ix = [], n = sections[0][1].length, ring = 2 * n - 1;
    for (const [z, P] of sections) { for (let i = 0; i < ring; i++) { const s = i < n ? 1 : -1, v = P[i < n ? i : ring - 1 - i]; p.push(v[0] * s, v[1], z + (v[4] || 0)); q.push(part, v[2] || 0, v[3] || 0); } }
    for (let s = 0; s < sections.length - 1; s++) for (let i = 0; i < ring - 1; i++) { const a = s * ring + i, c = a + ring; ix.push(a, a + 1, c, a + 1, c + 1, c); }
    for (const [s, end] of [[0, 0], [sections.length - 1, 1]]) { const o = p.length / 3; let y = 0; for (let i = 0; i < ring; i++) { const k = (s * ring + i) * 3; p.push(p[k], p[k + 1], p[k + 2]); q.push(part, q[k + 1], q[k + 2]); y += p[k + 1] / ring; } p.push(0, y, sections[s][0]); q.push(part, 0, 0); for (let i = 0; i < ring - 1; i++) end ? ix.push(o + ring, o + i, o + i + 1) : ix.push(o + ring, o + i + 1, o + i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

function bodyGeometry() {
    const Z = []; for (let i = 0; i <= 120; i++) Z.push(-2.29 + 4.59 * i / 120); for (const c of [FRONT, REAR]) { for (let a = 0; a <= 24; a++) Z.push(c - ARCH * Math.cos(a / 24 * Math.PI)); Z.push(c - ARCH - 0.002, c + ARCH + 0.002); } for (const e of [-2.28, -2.265, -2.2, 2.285, 2.27, 2.22, 2.17]) Z.push(e); Z.sort((a, b) => a - b);
    return loft(Z.filter((z, i) => !i || z - Z[i - 1] > 5e-4).map((z) => {
        const w = curve(WIDTH, z), s = curve(BELT, z), c = curve(DECK, z), sill = curve(LOW, z); let low = sill, fl = 0;
        for (const a of [FRONT, REAR]) { const d = Math.abs(z - a); if (d <= ARCH + 1e-6) low = Math.max(low, R + Math.sqrt(Math.max(0, ARCH * ARCH - d * d))); const k = Math.max(0, 1 - d / 0.66); fl = Math.max(fl, k * k * (3 - 2 * k)); }
        const f = fl * 0.034, H = s - sill, y = (t, m) => Math.max(sill + H * t, low + m), nip = 1 - fl; // creux des portes, ligne de caisse, hanches
        return [z, [[0, low], [w * 0.78, low], [w - 0.035 + f, low + 0.002], [w - 0.012 + f, low + 0.014], [w - 0.016 * nip + f, y(0.14, 0.03)], [w - 0.040 * nip + f, y(0.34, 0.045)], [w - 0.030 * nip + f, y(0.52, 0.06)], [w - 0.004 + f, y(0.665, 0.075)], [w + f * 0.9, y(0.70, 0.085)], [w - 0.012 + f * 0.8, y(0.76, 0.095)], [w - 0.030 + f * 0.6, y(0.87, 0.11)], [w - 0.052 + f * 0.4, s - 0.018], [w - 0.082, s], [w - 0.13, s + (c - s) * 0.22], [w * 0.74, s + (c - s) * 0.60], [w * 0.50, s + (c - s) * 0.90], [w * 0.25, c], [0, c + 0.004]]];
    }), 0);
}
/** Pavillon : a = hauteur au-dessus de la ceinture ou distance au bord du toit, b = hauteur sous l'arête (< 0 : dessus). */
function cabinGeometry() {
    const S = []; for (let i = 0; i <= 90; i++) { const z = -1.86 + 2.90 * i / 90, b = curve(BELT, z) - 0.03, t = Math.max(curve(ROOF, z), b + 0.012), r = Math.max(b + 0.006, t - 0.052 * Math.min(1, (t - b) / 0.3)), wb = Math.min(curve(WIDTH, z) - 0.115, 0.80), wr = Math.min(wb - 0.01, curve(RAIL, z));
        const bend = (x) => (z > 0 ? -0.26 * Math.min(1, z / 0.9) : 0.20 * Math.min(1, Math.max(0, -z - 0.5) / 1.1)) * (x / 0.8) ** 2, P = [[0, b, 0, 9]]; for (let k = 0; k <= 7; k++) { const u = k / 7, x = wb + (wr - wb) * (u * 0.82 + u * u * 0.18), y = b + (r - b) * u; P.push([x, y, y - b, r - y, bend(x)]); } for (const [k, h] of [[0.955, 0.42], [0.88, 0.70], [0.7, 0.90], [0.42, 1.0], [0, 1.05]]) P.push([wr * k, r + (t - r) * h, wr * (1 - k), -1, bend(wr * k)]); S.push([z, P]); }
    return loft(S, 1);
}

const MAX_HITS = 6;
const U = { uNight: { value: 0 }, uBrake: { value: 0 }, uHit: { value: Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, 0)) }, uFade: { value: 1 } };
let _hitSlot = 0, _hitAge = 0;
/** Bosse et éraflures à un point de la carrosserie (repère de la voiture) ; force de 0 à 1. Elles s'effacent après un moment. */
export function addCarDamage(x, y, z, force) {
    if (force < 0.05) return;
    let v = U.uHit.value.find((h) => h.w > 0 && Math.hypot(h.x - x, h.y - y, h.z - z) < 0.45);
    if (v) v.w = Math.min(1, v.w + force * 0.6); else { v = U.uHit.value[_hitSlot++ % MAX_HITS]; v.set(x, y, z, Math.min(1, force)); }
    _hitAge = 0; U.uFade.value = 1;
}
export function tickCarDamage(dt) {
    if (!U.uHit.value.some((h) => h.w > 0)) return;
    _hitAge += dt;
    if (_hitAge > 40) U.uFade.value = Math.max(0, 1 - (_hitAge - 40) / 12);
    if (_hitAge > 52) clearCarDamage();
}
export function clearCarDamage() { for (const h of U.uHit.value) h.set(0, 0, 0, 0); U.uFade.value = 1; _hitAge = 0; }
export const carDamageCount = () => U.uHit.value.filter((h) => h.w > 0).length;
/** Enfoncement de la tôle, partagé entre la peinture et son ombre portée. */
const DENT = (normal) => `for (int i = 0; i < ${MAX_HITS}; i++) { if (uHit[i].w <= 0.0) continue;
    float k = uHit[i].w * uFade * smoothstep(0.50, 0.04, distance(position, uHit[i].xyz)); vDmg = max(vDmg, k);
    transformed -= ${normal} * k * (0.038 + 0.008 * sin(position.x * 13.0 + position.z * 11.0) * sin(position.y * 15.0)); }`;
/** Sans cela, la zone enfoncée tomberait dans l'ombre de la carrosserie intacte et paraîtrait brûlée. */
function dentDepth() {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = (s) => {
        s.uniforms.uHit = U.uHit; s.uniforms.uFade = U.uFade;
        s.vertexShader = `uniform vec4 uHit[${MAX_HITS}]; uniform float uFade;\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n float vDmg = 0.0; ${DENT('normal')}`);
    };
    m.customProgramCacheKey = () => 'coupe-42e-ombre'; return m;
}
function paint() {
    const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.035 });
    m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, U);
        s.vertexShader = `attribute vec3 aQ; varying vec3 vQ; varying vec3 vP; varying vec3 vN0; uniform vec4 uHit[${MAX_HITS}]; uniform float uFade; varying float vDmg;\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
            vQ = aQ; vP = position; vN0 = normal; vDmg = 0.0;
            ${DENT('normal')}`);
        s.fragmentShader = `varying vec3 vQ; varying vec3 vP; varying vec3 vN0; uniform float uNight, uBrake; varying float vDmg; float gRo, gMe, gCl; vec3 gEm;
            float rr(vec2 p, vec2 c, vec2 h, float r){ vec2 d = abs(p - c) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
            float ed(float d){ float w = max(fwidth(d), 0.0006); return 1.0 - smoothstep(-w, w, d); }
            float ln(float d, float h){ float w = max(fwidth(d), 0.0006); return (1.0 - smoothstep(h, h + w * 1.5, abs(d))) * min(1.0, h * 2.0 / w + 0.35); }
            float dh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
            float dn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dh(i), dh(i + vec2(1.0, 0.0)), f.x), mix(dh(i + vec2(0.0, 1.0)), dh(i + vec2(1.0, 1.0)), f.x), f.y); }
            ` + s.fragmentShader.replace('#include <color_fragment>', `
            { vec3 body = vec3(0.098, 0.103, 0.107), blk = vec3(0.010), c = body; gRo = 0.42; gMe = 0.0; gCl = 1.0; gEm = vec3(0.0); float ax = abs(vP.x), y = vP.y, z = vP.z;
              if (vQ.x < 0.5) {
                  float fr = step(1.62, z), re = step(z, -1.70), side = step(0.55, abs(vN0.x)), top = step(0.6, vN0.y);
                  // joints : portes, capot, malle, trappe
                  float door = min(abs(z - 0.70 + 0.10 * smoothstep(0.55, 0.2, y)), abs(z + 0.66 + (y - 0.55) * 0.12)); float yb = 0.235; float seam = ln(door, 0.0022) * step(yb, y); seam = max(seam, ln(y - yb, 0.0022) * step(-0.68, z) * step(z, 0.66));
                  seam = max(seam, ln(rr(vec2(z, y), vec2(-1.36, 0.80), vec2(0.072, 0.062), 0.03), 0.0018) * step(0.0, -vP.x)) * side; float hood = ln(ax - mix(0.70, 0.60, smoothstep(1.1, 2.1, z)), 0.0022) * step(1.0, z) * step(z, 2.13) + ln(z - 2.13 + ax * ax * 0.16, 0.0024) * step(ax, 0.60); seam = max(seam, hood * step(0.3, vN0.y));
                  seam = max(seam, (ln(ax - 0.66, 0.0022) * step(z, -1.80) * step(-2.21, z)) * top); seam = max(seam, ln(y - 0.60, 0.0024) * re * step(ax, 0.60) * (1.0 - side) * step(vN0.y, 0.5)); c *= 1.0 - 0.88 * seam;
                  float cr = ed(abs(ax - mix(0.40, 0.30, smoothstep(1.0, 2.2, z))) - 0.004) * step(1.1, z) * top; c *= 1.0 + 0.05 * cr;
                  float under = max(step(y, 0.215), step(vN0.y, -0.75)); c = mix(c, blk, under); gCl *= 1.0 - under; gRo = mix(gRo, 0.75, under);
                  if (fr > 0.5 && vN0.y < 0.85) { vec2 q = vec2(ax, y);
                      // calandre basse à lames, prises latérales, fin bandeau supérieur
                      float g1 = ed(rr(q, vec2(0.0, 0.335 ), vec2(0.40 + (0.335 - y) * 0.35, 0.088), 0.035)), g2 = ed(rr(vec2(ax - (y - 0.36) * 0.35, y), vec2(0.655, 0.345), vec2(0.105, 0.085), 0.03)), g3 = ed(rr(q, vec2(0.0, 0.575 - ax * 0.02), vec2(0.40, 0.026), 0.02)); float g = max(max(g1, g2), g3), sl = smoothstep(0.25, 0.42, abs(fract(y * 34.0) - 0.5)); c = mix(c, blk * (0.5 + 2.6 * sl), g); gRo = mix(gRo, 0.5, g); gCl *= 1.0 - g;
                      // optiques effilées : fond sombre, deux modules, signature de jour
                      vec2 h = vec2(ax, y - (ax - 0.62) * 0.20); float L = ed(rr(h, vec2(0.655, 0.590), vec2(0.215, 0.046), 0.026)); vec3 lens = vec3(0.018, 0.020, 0.023) + 0.05 * step(0.6, fract(ax * 60.0)) * step(h.y, 0.575); float m1 = length((h - vec2(0.60, 0.588)) * vec2(1.0, 1.0)), m2 = length(h - vec2(0.725, 0.590)); float mod1 = min(m1, m2), ringm = ln(mod1 - 0.034, 0.0035), bulb = ed(mod1 - 0.026);
                      float drl = max(ln(rr(h, vec2(0.655, 0.590), vec2(0.198, 0.034), 0.02), 0.0035) * step(h.y, 0.592 + (ax - 0.80) * 1.2), ln(h.y - 0.6225, 0.003) * step(0.47, ax) * step(ax, 0.84)); lens = mix(lens, vec3(0.30), ringm); lens = mix(lens, vec3(0.45, 0.50, 0.55), bulb * 0.7); c = mix(c, lens, L); gRo = mix(gRo, 0.06, L); gEm += L * (vec3(0.92, 0.97, 1.0) * drl * (1.5 + 3.0 * uNight) + vec3(0.95, 0.97, 1.0) * bulb * (0.10 + 8.0 * uNight));
                  }
                  if (re > 0.5 && vN0.y < 0.6) { vec2 q = vec2(ax, y - (ax - 0.5) * 0.03);
                      // feux en L reliés par un jonc, diffuseur noir
                      float T = ed(rr(q, vec2(0.625, 0.780), vec2(0.235, 0.052), 0.022)); vec3 t = vec3(0.075, 0.003, 0.004); float led = max(ln(rr(q, vec2(0.63, 0.780), vec2(0.205, 0.032), 0.02), 0.006), ed(rr(q, vec2(0.60, 0.780), vec2(0.13, 0.007), 0.004))); float bar = ed(abs(q.y - 0.782) - 0.0045) * step(ax, 0.40); c = mix(c, t, T); c = mix(c, vec3(0.02, 0.002, 0.002), bar); gRo = mix(gRo, 0.10, T); gEm += vec3(1.0, 0.018, 0.012) * (T * led * (0.55 + 1.6 * uNight + 4.5 * uBrake) + T * 0.05 * (uNight + 3.0 * uBrake) + bar * (0.35 + 1.3 * uNight + 2.0 * uBrake));
                      float dif = ed(rr(vec2(ax + (y - 0.30) * 0.25, y), vec2(0.0, 0.29), vec2(0.66, 0.095), 0.03)); float fin = smoothstep(0.42, 0.46, abs(fract(ax * 6.5) - 0.5)); c = mix(c, blk * (1.0 + 2.0 * fin), dif); gCl *= 1.0 - dif; gRo = mix(gRo, 0.6, dif); float rf = ed(rr(q, vec2(0.70, 0.46), vec2(0.10, 0.012), 0.008)); c = mix(c, vec3(0.16, 0.006, 0.006), rf);
                  }
                  if (side > 0.5) { float ind = ed(rr(vec2(z, y), vec2(1.905, 0.50), vec2(0.045, 0.007), 0.005)); c = mix(c, vec3(0.28, 0.10, 0.01), ind); }
              } else {
                  vec3 gl = vec3(0.006, 0.008, 0.010); float w = 0.0, frame = 0.0;
                  if (vQ.z >= 0.0) { // côtés : vitre sans montant avant marqué, custode, montant central noir
                      float a = vQ.y, b = vQ.z, lim = min(min(a - 0.040, b - 0.030), min(z + 1.24 - a * 1.05, 9.0)); w = ed(-lim); frame = ed(-lim - 0.014); float bp = ed(abs(z + 0.46 - a * 0.10) - 0.026); gRo = mix(gRo, 0.30, frame); c = mix(c, blk, frame); c = mix(c, gl, w * (1.0 - bp)); gRo = mix(gRo, 0.035, w * (1.0 - bp)); if (z > 0.80) { c = blk; }
                  } else { float e = vQ.y, zz = z; float ws = step(0.10, zz), rw = step(zz, -0.80); float lim = ws > 0.5 ? min(e - 0.030, zz - 0.10 ) : (rw > 0.5 ? min(e - 0.055, -0.80 - zz) : -1.0); w = ed(-lim); if (rw > 0.5) w *= step(-1.80, zz); float frit = w * (1.0 - ed(-lim + 0.035)); c = mix(c, gl, w); c = mix(c, blk, frit); gRo = mix(gRo, 0.035, w); if (rw > 0.5) c += w * 0.012 * ln(fract(zz * 28.0) - 0.5, 0.05); c *= 1.0 - 0.6 * ln(e - 0.045, 0.004) * (1.0 - ws) * (1.0 - rw); }
              }
              if (vDmg > 0.02) {
                  // quelques griffures fines et obliques, des éclats ronds, un voile de peinture ternie
                  vec2 q = vec2(vP.z + vP.x, vP.y - (vP.z - vP.x) * 0.16);
                  float scratch = smoothstep(0.80 - vDmg * 0.14, 0.90 - vDmg * 0.14, dn(vec2(q.x * 7.0, q.y * 95.0))) * smoothstep(0.35, 0.65, dn(q * 9.0 + 7.0));
                  float chip = smoothstep(0.86 - vDmg * 0.08, 0.90 - vDmg * 0.08, dn(vec2(vP.z + vP.x, vP.y) * 46.0 + 3.0));
                  c = mix(c, c * 0.82, vDmg * 0.4);
                  c = mix(c, vec3(0.36, 0.38, 0.39), scratch * min(1.0, vDmg * 1.6)); c = mix(c, vec3(0.014), chip * min(1.0, vDmg * 1.4));
                  gRo = mix(gRo, 0.6, min(1.0, vDmg)); gCl *= 1.0 - min(0.6, vDmg * 0.7);
              }
              diffuseColor.rgb = c; }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRo;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMe;').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat *= gCl;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEm;');
    };
    m.customProgramCacheKey = () => 'coupe-42e'; setupMaterialForCsm(m); return m;
}

function merge(list) { // [géométrie, couleur]
    const p = [], n = [], c = [], k = new THREE.Color(); for (const [g0, hex] of list) { const g = g0.index ? g0.toNonIndexed() : g0; k.set(hex); p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) c.push(k.r, k.g, k.b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}
/** Roue de 19 pouces : pneu taille basse, jante à cinq doubles branches. Face extérieure vers +X. */
function wheelGeometry() {
    const toX = (g) => g.rotateZ(-Math.PI / 2), v = (a) => a.map(([x, y]) => new THREE.Vector2(x, y)), L = [], rim = 0.252;
    L.push([toX(new THREE.LatheGeometry(v([[rim, -0.118], [0.300, -0.126], [0.334, -0.120], [0.346, -0.100], [R, -0.05], [R, 0.05], [0.346, 0.100], [0.334, 0.120], [0.300, 0.126], [rim, 0.118]]), 56)), '#0c0c0d']);
    L.push([toX(new THREE.LatheGeometry(v([[0.232, -0.11], [0.226, 0.02], [0.236, 0.10], [0.252, 0.118], [0.262, 0.121], [0.258, 0.112]]), 56)), '#6d7175']);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(0.030, 0.200, 0.021, 1, 4, 1), P = g.attributes.position; for (let k = 0; k < P.count; k++) { const t = P.getY(k) / 0.2 + 0.5; P.setX(k, P.getX(k) * (1 - 0.25 * t) + 0.062 + 0.042 * t * t); P.setZ(k, P.getZ(k) * (1.25 - 0.35 * t) + s * (0.012 + 0.026 * t)); P.setY(k, 0.046 + t * 0.194); } g.computeVertexNormals(); g.rotateX(i / 5 * Math.PI * 2); L.push([g, '#a5aaae']); }
    L.push([toX(new THREE.CylinderGeometry(0.052, 0.062, 0.03, 28)).translate(0.066, 0, 0), '#8d9296'], [toX(new THREE.CylinderGeometry(0.030, 0.030, 0.008, 24)).translate(0.084, 0, 0), '#17181a']); for (let i = 0; i < 5; i++) { const a = (i + 0.5) / 5 * 6.2832; L.push([toX(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 6)).translate(0.082, Math.cos(a) * 0.042, Math.sin(a) * 0.042), '#2a2c2e']); } return merge(L);
}
const brakeGeometry = () => merge([[new THREE.CylinderGeometry(0.185, 0.185, 0.024, 40).rotateZ(Math.PI / 2).translate(0.005, 0, 0), '#7c7f82'], [new THREE.CylinderGeometry(0.215, 0.215, 0.01, 32).rotateZ(Math.PI / 2).translate(-0.05, 0, 0), '#0a0a0b'], [new THREE.BoxGeometry(0.06, 0.17, 0.075).translate(0.018, 0.02, -0.165), '#1b1d1f']]);

function plate() {
    const c = document.createElement('canvas'); c.width = 520; c.height = 110; const g = c.getContext('2d'); g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 520, 110); g.fillStyle = '#123a9c'; g.fillRect(0, 0, 46, 110); g.fillRect(474, 0, 46, 110); g.fillStyle = '#fff'; g.font = '700 30px Arial'; g.textAlign = 'center'; g.fillText('F', 23, 92); g.fillText('44', 497, 92); g.fillStyle = '#0a0a0a'; g.font = '700 82px "Arial Narrow", Arial'; g.textBaseline = 'middle'; g.fillText('BC-042-IT', 260, 60, 400); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function flameMaterial() {
    return new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uK: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vU; uniform float uT, uK; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){ float l = vU.y, x = abs(vU.x - 0.5) * 2.0, t = n(vec2(vU.x * 4.0, l * 5.0 - uT * 22.0)) * 0.6 + n(vec2(vU.x * 9.0, l * 11.0 - uT * 34.0)) * 0.4; float wd = mix(0.55, 0.05, l) * (0.7 + 0.6 * t); float a = smoothstep(wd, wd * 0.25, x) * smoothstep(1.0, 0.45, l + (1.0 - t) * 0.42); vec3 c = mix(vec3(0.10, 0.32, 1.6), vec3(2.6, 0.75, 0.10), smoothstep(0.10, 0.42, l)); c = mix(c, vec3(2.4, 1.9, 1.3), smoothstep(wd * 0.45, 0.0, x) * (1.0 - l) * 0.7); gl_FragColor = vec4(c * a * uK, a * uK); }` });
}

let _shared = null;
const shared = () => (_shared ||= (() => { const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35 }), wheel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.55 }); [trim, wheel].forEach(setupMaterialForCsm); return { paint: paint(), depth: dentDepth(), trim, wheel, plate: new THREE.MeshStandardMaterial({ map: plate(), roughness: 0.5 }), body: bodyGeometry(), cabin: cabinGeometry(), wheelGeo: wheelGeometry(), brake: brakeGeometry() }; })());

export function buildPlayerCar() {
    const S = shared(), grp = new THREE.Group(), add = (g, m, x = 0, y = 0, z = 0, parent = grp) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; parent.add(o); return o; }, grey = '#585b5c', K = '#0b0c0d';
    const shells = [S.body, S.cabin].map((geo) => { const o = add(geo, S.paint); o.castShadow = true; return o; });
    const T = [[new THREE.BoxGeometry(1.16, 0.40, 3.9).translate(0, 0.40, 0), '#060607'], [new THREE.SphereGeometry(1, 14, 8).scale(0.022, 0.036, 0.085).translate(0, 1.345, -0.86), grey]];
    for (const s of [-1, 1]) {
        T.push([new THREE.SphereGeometry(1, 22, 14).scale(0.108, 0.064, 0.072).translate(s * 0.955, 0.985, 0.60), grey], [new THREE.BoxGeometry(0.16, 0.022, 0.05).translate(s * 0.85, 0.930, 0.61), K], [new THREE.CylinderGeometry(1, 1, 0.006, 24).rotateX(Math.PI / 2).scale(0.086, 0.048, 1).translate(s * 0.955, 0.985, 0.534), '#9db0bb']);
        T.push([new THREE.CapsuleGeometry(0.011, 0.15, 4, 10).rotateX(Math.PI / 2).translate(s * 0.905, 0.765, -0.50), grey]);
        for (const x of [0.50, 0.605]) T.push([new THREE.CylinderGeometry(0.043, 0.043, 0.16, 26, 1, true).rotateX(Math.PI / 2).translate(s * x, 0.285, -2.21), '#b9bdc0'], [new THREE.TorusGeometry(0.041, 0.005, 8, 26).translate(s * x, 0.285, -2.29), '#d5d8da'], [new THREE.CircleGeometry(0.041, 24).rotateY(Math.PI).translate(s * x, 0.285, -2.25), '#050505']);
    }
    const lip = new THREE.BoxGeometry(1.36, 0.034, 0.13, 24, 1, 2), P = lip.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), b = P.getZ(i) < 0 ? 0.022 : 0; P.setY(i, P.getY(i) + 0.982 + b - 0.055 * x * x); P.setZ(i, P.getZ(i) - 2.12 + 0.10 * x * x); } lip.computeVertexNormals(); T.push([lip, grey]);
    add(merge(T), S.trim).castShadow = true; add(new THREE.PlaneGeometry(0.50, 0.106), S.plate, 0, 0.455, 2.312); add(new THREE.PlaneGeometry(0.50, 0.106), S.plate, 0, 0.525, -2.302).rotation.y = Math.PI;
    const wheels = [], steer = []; for (const [x, z] of [[-0.80, FRONT], [0.80, FRONT], [-0.81, REAR], [0.81, REAR]]) { const hub = new THREE.Group(); hub.position.set(x, R, z); if (x < 0) hub.scale.x = -1; const w = add(S.wheelGeo, S.wheel, 0, 0, 0, hub); w.castShadow = true; add(S.brake, S.wheel, 0, 0, 0, hub); grp.add(hub); wheels.push(w); if (z > 0) steer.push(hub); }
    const fm = flameMaterial(), fg = new THREE.PlaneGeometry(0.30, 0.62).translate(0, 0.31, 0).rotateX(-Math.PI / 2), fires = []; for (const s of [-1, 1]) for (const r of [0, 1]) { const f = new THREE.Mesh(fg, fm); f.position.set(s * 0.553, 0.285, -2.29); f.rotation.z = r * Math.PI / 2; f.visible = false; grp.add(f); fires.push(f); }
    return { grp, wheels,
        setSteer(a) { for (const h of steer) h.rotation.y = a; },
        setLights(night, brake) {
            U.uNight.value = night; U.uBrake.value = brake ? 1 : 0;
            // l'ombre enfoncée n'est utile que sur une voiture cabossée : un programme graphique de moins le reste du temps
            const depth = carDamageCount() ? S.depth : undefined; for (const o of shells) o.customDepthMaterial = depth;
        },
        /** Flammes d'échappement : par à-coups, comme des retours de flamme. */
        setBoost(on, t) { const k = on ? Math.max(0, 0.55 + 0.75 * Math.sin(t * 23) * Math.sin(t * 7.3) + 0.25 * Math.sin(t * 61)) : 0; fm.uniforms.uT.value = t; fm.uniforms.uK.value = Math.min(1, k); for (const f of fires) { f.visible = k > 0.03; f.scale.z = 0.6 + 0.6 * k; } } };
}
