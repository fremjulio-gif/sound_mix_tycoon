import { THREE } from '../core/libs.js';
import { buildWheel } from './car-geometry.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { curve, loft } from './player-car.js';

/**
 * Voitures du trafic : citadine, berline, SUV, break et fourgon, modèles inventés. Même procédé que la voiture du joueur :
 * coques lissées par sections, optiques, joints, vitrages et plaques dessinés au pixel, une seule géométrie instanciée.
 */
// L demi-longueur, W demi-largeur, f/r essieux, R roue, sill bas de caisse, nose nez, cowl base du pare-brise, bF/bR ceinture, dk malle,
// top toit, ws pare-brise [bas, haut], rs lunette [haut, bas], wr largeur du toit, doors joints, bp montants, dlo fin des vitres [z, pente]
const K = {
    hatch: { L: 2.03, W: 0.875, f: 1.30, r: -1.25, R: 0.318, sill: 0.20, nose: 0.76, cowl: 0.965, bF: 0.90, bR: 0.965, dk: 0.99, top: 1.455, ws: [1.02, 0.26], rs: [-1.50, -1.97], wr: 0.66, doors: [0.80, -0.22, -0.98], bp: [-0.24], dlo: [-1.26, 0.55], tail: 1 },
    sedan: { L: 2.32, W: 0.915, f: 1.44, r: -1.40, R: 0.333, sill: 0.19, nose: 0.74, cowl: 0.955, bF: 0.885, bR: 0.955, dk: 1.045, top: 1.440, ws: [0.98, 0.18], rs: [-1.00, -1.78], wr: 0.63, doors: [0.76, -0.30, -1.08], bp: [-0.32], dlo: [-1.34, 0.95], tail: 0 },
    suv: { L: 2.24, W: 0.935, f: 1.38, r: -1.33, R: 0.365, sill: 0.27, nose: 0.90, cowl: 1.085, bF: 1.015, bR: 1.075, dk: 1.10, top: 1.665, ws: [1.02, 0.28], rs: [-1.62, -2.16], wr: 0.70, doors: [0.80, -0.26, -1.06], bp: [-0.28, -1.12], dlo: [-1.66, 0.50], tail: 1, clad: 1 },
    estate: { L: 2.34, W: 0.915, f: 1.46, r: -1.38, R: 0.330, sill: 0.19, nose: 0.74, cowl: 0.955, bF: 0.885, bR: 0.945, dk: 0.98, top: 1.465, ws: [1.02, 0.22], rs: [-1.72, -2.25], wr: 0.65, doors: [0.80, -0.26, -1.04], bp: [-0.28, -1.12], dlo: [-1.86, 0.42], tail: 1 },
    city: { L: 1.74, W: 0.845, f: 1.16, r: -1.14, R: 0.300, sill: 0.20, nose: 0.78, cowl: 0.985, bF: 0.925, bR: 1.005, dk: 1.03, top: 1.525, ws: [0.90, 0.24], rs: [-1.26, -1.67], wr: 0.63, doors: [0.70, -0.40], bp: [-0.42], dlo: [-1.16, 0.45], tail: 1 },
    mpv: { L: 2.21, W: 0.925, f: 1.42, r: -1.32, R: 0.330, sill: 0.22, nose: 0.87, cowl: 1.06, bF: 0.99, bR: 1.05, dk: 1.09, top: 1.830, ws: [1.22, 0.52], rs: [-1.93, -2.14], wr: 0.75, doors: [0.92, -0.10, -1.08], bp: [-0.12, -1.12], dlo: [-1.78, 0.25], tail: 1, clad: 1 },
    coupe: { L: 2.19, W: 0.915, f: 1.38, r: -1.32, R: 0.338, sill: 0.17, nose: 0.68, cowl: 0.905, bF: 0.855, bR: 0.935, dk: 0.985, top: 1.305, ws: [0.76, -0.04], rs: [-0.72, -1.72], wr: 0.58, doors: [0.62, -0.74], bp: [], dlo: [-1.24, 1.1], tail: 0 },
    taxi: { L: 2.32, W: 0.915, f: 1.44, r: -1.40, R: 0.333, sill: 0.19, nose: 0.74, cowl: 0.955, bF: 0.885, bR: 0.955, dk: 1.045, top: 1.440, ws: [0.98, 0.18], rs: [-1.00, -1.78], wr: 0.63, doors: [0.76, -0.30, -1.08], bp: [-0.32], dlo: [-1.34, 0.95], tail: 0, sign: 1 },
    van: { L: 2.46, W: 0.955, f: 1.55, r: -1.50, R: 0.340, sill: 0.25, nose: 0.98, cowl: 1.205, bF: 1.09, bR: 1.12, dk: 1.14, top: 1.935, ws: [1.44, 0.72], rs: [-2.28, -2.42], wr: 0.80, doors: [1.12, 0.12, -1.20], bp: [], dlo: [0.20, 0.05], tail: 1, panel: 1 }
};
const DARK = 4, SIGN = 5;
export const trafficShape = (kind) => ({ half: K[kind].W, len: K[kind].L });

function curves(S) {
    const { L, W, f, r, nose: n } = S, wb = W - 0.075, m = (a, b, t) => a + (b - a) * t;
    return {
        W: [[-L, 0.80 * W], [-L + 0.05, 0.90 * W], [-L + 0.2, 0.955 * W], [r - 0.2, 0.995 * W], [r, W], [0, 0.985 * W], [f, W], [L - 0.55, 0.975 * W], [L - 0.28, 0.915 * W], [L - 0.13, 0.83 * W], [L - 0.05, 0.73 * W], [L, 0.62 * W]],
        B: [[-L, S.bR - 0.12], [-L + 0.05, S.bR - 0.02], [-L + 0.3, S.bR], [0, m(S.bF, S.bR, 0.5)], [f - 0.4, S.bF], [f + 0.2, S.bF - 0.05], [L - 0.32, n + 0.01], [L - 0.10, n - 0.07], [L, n - 0.19]],
        D: [[-L, S.dk - 0.26], [-L + 0.05, S.dk - 0.06], [-L + 0.16, S.dk], [Math.max(S.rs[1], -L + 0.17), S.dk], [S.ws[0] - 0.5, S.cowl], [S.ws[0], S.cowl], [m(S.ws[0], L, 0.45), m(S.cowl, n + 0.04, 0.42)], [L - 0.34, n + 0.055], [L - 0.12, n - 0.015], [L - 0.04, n - 0.09], [L, n - 0.18]],
        O: [[-L, 0.37], [-L + 0.14, 0.29], [-L + 0.42, 0.23], [r + 0.1, S.sill], [L - 0.45, S.sill], [L - 0.1, S.sill - 0.005], [L, S.sill + 0.05]],
        R: [[S.rs[1], S.dk - 0.02], [m(S.rs[1], S.rs[0], 0.55), m(S.dk, S.top, 0.66)], [S.rs[0], S.top - 0.045], [m(S.rs[0], S.ws[1], 0.35), S.top - 0.008], [m(S.rs[0], S.ws[1], 0.65), S.top], [S.ws[1], S.top - 0.045], [m(S.ws[1], S.ws[0], 0.5), m(S.top, S.cowl, 0.50)], [S.ws[0], S.cowl - 0.012]],
        T: [[S.rs[1], Math.min(wb - 0.02, S.wr + 0.10)], [S.rs[0], S.wr], [S.ws[1], S.wr], [S.ws[0], wb - 0.03]], wb
    };
}

function body(S, C, low) {
    const { L, f, r, R, sill } = S, A = R + 0.042, Z = [], n = low ? 10 : 30, m = low ? 4 : 10; for (let i = 0; i <= n; i++) Z.push(-L + 2 * L * i / n); for (const c of [f, r]) { for (let a = 0; a <= m; a++) Z.push(c - A * Math.cos(a / m * Math.PI)); Z.push(c - A - 0.002, c + A + 0.002); } Z.push(-L + 0.02, -L + 0.06, -L + 0.12, L - 0.02, L - 0.05, L - 0.10, L - 0.18); Z.sort((a, b) => a - b);
    return loft(Z.filter((z, i) => !i || z - Z[i - 1] > 6e-4).map((z) => {
        const w = curve(C.W, z), s = curve(C.B, z), c = Math.max(s, curve(C.D, z)), o = curve(C.O, z); let y0 = o, fl = 0; for (const a of [f, r]) { const d = Math.abs(z - a); if (d <= A + 1e-6) y0 = Math.max(y0, R + Math.sqrt(Math.max(0, A * A - d * d))); const k = Math.max(0, 1 - d / 0.60); fl = Math.max(fl, k * k * (3 - 2 * k)); }
        const e = fl * 0.022, H = s - o, y = (t, q) => Math.max(o + H * t, y0 + q), nip = 1 - fl, P = [[0, y0], [w - 0.05 + e, y0 + 0.002], [w - 0.014 + e, y0 + 0.014], [w - 0.014 * nip + e, y(0.16, 0.03)], [w - 0.030 * nip + e, y(0.38, 0.045)], [w - 0.018 * nip + e, y(0.58, 0.06)], [w + e, y(0.71, 0.075)], [w - 0.014 + e * 0.6, y(0.80, 0.09)], [w - 0.045, s - 0.016], [w - 0.075, s], [w * 0.80, s + (c - s) * 0.45], [w * 0.52, s + (c - s) * 0.88], [0, c + 0.004]];
        return [z, low ? P.filter((_, i) => i % 2 === 0 || i === 2) : P];
    }), 0);
}
function cabin(S, C, low) {
    const N = low ? 9 : 26, a = S.rs[1], b = S.ws[0], out = []; for (let i = 0; i <= N; i++) { const z = a + (b - a) * i / N, y0 = curve(C.B, z) - 0.03, t = Math.max(curve(C.R, z), y0 + 0.012), rail = Math.max(y0 + 0.006, t - 0.055 * Math.min(1, (t - y0) / 0.3)), wb = Math.min(curve(C.W, z) - 0.075, C.wb), wr = Math.min(wb - 0.01, curve(C.T, z));
        const mid = (S.ws[1] + S.rs[0]) / 2, bend = (x) => (z > mid ? -0.20 * Math.max(0, (z - S.ws[1]) / (b - S.ws[1])) : 0.09 * Math.max(0, (S.rs[0] - z) / (S.rs[0] - a))) * (x / 0.8) ** 2, P = [[0, y0, 0, 9]], n = low ? 3 : 6; for (let k = 0; k <= n; k++) { const u = k / n, x = wb + (wr - wb) * (u * 0.8 + u * u * 0.2), y = y0 + (rail - y0) * u; P.push([x, y, y - y0, rail - y, bend(x)]); } for (const [q, h] of low ? [[0.88, 0.75], [0, 1.05]] : [[0.95, 0.45], [0.86, 0.75], [0.5, 1.0], [0, 1.05]]) P.push([wr * q, rail + (t - rail) * h, wr * (1 - q), -1, bend(wr * q)]); out.push([z, P]); }
    return loft(out, 1);
}

export function trafficGeometry(kind, low) {
    const S = K[kind], C = curves(S), p = [], n = [], q = [], t = [], ix = [], white = new THREE.Color('#ffffff');
    const add = (g, part, a = 0, b = 0, tone = white) => { const o = p.length / 3, P = g.attributes.position, Q = g.attributes.aQ, c = g.attributes.color; p.push(...P.array); n.push(...g.attributes.normal.array); if (Q) q.push(...Q.array); else for (let i = 0; i < P.count; i++) q.push(part, a, b); for (let i = 0; i < P.count; i++) t.push(...(c ? [c.getX(i), c.getY(i), c.getZ(i)] : [tone.r, tone.g, tone.b])); if (g.index) for (const i of g.index.array) ix.push(o + i); else for (let i = 0; i < P.count; i++) ix.push(o + i); };
    add(body(S, C, low)); add(cabin(S, C, low));
    for (const x of [-1, 1]) for (const z of [S.f, S.r]) { let g; if (low) { g = new THREE.CylinderGeometry(S.R, S.R, 0.21, 12).rotateZ(Math.PI / 2); const c = [], N = g.attributes.normal; for (let i = 0; i < N.count; i++) { const k = Math.abs(N.getX(i)) > 0.7 ? 0.22 : 0.012; c.push(k, k, k); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); } else g = buildWheel(S.R, 0.21, 5); g.translate(x * (S.W - 0.125), S.R, z); add(g, 2, S.R, z); }
    add(new THREE.BoxGeometry(S.W * 1.24, 0.36, S.L * 1.72).translate(0, S.sill + 0.21, 0), DARK);
    if (!low) for (const x of [-1, 1]) { const z = S.ws[0] - (S.panel ? 0.42 : 0.44), y = curve(C.B, z) + 0.07; add(new THREE.SphereGeometry(1, 12, 8).scale(0.095, S.panel ? 0.13 : 0.066, 0.065).translate(x * (S.W + 0.055), y, z), 3); add(new THREE.BoxGeometry(0.14, 0.022, 0.05).translate(x * (S.W - 0.03), y - 0.05, z), DARK); }
    if (S.sign) add(new THREE.BoxGeometry(0.52, 0.13, 0.20).translate(0, S.top + 0.075, (S.ws[1] + S.rs[0]) / 2), SIGN); // lumineux de taxi
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 3)); g.setAttribute('aTone', new THREE.Float32BufferAttribute(t, 3)); g.setIndex(ix); return g;
}

export function trafficMaterial(kind, night) {
    // Les dimensions passent en uniformes : les neuf modèles partagent ainsi un seul programme graphique
    // (un programme par modèle coûtait environ 10 images par seconde sur les puces Apple).
    const S = K[kind], hl = S.nose - 0.115, tl = S.tail ? S.bR - 0.13 : S.dk - 0.20, hy = S.panel ? 1.0 : 0.80 * S.bF + 0.055;
    const d = S.doors, V = (x, y, z, w) => ({ value: new THREE.Vector4(x, y, z, w) });
    const car = {
        uCarA: V(S.L, S.W, hl, tl), uCarB: V(S.sill, S.f, S.r, S.R), uCarC: V(S.ws[0], S.ws[1], S.rs[0], S.bR),
        uCarD: V(d[0], d[1], d[2] ?? d[1], d[d.length - 1]), uCarE: V(S.dlo[0], S.dlo[1], S.bp[0] ?? -100, S.bp[1] ?? -100),
        uCarF: V(S.clad ? 1 : 0, S.panel ? 1 : 0, S.tail ? 1 : 0, S.top), uCarHy: { value: hy }
    };
    const m = new THREE.MeshPhysicalMaterial({ roughness: 0.35, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    m.onBeforeCompile = (s) => {
        s.uniforms.uNight = night; Object.assign(s.uniforms, car);
        s.vertexShader = 'attribute vec3 aQ; attribute vec3 aTone; attribute float aSpin; varying vec3 vP, vN0, vTone, vQ; flat varying float vPart; varying float vBrake, vSig;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal; vec3 cp = position; float st = floor(abs(aSpin) / 1000.0); vBrake = mod(st, 2.0); vSig = st < 1.5 ? 0.0 : (st < 3.5 ? 1.0 : -1.0);
            if (aQ.x > 1.5 && aQ.x < 2.5) { float a = mod(aSpin, 1000.0), c = cos(a), n = sin(a); vec2 q = cp.yz - aQ.yz; cp.yz = aQ.yz + vec2(q.x * c - q.y * n, q.x * n + q.y * c); objectNormal.yz = vec2(normal.y * c - normal.z * n, normal.y * n + normal.z * c); }`)
            .replace('#include <begin_vertex>', 'vec3 transformed = cp; vP = position; vN0 = normal; vTone = aTone; vQ = aQ; vPart = aQ.x;');
        s.fragmentShader = `varying vec3 vP, vN0, vTone, vQ; flat varying float vPart; varying float vBrake, vSig; uniform float uNight; uniform vec4 uCarA, uCarB, uCarC, uCarD, uCarE, uCarF; uniform float uCarHy; float gRo, gMe, gCl; vec3 gEm;
            float rr(vec2 p, vec2 c, vec2 h, float r){ vec2 d = abs(p - c) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
            float ed(float d){ float w = max(fwidth(d), 0.0008); return 1.0 - smoothstep(-w, w, d); } float ln(float d, float h){ float w = max(fwidth(d), 0.0008); return (1.0 - smoothstep(h, h + w * 1.5, abs(d))) * min(1.0, h * 2.0 / w + 0.30); }
            float hs(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
            ` + s.fragmentShader.replace('#include <color_fragment>', `
            { vec3 paint = vec3(1.0);
              #ifdef USE_COLOR
              paint = vColor;
              #endif
              vec3 c = paint, blk = vec3(0.011); float ax = abs(vP.x), y = vP.y, z = vP.z; gRo = 0.35; gMe = 0.15; gCl = 1.0; gEm = vec3(0.0); float L = uCarA.x, W = uCarA.y, HL = uCarA.z, TL = uCarA.w;
              float SILL = uCarB.x, FZ = uCarB.y, RZ = uCarB.z, WHL = uCarB.w, WS0 = uCarC.x, WS1 = uCarC.y, RS0 = uCarC.z, BR = uCarC.w;
              bool CLAD = uCarF.x > 0.5, PANEL = uCarF.y > 0.5, TAIL = uCarF.z > 0.5; float TOP = uCarF.w;
              if (vPart < 0.5) {
                  float fr = step(L - 0.62, z), re = step(z, -L + 0.52), side = step(0.55, abs(vN0.x)); float dz = 9.0; float sw = 0.07 * smoothstep(0.55, 0.25, y); dz = min(min(abs(z - uCarD.x + sw), abs(z - uCarD.y + sw)), abs(z - uCarD.z + sw));
                  float seam = ln(dz, 0.0026) * step(SILL + 0.075, y); seam = max(seam, ln(y - (SILL + 0.07), 0.0026) * step(uCarD.w, z) * step(z, uCarD.x)) * side; seam = max(seam, ln(ax - mix(W * 0.80, W * 0.70, smoothstep(WS0, L, z)), 0.0026) * step(WS0, z) * step(0.4, vN0.y)); c *= 1.0 - 0.85 * seam;
                  float hd = max(ed(rr(vec2(z, y), vec2(uCarD.x - 0.88, uCarHy), vec2(0.085, 0.013), 0.012)), ed(rr(vec2(z, y), vec2(uCarD.y - 0.88, uCarHy), vec2(0.085, 0.013), 0.012))); c = mix(c, paint * 0.45, hd * side);
                  float under = max(step(y, SILL + (CLAD ? 0.13 : 0.045)), step(vN0.y, -0.75)); if (CLAD) { float ar = min(length(vec2(z - FZ, y - WHL)), length(vec2(z - RZ, y - WHL))); under = max(under, ed(ar - (WHL + 0.105)) * side); } c = mix(c, blk * 1.6, under); gCl *= 1.0 - under; gRo = mix(gRo, 0.7, under);
                  if (fr > 0.5 && vN0.y < 0.85) { vec2 q = vec2(ax, y); float g1 = ed(rr(vec2(ax + (y - (SILL + 0.17)) * 0.4, y), vec2(0.0, SILL + 0.17), vec2(W * 0.62, 0.075), 0.03)), g2 = ed(rr(q, vec2(0.0, HL - 0.02), vec2(W * 0.44, (CLAD || PANEL) ? 0.062 : 0.040), 0.02)), g = max(g1, g2); c = mix(c, blk * (0.6 + 2.0 * step(0.5, fract(y * 30.0))), g); gCl *= 1.0 - g; gRo = mix(gRo, 0.5, g); c = mix(c, vec3(0.42), ln(rr(q, vec2(0.0, HL - 0.02), vec2(W * 0.44, (CLAD || PANEL) ? 0.062 : 0.040), 0.02), 0.004));
                      vec2 h = vec2(ax, y - (ax - W * 0.70) * 0.22); float l = ed(rr(h, vec2(W * 0.725, HL), vec2(W * 0.235, PANEL ? 0.085 : 0.055), 0.03)); float b1 = length(h - vec2(W * 0.66, HL - 0.004)), b2 = length(h - vec2(W * 0.80, HL)), bu = ed(min(b1, b2) - 0.030), rg = ln(min(b1, b2) - 0.038, 0.004), dr = ln(h.y - HL + (PANEL ? 0.068 : 0.040), 0.005) * step(W * 0.52, ax); vec3 lens = vec3(0.055, 0.060, 0.066) + 0.05 * step(0.5, fract(ax * 34.0)); lens = mix(lens, vec3(0.34), rg); lens = mix(lens, vec3(0.62, 0.66, 0.70), bu * 0.7); c = mix(c, lens, l); gRo = mix(gRo, 0.06, l); gEm += l * (vec3(0.95, 0.97, 1.0) * dr * (1.1 + 1.6 * uNight) + vec3(1.0, 0.94, 0.84) * bu * (0.08 + 6.5 * uNight)); }
                  if (re > 0.5 && vN0.y < 0.6) { vec2 q = vec2(ax, y); float l = ed(PANEL ? rr(q, vec2(W * 0.90, 1.02), vec2(0.055, 0.22), 0.03) : (TAIL ? rr(vec2(ax, y - (ax - W * 0.7) * 0.12), vec2(W * 0.80, TL), vec2(W * 0.20, 0.075), 0.035) : rr(vec2(ax, y - (ax - W * 0.6) * 0.06), vec2(W * 0.74, TL), vec2(W * 0.24, 0.058), 0.025))); float led = PANEL ? ln(abs(ax - W * 0.90) - 0.028, 0.008) : ln(abs(y - (ax - W * 0.7) * 0.10 - TL) - 0.028, 0.007); c = mix(c, mix(vec3(0.16, 0.006, 0.007), vec3(0.30), (PANEL ? step(y, 0.90) : step(ax, W * 0.60)) * 0.35), l); gRo = mix(gRo, 0.10, l); gEm += vec3(1.0, 0.03, 0.02) * l * (led * (0.30 + 1.5 * uNight + 2.6 * vBrake) + 0.03 + 0.10 * uNight + 0.8 * vBrake); float bp = ed(rr(q, vec2(0.0, 0.33), vec2(W * 0.78, 0.055), 0.03)); c = mix(c, blk * 1.6, bp); gCl *= 1.0 - bp; c *= 1.0 - 0.8 * ln(rr(q, vec2(0.0, (TL + 0.42) / 2.0 + 0.06), vec2(W * 0.74, (TL - 0.40) / 2.0 + 0.06), 0.05), 0.0028) * (1.0 - l); }
                  if (fr + re > 0.5) { vec2 q = vec2(vP.x, y - (fr > 0.5 ? SILL + 0.215 : (PANEL ? 0.62 : (TAIL ? TL - 0.17 : 0.50)))); float pl = ed(rr(q, vec2(0.0), vec2(0.255, 0.055), 0.008)); float kx = (q.x * (fr > 0.5 ? 1.0 : -1.0) + 0.21) / 0.052; float ch = step(0.0, kx) * step(kx, 8.0) * step(0.42, hs(floor(vec2(kx * 4.0, q.y / 0.016)) + floor(dot(paint, vec3(71.0, 37.0, 53.0)) * 9.0) + 1.0)) * step(abs(q.y), 0.034) * step(0.16, fract(kx)); vec3 pc = mix(vec3(0.70), vec3(0.02), ch); pc = mix(pc, vec3(0.01, 0.05, 0.35), step(0.215, abs(q.x))); c = mix(c, pc, pl); gRo = mix(gRo, 0.5, pl); gCl *= 1.0 - 0.7 * pl; }
              } else if (vPart < 1.5) {
                  vec3 gl = vec3(0.010, 0.013, 0.015);
                  if (vQ.z >= 0.0) { float a = vQ.y, b = vQ.z, lim = min(min(a - 0.040, b - 0.032), z - (uCarE.x + a * uCarE.y)); float w = ed(-lim), fm = ed(-lim - 0.016), bp = max(ed(abs(z - uCarE.z - a * 0.06) - 0.032), ed(abs(z - uCarE.w - a * 0.06) - 0.032)); c = mix(c, blk, fm); c = mix(c, gl, w * (1.0 - bp)); gRo = mix(mix(gRo, 0.35, fm), 0.04, w * (1.0 - bp)); if (z > WS0 - 0.24) c = blk; if (PANEL) c *= 1.0 - 0.8 * ln(z + 1.20, 0.003) * step(z, 0.1); }
                  else { float e = vQ.y, ws = step(WS1, z), rw = step(z, RS0); float lim = ws > 0.5 ? min(e - 0.032, z - WS1) : (rw > 0.5 ? min(e - 0.060, min((RS0 - 0.02) - z, y - (BR + 0.05))) : -1.0), w = ed(-lim), ft = w * (1.0 - ed(-lim + 0.035)); c = mix(c, gl, w); c = mix(c, blk, ft); gRo = mix(gRo, 0.04, w); c = mix(c, blk, ln(e - 0.05, 0.007) * (1.0 - ws) * (1.0 - rw) * 0.8); }
              } else if (vPart < 2.5) { c = vTone; gRo = 0.5; gMe = step(0.2, vTone.r) * 0.6; gCl = 0.0; } else if (vPart > 4.5) { float lit = step(0.5, abs(vN0.z)); c = mix(vec3(0.72, 0.72, 0.68), vec3(0.03), lit * step(abs(vP.x), 0.17) * step(abs(y - (TOP + 0.075)), 0.028)); gRo = 0.3; gEm += vec3(0.9, 0.85, 0.6) * c * (0.15 + 1.4 * uNight); }
              else if (vPart > 3.5) { c = blk * 0.8; gRo = 0.8; gCl = 0.0; }
              // clignotants ambre aux quatre coins, du côté où l'on tourne (+x = gauche)
              if (abs(vSig) > 0.5 && vP.x * vSig > W * 0.62 && abs(vP.z) > L - 0.30 && vP.y > 0.55 && vP.y < 0.98) { c = vec3(0.9, 0.35, 0.0); gEm += vec3(1.0, 0.42, 0.02) * 3.2; }
              diffuseColor.rgb = c; }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRo;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMe;').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat *= gCl;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEm;');
    };
    m.customProgramCacheKey = () => 'traffic'; setupMaterialForCsm(m); return m;
}
