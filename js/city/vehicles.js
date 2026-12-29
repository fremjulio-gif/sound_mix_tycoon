import { THREE } from '../core/libs.js';
import { getQuality } from '../core/quality.js';
import { trafficGeometry, trafficMaterial, trafficShape } from './traffic-cars.js';
import { getWalkers, setRiders } from './crowd.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';
import { busStops, redLightAhead } from './road-furniture.js';
import { bellSound, hornSound } from './crash-audio.js';

/**
 * Circulation : voitures (5 modèles) sur le vrai réseau de rues, voitures garées, bus articulés TempoBus et cyclistes.
 * Chaque modèle est une seule géométrie instanciée ; optiques, calandre, plaques, joints de portes et vitres sont
 * dessinés par le shader. Les véhicules tournent aux carrefours, gardent leurs distances et s'arrêtent devant le joueur.
 */
const KINDS = ['hatch', 'sedan', 'suv', 'estate', 'van', 'city', 'mpv', 'coupe', 'taxi'], SHARE = [0, 5, 1, 2, 6, 0, 5, 2, 1, 4, 7, 3, 0, 6, 5, 2], TAXI = 8;
const PAINT = ['#d8dadb', '#c9ccce', '#101214', '#2b2f33', '#565b60', '#8d9296', '#16233f', '#7a1418', '#e6e4dd', '#1d3b36', '#8a7f6c', '#3c4a5c', '#2f5d8a', '#a8451d', '#cfc8b4', '#c49a1f'].map((h) => new THREE.Color(h));
const PAINT_MOPED = ['#8c1b1b', '#14161a', '#e4e2dc', '#2b4f7a', '#3f6b4f', '#b8860b'].map((h) => new THREE.Color(h)), HELMETS = ['#111214', '#e8e8e4', '#7a1418', '#1b2d55'].map((h) => new THREE.Color(h));
const N_CAR = 58, N_BUS = 4, N_BIKE = 12, N_MOPED = 8, NEAR = 32, FAR = 210, PARK_R = 190;
const _v = { walkers: [], root: null, ground: null, models: [], cars: [], buses: [], bikes: [], mopeds: [], roads: [], nodes: new Map(), cells: new Map(), parked: new Map(), px: 1e9, pz: 1e9, near: [], night: { value: 0 }, seed: 11, bus: null, bike: null, moped: null, helmet: null, ready: false };
const rnd = () => { _v.seed = (_v.seed * 1664525 + 1013904223) >>> 0; return _v.seed / 4294967296; };
const _d = new THREE.Object3D(), wrap = (a) => { a = (a + Math.PI) % 6.283185; return (a < 0 ? a + 6.283185 : a) - Math.PI; };

function merge(list) { // [geo, part, couleur par défaut, centreY, centreZ]
    const p = [], n = [], c = [], w = [], ix = [];
    for (const [g, part, yc = 0, zc = 0] of list) {
        const o = p.length / 3, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color; p.push(...P.array); n.push(...N.array);
        for (let i = 0; i < P.count; i++) { c.push(C ? C.getX(i) : 1, C ? C.getY(i) : 1, C ? C.getZ(i) : 1); w.push(part, yc, zc); }
        if (g.index) for (const i of g.index.array) ix.push(o + i); else for (let i = 0; i < P.count; i++) ix.push(o + i);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('aTone', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(w, 3)); g.setIndex(ix); return g;
}
function simpleWheel(r, w) { const g = new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2), c = new Float32Array(g.attributes.position.count * 3), n = g.attributes.normal; for (let i = 0; i < n.count; i++) { const k = Math.abs(n.getX(i)) > 0.7 ? 0.30 : 0.012; c.fill(k, i * 3, i * 3 + 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
// --- Bus articulé TempoBus ------------------------------------------------------------
const BUS = [[9.6, 1], [7.4, 0]];
function busGeometry(len, front) {
    const ys = [0.28, 0.36, 0.9, 1.5, 2.2, 2.7, 2.95, 3.08, 3.13], hw = (y) => 1.27 * (y > 2.9 ? 1 - Math.pow((y - 2.9) / 0.25, 2) * 0.5 : (y < 0.36 ? 0.96 : 1)), p = [], t = [], ix = [];
    let cols = 0; for (const y of ys) { const W = hw(y), r = 0.42, zf = len / 2 - (y > 1.0 ? (y - 1.0) * 0.07 : 0), path = [[W, -len / 2]]; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; path.push([W - r + Math.cos(a) * r, zf - r + Math.sin(a) * r]); } for (let i = 8; i >= 0; i--) { const a = i / 8 * Math.PI / 2; path.push([-(W - r + Math.cos(a) * r), zf - r + Math.sin(a) * r]); } path.push([-W, -len / 2]); if (!front) for (const q of path) q[1] = q[1] > len / 2 - r ? len / 2 : q[1]; cols = path.length; for (const [x, z] of path) { p.push(x, y, z); t.push(front, len); } }
    for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1; ix.push(a, c, b, b, c, d); }
    const o = p.length / 3, top = (ys.length - 1) * cols; p.push(0, 3.15, 0); t.push(front, len); for (let i = 0; i < cols; i++) ix.push(top + i, o, top + (i + 1) % cols);
    const rear = p.length / 3; for (const [x, y] of [[-1.26, 0.3], [1.26, 0.3], [1.26, 3.05], [-1.26, 3.05]]) { p.push(x, y, -len / 2); t.push(front, len); } ix.push(rear, rear + 2, rear + 1, rear, rear + 3, rear + 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(t, 2)); g.setIndex(ix); g.computeVertexNormals();
    let s = 0; const n = g.attributes.normal; for (let i = 0; i < cols * 4; i++) s += n.getX(i) * p[i * 3]; if (s < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const q = a[i]; a[i] = a[i + 1]; a[i + 1] = q; } g.computeVertexNormals(); } return g;
}
function busMaterial() {
    const m = new THREE.MeshPhysicalMaterial({ roughness: 0.3, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.06, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
        s.uniforms.uNight = _v.night; s.vertexShader = 'attribute vec2 aB; varying vec3 vP; varying vec3 vN0; varying vec2 vB; varying vec3 vTV;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vP = position; vN0 = normal; vB = aB;\n mat4 bm = modelMatrix;\n#ifdef USE_INSTANCING\n bm = modelMatrix * instanceMatrix;\n#endif\n { vec3 cl = (inverse(bm) * vec4(cameraPosition, 1.0)).xyz - position; vTV = vec3(cl.z, cl.y, cl.x * sign(position.x)); }');
        s.fragmentShader = `varying vec3 vP; varying vec3 vN0; varying vec2 vB; varying vec3 vTV; uniform float uNight; float gRo; vec3 gEm;
            float rr(vec2 p, vec2 c, vec2 h, float r){ vec2 d = abs(p - c) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; } float ed(float d){ float w = max(fwidth(d), 0.001); return 1.0 - smoothstep(-w, w, d); }
            float th(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
            ` + s.fragmentShader.replace('#include <color_fragment>', `
            { float y = vP.y, z = vP.z, ax = abs(vP.x), L = vB.y, side = step(0.7, abs(vN0.x)), fr = vB.x * step(0.45, vN0.z), re = step(vN0.z, -0.7) * (1.0 - vB.x); gRo = 0.28; gEm = vec3(0.0);
              vec3 wht = vec3(0.72, 0.74, 0.73), grn = vec3(0.012, 0.21, 0.13), blk = vec3(0.012), c = wht; float zz = z + (vB.x > 0.5 ? 4.2 : -4.8), wave = 1.05 + 0.42 * sin(zz * 0.30 + 0.6); c = mix(c, grn, ed(y - wave)); c = mix(c, vec3(0.32, 0.62, 0.10), ed(abs(y - wave - 0.05) - 0.022)); c = mix(c, blk, ed(y - 0.42));
              vec2 q = vec2(z, y) - vTV.xy / max(vTV.z, 0.1) * 1.0; float id = floor(q.x / 0.85), sx = fract(q.x / 0.85) - 0.5, h = th(vec2(id, vB.x + 3.0)), hy = 1.72 + h * 0.2; vec3 in1 = vec3(0.10) + 0.10 * smoothstep(1.2, 2.7, q.y); in1 = mix(in1, vec3(0.02, 0.10, 0.08), (1.0 - smoothstep(0.27, 0.31, abs(sx) * 0.85)) * step(q.y, 1.52)); float who = step(0.45, h); in1 = mix(in1, vec3(0.05, 0.05, 0.07) + 0.12 * h, who * step(length(vec2(sx * 0.85 / 0.2, (q.y - hy + 0.55) / 0.45)), 1.0)); in1 = mix(in1, vec3(0.30, 0.19, 0.13), who * step(length(vec2(sx * 0.85 / 0.09, (q.y - hy) / 0.12)), 1.0)); in1 = mix(in1, vec3(1.0, 0.96, 0.86), step(abs(q.y - 2.62), 0.05));
              float win = ed(rr(vec2(z, y), vec2(-0.05, 1.98), vec2(L * 0.5 - 0.30, 0.66), 0.08)) * side, mull = ed(abs(fract(z / 1.42) - 0.5) * 1.42 - 0.022); float gl = win * (1.0 - mull);
              float dr = 1e3; if (vP.x < 0.0) { if (vB.x > 0.5) dr = min(rr(vec2(z, y), vec2(3.75, 1.45), vec2(0.58, 1.12), 0.05), rr(vec2(z, y), vec2(-0.60, 1.45), vec2(0.62, 1.12), 0.05)); else dr = rr(vec2(z, y), vec2(0.35, 1.45), vec2(0.62, 1.12), 0.05); } float door = ed(dr) * side; c = mix(c, blk, max(win, ed(dr - 0.035) * side)); gl = max(gl * (1.0 - ed(dr - 0.03) * side), door * (1.0 - ed(abs(z - floor(z)) * 0.0 + abs(dr + 0.60) - 0.03)));
              float ws = fr * ed(rr(vec2(vP.x, y), vec2(0.0, 1.86), vec2(1.14, 0.76), 0.12)); c = mix(c, vec3(0.010, 0.012, 0.014), ws); c = mix(c, mix(in1 * 0.25, blk, 0.15), gl); gRo = mix(gRo, 0.05, max(gl, ws)); gEm += in1 * gl * (0.05 + 1.1 * uNight);
              float hd = fr * ed(rr(vec2(ax, y), vec2(0.92, 0.74), vec2(0.20, 0.075), 0.04)); c = mix(c, vec3(0.6), hd); gEm += vec3(1.0, 0.95, 0.85) * hd * (0.9 + 5.0 * uNight); float tl = re * ed(rr(vec2(ax, y), vec2(1.10, 1.25), vec2(0.07, 0.24), 0.03)); c = mix(c, vec3(0.3, 0.01, 0.01), tl); gEm += vec3(1.0, 0.03, 0.02) * tl * (0.2 + 1.8 * uNight); c = mix(c, blk, re * ed(rr(vec2(vP.x, y), vec2(0.0, 2.15), vec2(0.95, 0.42), 0.08)));
              if (!gl_FrontFacing) c = vec3(0.03); diffuseColor.rgb = c; }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRo;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEm;');
    };
    m.customProgramCacheKey = () => 'tempobus'; setupMaterialForCsm(m); return m;
}
function busSign() { const c = document.createElement('canvas'); c.width = 768; c.height = 96; const g = c.getContext('2d'); g.fillStyle = '#040404'; g.fillRect(0, 0, 768, 96); g.fillStyle = '#ffb02e'; g.font = '700 62px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle'; g.fillText('C1  PLACE DU MIX', 24, 50, 720); g.fillStyle = 'rgba(0,0,0,.5)'; for (let x = 0; x < 768; x += 6) g.fillRect(x, 0, 2, 96); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

// --- Vélo -----------------------------------------------------------------------------------
export function bikeGeometry() {
    const L = [], tone = (g, hex) => { const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    const tube = (a, b, r, hex) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), 7), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.applyQuaternion(q); g.translate(...A.add(B).multiplyScalar(0.5).toArray()); L.push([tone(g, hex), 0]); };
    const F = '#ffffff', K = '#141618', Z = 0.53; for (const z of [Z, -Z]) { L.push([tone(new THREE.TorusGeometry(0.335, 0.020, 7, 26).rotateY(Math.PI / 2).translate(0, 0.355, z), '#101113'), 2, 0.355, z], [tone(new THREE.TorusGeometry(0.312, 0.009, 5, 26).rotateY(Math.PI / 2).translate(0, 0.355, z), '#a4a9ad'), 2, 0.355, z]); for (let i = 0; i < 8; i++) { const g = new THREE.BoxGeometry(0.004, 0.62, 0.004).rotateX(i / 8 * Math.PI).translate(0, 0.355, z); L.push([tone(g, '#a4a9ad'), 2, 0.355, z]); } }
    tube([0, 0.30, -0.06], [0, 0.82, -0.20], 0.017, F); tube([0, 0.30, -0.06], [0, 0.80, 0.36], 0.019, F); tube([0, 0.78, -0.19], [0, 0.88, 0.33], 0.016, F); tube([0, 0.95, 0.31], [0, 0.72, 0.39], 0.020, F);
    for (const s of [-0.05, 0.05]) { tube([s, 0.72, 0.39], [s, 0.355, Z], 0.012, F); tube([s, 0.30, -0.06], [s, 0.355, -Z], 0.010, F); tube([s, 0.80, -0.19], [s, 0.355, -Z], 0.009, F); }
    tube([0, 0.82, -0.20], [0, 0.95, -0.235], 0.013, '#a4a9ad'); tube([0, 0.95, 0.31], [0, 1.06, 0.29], 0.014, '#a4a9ad'); tube([-0.29, 1.08, 0.24], [0.29, 1.08, 0.24], 0.012, '#a4a9ad'); for (const s of [-1, 1]) tube([s * 0.29, 1.08, 0.24], [s * 0.27, 1.07, 0.14], 0.016, K);
    L.push([tone(new THREE.SphereGeometry(1, 10, 6).scale(0.075, 0.032, 0.135).translate(0, 0.975, -0.25), K), 0], [tone(new THREE.CylinderGeometry(0.095, 0.095, 0.012, 18).rotateZ(Math.PI / 2).translate(0.05, 0.30, -0.06), '#8e9397'), 0]); tube([-0.14, 0.14, -0.06], [-0.06, 0.14, -0.06], 0.014, K); tube([0.06, 0.46, -0.06], [0.14, 0.46, -0.06], 0.014, K);
    L.push([tone(new THREE.BoxGeometry(0.27, 0.17, 0.20).translate(0, 0.95, 0.46), '#23282a'), 0]); return merge(L);
}

/** Casque jet : coque à la couleur de l'instance, visière fumée. */
function helmetGeometry() {
    const g = new THREE.SphereGeometry(1, 24, 16).scale(0.145, 0.148, 0.170), P = g.attributes.position, c = [];
    for (let i = 0; i < P.count; i++) { const k = P.getZ(i) > 0.085 && P.getY(i) > -0.065 && P.getY(i) < 0.04 ? 0.03 : 1; c.push(k, k, k); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}
// --- Scooter thermique, avec coffre -----------------------------------------------------------
function mopedGeometry() {
    const L = [], tone = (g, hex) => { const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    const F = '#ffffff', K = '#15171a', Z = 0.63, part = (g, hex) => L.push([tone(g, hex), 0]);
    for (const z of [Z, -Z]) L.push([tone(new THREE.TorusGeometry(0.175, 0.068, 8, 20).rotateY(Math.PI / 2).translate(0, 0.243, z), '#0d0e0f'), 2, 0.243, z], [tone(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 8).rotateZ(Math.PI / 2).translate(0, 0.243, z), '#8e9397'), 2, 0.243, z]);
    part(new THREE.BoxGeometry(0.34, 0.07, 0.56).translate(0, 0.30, 0.10), K);
    part(new THREE.BoxGeometry(0.36, 0.62, 0.10).rotateX(-0.30).translate(0, 0.62, 0.47), F); // tablier
    part(new THREE.BoxGeometry(0.20, 0.09, 0.42).translate(0, 0.50, Z + 0.01), F); // garde-boue
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 8).rotateX(-0.28).translate(0, 0.86, 0.45), '#9aa0a4');
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.64, 8).rotateZ(Math.PI / 2).translate(0, 1.11, 0.37), K);
    part(new THREE.SphereGeometry(1, 12, 8).scale(0.10, 0.09, 0.08).translate(0, 0.99, 0.51), '#f4f1d8'); // phare
    for (const x of [-1, 1]) part(new THREE.SphereGeometry(0.035, 8, 6).translate(x * 0.30, 1.17, 0.37), K);
    part(new THREE.SphereGeometry(1, 16, 10).scale(0.20, 0.24, 0.46).translate(0, 0.52, -0.42), F); // flancs arrière
    part(new THREE.BoxGeometry(0.24, 0.09, 0.66).translate(0, 0.74, -0.30), K); // selle
    part(new THREE.BoxGeometry(0.36, 0.28, 0.32).translate(0, 0.95, -0.82), K); part(new THREE.BoxGeometry(0.37, 0.03, 0.33).translate(0, 1.02, -0.82), '#9aa0a4'); // coffre
    part(new THREE.BoxGeometry(0.16, 0.05, 0.04).translate(0, 0.68, -0.90), '#a01616');
    return merge(L);
}

// --- Réseau et conduite --------------------------------------------------------------------
const nk = (x, z) => `${Math.round(x * 2)}_${Math.round(z * 2)}`, CELL = 80, ck = (x, z) => `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`;
function indexRoads(raw) {
    for (const [hw, flags, lat, lanes, ...flat] of raw) { // sens unique 1, pavé 2, desserte 4, couloir de bus 8, pont 16
        if (hw < 1.4) continue; const pts = []; for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]); const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const r = { pts, acc, L: acc[acc.length - 1], hw, lat, one: Boolean(flags & 1), bus: Boolean(flags & 8), slow: flags & 6 ? 0.55 : 1, lanes }; if (r.L < 2) continue; _v.roads.push(r);
        for (const [e, p] of [[0, pts[0]], [1, pts[pts.length - 1]]]) { const k = nk(p[0], p[1]); if (!_v.nodes.has(k)) _v.nodes.set(k, []); _v.nodes.get(k).push([r, e]); }
        const seen = new Set(); for (const p of pts) { const k = ck(p[0], p[1]); if (!seen.has(k)) { seen.add(k); if (!_v.cells.has(k)) _v.cells.set(k, []); _v.cells.get(k).push(r); } }
    }
}
const _o = { x: 0, z: 0, dx: 0, dz: 0 }, _sig = { x: 0, z: 0, dx: 0, dz: 0 }, _cur = { x: 0, z: 0, dx: 0, dz: 0 };
function at(r, s, dir, o = _o) { s = Math.max(0, Math.min(r.L, s)); let i = 1; while (i < r.acc.length - 1 && r.acc[i] < s) i++; const a = r.pts[i - 1], b = r.pts[i], l = r.acc[i] - r.acc[i - 1] || 1, t = (s - r.acc[i - 1]) / l, dx = (b[0] - a[0]) / l * dir, dz = (b[1] - a[1]) / l * dir; o.x = a[0] + (b[0] - a[0]) * t - dz * r.lat; o.z = a[1] + (b[1] - a[1]) * t + dx * r.lat; o.dx = dx; o.dz = dz; return o; }
function nextRoad(r, dir, minHw, v) {
    const p = dir > 0 ? r.pts[r.pts.length - 1] : r.pts[0], q = at(r, dir > 0 ? r.L : 0, dir), opts = (_v.nodes.get(nk(p[0], p[1])) || []).filter(([a, e]) => a !== r && a.hw >= minHw && (!a.bus || v.isBus) && !(a.one && e === 1)); if (!opts.length) return null;
    const w = opts.map(([a, e]) => { const o = at(a, e ? a.L : 0, e ? -1 : 1, { x: 0, z: 0, dx: 0, dz: 0 }), c = o.dx * q.dx + o.dz * q.dz; return c < -0.55 ? 0 : 0.15 + Math.max(0, c) + a.hw * 0.08; }); let t = w.reduce((a, b) => a + b, 0) * rnd(); if (!t) return null;
    for (let i = 0; i < opts.length; i++) { t -= w[i]; if (t <= 0) return [opts[i][0], opts[i][1] ? -1 : 1]; } return null;
}
function spawn(v, x, z, lo, hi, minHw) {
    for (let n = 0; n < 10; n++) { const a = rnd() * 6.283, d = lo + rnd() * (hi - lo), c = _v.cells.get(ck(x + Math.cos(a) * d, z + Math.sin(a) * d)); if (!c) continue; const r = c[Math.floor(rnd() * c.length)]; if (r.hw < minHw || r.L < 8 || (r.bus && !v.isBus)) continue; const dir = r.one || rnd() < 0.5 ? 1 : -1, s = rnd() * r.L, o = at(r, s, dir), q = Math.hypot(o.x - x, o.z - z); if (q < lo * 0.8 || q > hi * 1.1 || [_v.cars, _v.bikes, _v.mopeds].some((list) => list.some((k) => k !== v && k.live && Math.hypot(k.x - o.x, k.z - o.z) < (list === _v.cars && !v.two ? 11 : 6)))) continue; Object.assign(v, { road: r, s, dir, x: o.x, z: o.z, yaw: Math.atan2(o.dx, o.dz), v: v.max * 0.7, live: true, next: null, stuck: 0 }); return true; }
    v.live = false; return false;
}
function drive(v, dt, player, others, ahead, minHw) {
    if (!v.next) v.next = nextRoad(v.road, v.dir, minHw, v);
    const left = v.dir > 0 ? v.road.L - v.s : v.s, reach = ahead + v.v * 0.25; let t; if (left < reach && v.next) { const [r, d] = v.next; t = at(r, d > 0 ? reach - left : r.L - (reach - left), d); } else t = at(v.road, v.s + v.dir * reach, v.dir);
    const want = Math.atan2(t.x - v.x, t.z - v.z), turn = wrap(want - v.yaw); let target = v.max * v.road.slow * (1 - Math.min(0.68, Math.abs(turn) * 1.1)); if (!v.next && left < 14) target = Math.min(target, Math.max(0, left - 3) * 0.6);
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), see = (x, z, gap, w) => { const dx = x - v.x, dz = z - v.z, f = dx * fx + dz * fz; if (f > 0 && f < 26 && Math.abs(dx * fz - dz * fx) < w) target = Math.min(target, Math.max(0, f - gap) * 0.75); };
    if (v.stall > 0) { v.stall -= dt; target = 0; v.stuck = 0; }
    // deux véhicules confondus (arrivés ensemble au même point) : le second laisse partir le premier
    for (const o of others) if (o !== v && o.live && o.uid < v.uid && Math.abs(o.x - v.x) < 1.8 && Math.abs(o.z - v.z) < 1.8) { target = 0; break; }
    if (player) see(player.x, player.z, 6.2, 1.9); for (const o of others) if (o !== v && o.live) see(o.x, o.z, 6.8, 1.7);
    for (const h of _v.walkers) see(h.x, h.z, 4.0, 1.5); // priorité aux piétons engagés sur la chaussée
    if (v.isBus) { // arrêt de bus : on se range, on attend les voyageurs, on repart
        for (const s of busStops()) { const dx = s[0] - v.x, dz = s[1] - v.z, f = dx * fx + dz * fz; if (s === v.served || f < -1 || f > 18 || Math.abs(dx * fz - dz * fx) > 7) continue; target = Math.min(target, Math.max(0, f - 1.0) * 0.55); if (v.v < 0.35 && f < 3.5) { v.dwell = (v.dwell || 0) + dt; v.stuck = 0; if (v.dwell > 7) { v.served = s; v.dwell = 0; } } break; }
    }
    const red = redLightAhead(v.x, v.z, fx, fz); if (red !== null) target = Math.min(target, Math.max(0, red - 3.0) * 0.75);
    // clignotant : annoncé 28 m avant de tourner, maintenu pendant la manœuvre
    let bend = 0;
    if (v.next && left < 28) { const [r, d] = v.next, a = at(r, d > 0 ? Math.min(6, r.L) : Math.max(0, r.L - 6), d, _sig), c = at(v.road, v.s, v.dir, _cur); bend = wrap(Math.atan2(a.dx, a.dz) - Math.atan2(c.dx, c.dz)); }
    if (Math.abs(bend) < 0.55) bend = Math.abs(turn) > 0.3 && v.sig ? v.sig : 0;
    v.sig = bend ? Math.sign(bend) : 0;
    v.brake = target < v.v - 0.4 || v.v < 0.2; v.v += Math.max(-7 * dt, Math.min(2.4 * dt, target - v.v)); v.v = Math.max(0, v.v); v.stuck = v.v < 0.25 ? v.stuck + dt : 0;
    v.yaw += Math.max(-1.5 * dt, Math.min(1.5 * dt, turn * Math.min(1, dt * 4.5))) * Math.min(1, v.v / 2.5); v.x += Math.sin(v.yaw) * v.v * dt; v.z += Math.cos(v.yaw) * v.v * dt; v.s += v.dir * v.v * dt; v.spin = (v.spin + v.v * dt / 0.33) % 6.283;
    if (v.s > v.road.L || v.s < 0) { const over = v.s < 0 ? -v.s : v.s - v.road.L; if (v.next) { [v.road, v.dir] = v.next; v.s = v.dir > 0 ? over : v.road.L - over; v.next = null; } else v.live = false; }
    const o = at(v.road, v.s, v.dir), e = Math.hypot(o.x - v.x, o.z - v.z); if (e > 3.5) { v.x += (o.x - v.x) * dt * 1.5; v.z += (o.z - v.z) * dt * 1.5; } if (v.stuck > 40) v.live = false;
}

function instanced(geo, mat, n, name, color) { const g = geo.clone(), m = new THREE.InstancedMesh(g, mat, n), a = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aSpin', a); m.name = name; m.userData.lodRegistered = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.receiveShadow = true; m.count = 0; if (color) m.setColorAt(0, PAINT[0]); _v.root.add(m); return m; }

export async function loadVehicles(root, ground) {
    _v.root = root; _v.ground = ground;
    try {
        const get = (f) => fetch(`./assets/nantes/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f} HTTP ${r.status}`); return r.json(); }), [streets, parked] = await Promise.all([get('roads'), get('parked')]); indexRoads(streets.net);
        for (let i = 0; i < parked.length; i += 4) { const k = ck(parked[i], parked[i + 1]); if (!_v.parked.has(k)) _v.parked.set(k, []); _v.parked.get(k).push([parked[i], parked[i + 1], parked[i + 2], SHARE[parked[i + 3] % SHARE.length], (parked[i + 3] * 7) % PAINT.length]); }
        for (const kind of KINDS) { const mat = trafficMaterial(kind, _v.night); _v.models.push({ kind, hi: instanced(trafficGeometry(kind, false), mat, 60, `Car_${kind}`, true), lo: instanced(trafficGeometry(kind, true), mat, 130, `Car_${kind}_far`, true) }); _v.models[_v.models.length - 1].hi.castShadow = true; await new Promise((r) => setTimeout(r, 0)); }
        for (let i = 0; i < N_CAR; i++) _v.cars.push({ m: i % 19 === 3 ? TAXI : SHARE[i % SHARE.length], c: i % 19 === 3 ? 8 : (i * 5) % PAINT.length, max: 8.5 + (i % 5) * 0.9, spin: 0, live: false });
        const bm = busMaterial(), det = new THREE.MeshStandardMaterial({ color: '#0c0d0e', roughness: 0.85 }); setupMaterialForCsm(det);
        _v.bus = { a: instanced(busGeometry(...BUS[0]), bm, N_BUS, 'BusA'), b: instanced(busGeometry(...BUS[1]), bm, N_BUS, 'BusB'), j: instanced(new THREE.BoxGeometry(2.2, 2.6, 1.1), det, N_BUS, 'BusJ'), w: instanced(merge([[simpleWheel(0.48, 0.30), 0]]), new THREE.MeshStandardMaterial({ color: '#17191b', roughness: 0.8 }), N_BUS * 6, 'BusW'), s: instanced(new THREE.PlaneGeometry(1.7, 0.22), new THREE.MeshBasicMaterial({ map: busSign() }), N_BUS, 'BusS') }; _v.bus.a.castShadow = _v.bus.b.castShadow = true;
        for (let i = 0; i < N_BUS; i++) _v.buses.push({ isBus: true, max: 8, spin: 0, live: false, trail: [] });
        const bk = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.45 }); bk.onBeforeCompile = (s) => { s.vertexShader = 'attribute vec3 aTone; attribute vec3 aPart; attribute float aSpin; varying vec3 vTone; varying float vF;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position; if (aPart.x > 1.5) { float c = cos(aSpin), n = sin(aSpin); vec2 q = position.yz - aPart.yz; transformed.yz = aPart.yz + vec2(q.x * c - q.y * n, q.x * n + q.y * c); } vTone = aTone; vF = step(0.95, aTone.r);'); s.fragmentShader = 'varying vec3 vTone; varying float vF;\n' + s.fragmentShader.replace('#include <color_fragment>', 'vec3 fc = vec3(0.7);\n#ifdef USE_COLOR\n fc = vColor;\n#endif\n diffuseColor.rgb = mix(vTone, fc, vF);'); }; bk.customProgramCacheKey = () => 'velo'; setupMaterialForCsm(bk);
        _v.bike = instanced(bikeGeometry(), bk, N_BIKE, 'Bikes', true); _v.bike.castShadow = true; for (let i = 0; i < N_BIKE; i++) { _v.bikes.push({ two: true, max: 4.2 + (i % 4) * 0.5, spin: 0, live: false, rider: { matrix: new THREE.Matrix4(), clip: 'sit', outside: true } }); _v.bike.setColorAt(i, new THREE.Color(['#7a1418', '#1d4b43', '#d8dadb', '#1b2d55', '#c28a1c', '#17191b'][i % 6])); }
        _v.moped = instanced(mopedGeometry(), bk, N_MOPED, 'Mopeds', true); _v.moped.castShadow = true;
        const helmet = new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 1, vertexColors: true }); setupMaterialForCsm(helmet);
        _v.helmet = instanced(helmetGeometry(), helmet, N_MOPED, 'Casques', true);
        for (let i = 0; i < N_MOPED; i++) { _v.mopeds.push({ two: true, max: 8.2 + (i % 3) * 0.7, spin: 0, live: false, rider: { matrix: new THREE.Matrix4(), clip: 'sit', outside: true } }); _v.moped.setColorAt(i, PAINT_MOPED[i % PAINT_MOPED.length]); _v.helmet.setColorAt(i, HELMETS[i % HELMETS.length]); }
        _v.cars.concat(_v.buses, _v.bikes, _v.mopeds).forEach((v, i) => { v.uid = i; });
        _v.ready = true;
    } catch (e) { console.warn('[Circulation] réseau indisponible, trafic d\'origine conservé :', e); }
    return _v.ready;
}

export function tickVehicles(dt, player, hour, cam) {
    if (!_v.ready || !cam) return; const w = getDayWeights(hour), late = hour >= 23 || hour < 6, q = getQuality(), low = !q.pipeline, cx = cam.x, cz = cam.z; _v.night.value = Math.min(1, w.night + w.golden * 0.7);
    // heures de pointe le matin et en fin de journée, rues calmes la nuit
    const rush = (hour >= 7.5 && hour < 9.5) || (hour >= 16.5 && hour < 19), flow = late ? 0.25 : (rush ? 1 : (hour >= 21 || hour < 7.5 ? 0.45 : 0.72));
    _v.walkers = getWalkers(); const blink = performance.now() % 700 < 370;
    const nCar = Math.round(N_CAR * (low ? 0.4 : 1) * flow), jump = Math.hypot(cx - _v.px, cz - _v.pz) > 160, slots = _v.models.map(() => [0, 0]);
    const put = (m, x, z, yaw, c, spin, y) => { const M = _v.models[m], far = Math.hypot(x - cx, z - cz) > NEAR * (low ? 0.4 : 1), I = far ? M.lo : M.hi, i = slots[m][far ? 1 : 0]; if (i >= I.instanceMatrix.count) return; slots[m][far ? 1 : 0]++; _d.position.set(x, y, z); _d.rotation.set(0, yaw, 0); _d.updateMatrix(); I.setMatrixAt(i, _d.matrix); I.setColorAt(i, PAINT[c]); I.geometry.attributes.aSpin.array[i] = spin; };
    const others = _v.cars.concat(_v.buses, _v.bikes, _v.mopeds, _v.buses.filter((b) => b.live && b.rx !== undefined).map((b) => ({ live: true, x: b.rx, z: b.rz })));
    _v.cars.forEach((v, i) => { if (i >= nCar) { v.live = false; return; } if (v.live && Math.hypot(v.x - cx, v.z - cz) > FAR + 25) v.live = false; if (!v.live && !spawn(v, cx, cz, jump ? 25 : 110, FAR, 1.7)) return; drive(v, dt, player, others, 5, 1.7); put(v.m, v.x, v.z, v.yaw, v.c, v.spin + (v.brake ? 1000 : 0) + (v.sig && blink ? (v.sig > 0 ? 2000 : 4000) : 0), _v.ground(v.x, v.z)); });
    // Garées : la liste proche n'est refaite que tous les 12 m
    if (Math.hypot(cx - _v.px, cz - _v.pz) > 12) { _v.px = cx; _v.pz = cz; _v.near = []; const R = PARK_R * Math.max(0.45, Math.min(1.2, q.dist)), a = Math.ceil(R / CELL), i0 = Math.floor(cx / CELL), j0 = Math.floor(cz / CELL); for (let i = -a; i <= a; i++) for (let j = -a; j <= a; j++) for (const p of _v.parked.get(`${i0 + i}_${j0 + j}`) || []) { const d = Math.hypot(p[0] - cx, p[1] - cz); if (d < R) _v.near.push([d, p, _v.ground(p[0], p[1])]); } _v.near.sort((A, B) => A[0] - B[0]); }
    for (const [, p, y] of _v.near) put(p[3], p[0], p[1], p[2], p[4], 0, y);
    _v.models.forEach((M, m) => [M.hi, M.lo].forEach((I, k) => { I.count = slots[m][k]; I.visible = I.count > 0; if (I.count) { I.instanceMatrix.needsUpdate = I.instanceColor.needsUpdate = I.geometry.attributes.aSpin.needsUpdate = true; } }));
    // Bus : la remorque suit la trace de la caisse avant
    let nb = 0, nw = 0; const B = _v.bus;
    for (const v of _v.buses) { if (v.live && Math.hypot(v.x - cx, v.z - cz) > FAR + 60) v.live = false; if (!v.live) { v.ryaw = null; v.rx = v.rz = undefined; if (!spawn(v, cx, cz, jump ? 40 : 120, FAR + 30, 2.4)) continue; } drive(v, dt, player, _v.cars.concat(_v.bikes, _v.mopeds), 9, 2.0); const y = _v.ground(v.x, v.z), hx = v.x - Math.sin(v.yaw) * 5.05, hz = v.z - Math.cos(v.yaw) * 5.05; if (v.ryaw == null) v.ryaw = v.yaw; const ox = hx - Math.sin(v.ryaw) * 4.0 , oz = hz - Math.cos(v.ryaw) * 4.0; v.ryaw += wrap(Math.atan2(hx - (v.rx ?? ox), hz - (v.rz ?? oz)) - v.ryaw) * Math.min(1, dt * 8); v.rx = hx - Math.sin(v.ryaw) * 4.0; v.rz = hz - Math.cos(v.ryaw) * 4.0;
        const S = (I, i, x, yy, z, yaw) => { _d.position.set(x, yy, z); _d.rotation.set(0, yaw, 0); _d.updateMatrix(); I.setMatrixAt(i, _d.matrix); }; S(B.a, nb, v.x, y, v.z, v.yaw); S(B.b, nb, v.rx, y, v.rz, v.ryaw); S(B.j, nb, hx, y + 1.62, hz, (v.yaw + v.ryaw) / 2); const f = 4.62; S(B.s, nb, v.x + Math.sin(v.yaw) * f, y + 2.86, v.z + Math.cos(v.yaw) * f, v.yaw);
        for (const [bx, bz, by, off] of [[v.x, v.z, v.yaw, 3.0 - 0.9], [v.x, v.z, v.yaw, -2.9], [v.rx, v.rz, v.ryaw, -1.2]]) for (const s of [-1, 1]) S(B.w, nw++, bx + Math.sin(by) * off + Math.cos(by) * s * 1.10, y + 0.48, bz + Math.cos(by) * off - Math.sin(by) * s * 1.10, by); nb++; }
    for (const [I, n] of [[B.a, nb], [B.b, nb], [B.j, nb], [B.s, nb], [B.w, nw]]) { I.count = n; I.visible = n > 0; I.instanceMatrix.needsUpdate = true; }
    // Vélos, avec un habitant en selle
    let nk2 = 0; const riders = []; for (const v of _v.bikes) { if (v.live && Math.hypot(v.x - cx, v.z - cz) > 130) v.live = false; if (!v.live && !spawn(v, cx, cz, jump ? 12 : 70, 125, 1.7)) continue; drive(v, dt, player, others, 3, 1.7); const y = _v.ground(v.x, v.z); _d.position.set(v.x, y, v.z); _d.rotation.set(0, v.yaw, 0); _d.updateMatrix(); _v.bike.setMatrixAt(nk2, _d.matrix); _v.bike.geometry.attributes.aSpin.array[nk2++] = v.spin; if (Math.hypot(v.x - cx, v.z - cz) < 90) { _d.position.set(v.x - Math.sin(v.yaw) * 0.16, y + 0.47, v.z - Math.cos(v.yaw) * 0.16); _d.updateMatrix(); v.rider.matrix.copy(_d.matrix); riders.push(v.rider); } }
    _v.bike.count = nk2; _v.bike.visible = nk2 > 0; _v.bike.instanceMatrix.needsUpdate = _v.bike.geometry.attributes.aSpin.needsUpdate = true;
    // Scooters et leurs conducteurs casqués
    let nm = 0, nh = 0; const nMoped = Math.round(N_MOPED * (low ? 0.4 : 1) * flow);
    _v.mopeds.forEach((v, i) => {
        if (i >= nMoped) { v.live = false; return; }
        if (v.live && Math.hypot(v.x - cx, v.z - cz) > 150) v.live = false; if (!v.live && !spawn(v, cx, cz, jump ? 18 : 80, 145, 1.7)) return; drive(v, dt, player, others, 4, 1.7);
        const y = _v.ground(v.x, v.z); _d.position.set(v.x, y, v.z); _d.rotation.set(0, v.yaw, 0); _d.updateMatrix(); _v.moped.setMatrixAt(nm, _d.matrix); _v.moped.geometry.attributes.aSpin.array[nm] = v.spin; _v.moped.setColorAt(nm, PAINT_MOPED[i % PAINT_MOPED.length]); nm++;
        if (Math.hypot(v.x - cx, v.z - cz) < 100) {
            const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); _d.position.set(v.x - fx * 0.20, y + 0.30, v.z - fz * 0.20); _d.updateMatrix(); v.rider.matrix.copy(_d.matrix); riders.push(v.rider);
            _d.position.set(v.x - fx * 0.26, y + (v.rider.model?.female ? 1.61 : 1.68), v.z - fz * 0.26); _d.updateMatrix(); _v.helmet.setMatrixAt(nh, _d.matrix); _v.helmet.setColorAt(nh, HELMETS[i % HELMETS.length]); nh++;
        }
    });
    _v.moped.count = nm; _v.moped.visible = nm > 0; _v.helmet.count = nh; _v.helmet.visible = nh > 0;
    if (nm) _v.moped.instanceMatrix.needsUpdate = _v.moped.instanceColor.needsUpdate = _v.moped.geometry.attributes.aSpin.needsUpdate = true;
    if (nh) _v.helmet.instanceMatrix.needsUpdate = _v.helmet.instanceColor.needsUpdate = true;
    setRiders(riders, 'velo');
}

/** Empêche le joueur de traverser les voitures garées : renvoie la position corrigée. */
export function pushOutOfParked(x, z, r, lift = 0) {
    if (!_v.ready) return null; let hit = null; _v.hit = null;
    for (const [d, p] of lift > 1.45 ? [] : _v.near) { if (d > 26) break; const dx = x - p[0], dz = z - p[1]; if (dx * dx + dz * dz > 16) continue; const c = Math.cos(p[2]), s = Math.sin(p[2]), S = trafficShape(KINDS[p[3]]), lx = dx * c - dz * s, lz = dx * s + dz * c, ex = S.half + r - Math.abs(lx), ez = S.len + r - Math.abs(lz); if (ex <= 0 || ez <= 0) continue; const nx = ex < ez ? lx + Math.sign(lx || 1) * ex : lx, nz = ex < ez ? lz : lz + Math.sign(lz || 1) * ez; x = p[0] + nx * c + nz * s; z = p[1] - nx * s + nz * c; hit = { x, z }; }
    // véhicules qui roulent : même règle, au plus près
    const box = (px, pz, yaw, half, len, who, tall = 1.45) => {
        if (lift > tall) return; const dx = x - px, dz = z - pz; if (dx * dx + dz * dz > (len + 2) ** 2) return; const c = Math.cos(yaw), s = Math.sin(yaw), lx = dx * c - dz * s, lz = dx * s + dz * c, ex = half + r - Math.abs(lx), ez = len + r - Math.abs(lz); if (ex <= 0 || ez <= 0) return; const nx = ex < ez ? lx + Math.sign(lx || 1) * ex : lx, nz = ex < ez ? lz : lz + Math.sign(lz || 1) * ez; x = px + nx * c + nz * s; z = pz - nx * s + nz * c; hit = { x, z }; _v.hit = who; };
    for (const v of _v.cars) if (v.live) { const S = trafficShape(KINDS[v.m]); box(v.x, v.z, v.yaw, S.half, S.len, v); }
    for (const b of _v.buses) if (b.live) { box(b.x, b.z, b.yaw, 1.27, 4.8, b, 3.1); if (b.rx !== undefined) box(b.rx, b.rz, b.ryaw, 1.27, 3.7, b, 3.1); }
    for (const b of _v.bikes) if (b.live) box(b.x, b.z, b.yaw, 0.25, 0.85, b);
    for (const b of _v.mopeds) if (b.live) box(b.x, b.z, b.yaw, 0.30, 0.95, b);
    return hit;
}

/** Le véhicule heurté s'arrête, encaisse, puis klaxonne (ou sonne) avant de repartir. */
export function reactToBump(force, fromX, fromZ) {
    const v = _v.hit; _v.hit = null;
    if (!v || force < 1.2) return;
    const fresh = !(v.stall > 0);
    v.stall = 2.2 + Math.random() * 1.6; v.v = 0;
    const d = Math.hypot(v.x - fromX, v.z - fromZ) || 1, k = Math.min(0.5, force * 0.03);
    v.x += (v.x - fromX) / d * k; v.z += (v.z - fromZ) / d * k;
    if (fresh) setTimeout(() => (_v.bikes.includes(v) ? bellSound() : hornSound(1, force > 6)), 260);
}
window._debugVehicles = () => ({ ready: _v.ready, rues: _v.roads.length, voitures: _v.cars.filter((c) => c.live).length, bus: _v.buses.filter((c) => c.live).length, velos: _v.bikes.filter((c) => c.live).length, scooters: _v.mopeds.filter((c) => c.live).length, mopedPos: _v.mopeds.filter((b) => b.live).map((b) => [b.x, b.z, b.yaw]), garees: _v.near.length, vit: _v.cars.filter((c) => c.live).slice(0, 6).map((c) => +c.v.toFixed(1)), busPos: _v.buses.filter((b) => b.live).map((b) => [b.x, b.z, b.yaw]), carPos: _v.cars.filter((b) => b.live).map((b) => [b.x, b.z, b.yaw]), bikePos: _v.bikes.filter((b) => b.live).map((b) => [b.x, b.z, b.yaw]) });
