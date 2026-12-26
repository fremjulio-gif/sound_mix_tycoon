import { THREE } from '../core/libs.js';
import { setRiders } from './crowd.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';
import { HALF, bodyParts, doorsOf as doorsAt, rake, setBodyLight } from './tram-body.js';

/**
 * Tramway nantais (Citadis à 7 caisses, 47 m). La carrosserie vient de tram-body.js ; ici : intérieur, portes, toit,
 * soufflets, pantographe, conduite, stations et son.
 */
// Types : 0 caisse à fenêtres (bogie), 1 caisse à portes, 2 cabine avant, 3 cabine arrière
const LEN = [4.9, 6.6, 8.6, 8.6], ORDER = [2, 0, 1, 0, 1, 0, 3], GAP = 0.34, FLOOR = 0.36;
const V_MAX = 11.8, A_BRAKE = 1.15, A_GO = 0.95, DWELL = 7.5, DETAIL_R = 78, RIDER_R = 46;
export const TRAM_LENGTH = ORDER.reduce((a, k) => a + LEN[k], 0) + GAP * 6;
const _t = { mats: null, geos: {}, night: { value: 0 }, inside: { value: 0.2 }, brake: { value: 0 }, audio: null };
const cached = (k, f) => _t.geos[k] || (_t.geos[k] = f());

const doorsOf = (k) => doorsAt(k, LEN[k]);

// --- Éléments en volume -----------------------------------------------------------
function build(list) { // ['b', x,y,z, sx,sy,sz, couleur, rx, rz] boîte ; ['c', x,y,z, rayon, hauteur, couleur, rx, rz] tube
    const pos = [], nor = [], col = [], c = new THREE.Color();
    for (const e of list) {
        const isB = e[0] === 'b', g0 = isB ? new THREE.BoxGeometry(e[4], e[5], e[6]) : new THREE.CylinderGeometry(e[4], e[4], e[5], 7, 1, true), hex = isB ? e[7] : e[6], rx = (isB ? e[8] : e[7]) || 0, rz = (isB ? e[9] : e[8]) || 0;
        const g = g0.toNonIndexed(); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(e[1], e[2], e[3]); c.set(hex);
        pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
}
/** Places assises et debout d'une caisse, en repère local (yaw 0 = vers l'avant). */
function places(kind) {
    const sit = [], stand = [], L = LEN[kind], X = [-0.90, -0.45, 0.45, 0.90], row = (z, yaw, xs = X) => xs.forEach((x) => sit.push([x, z, yaw]));
    if (kind === 0) { row(-1.78, 0); row(-0.42, Math.PI); row(0.42, 0); row(1.78, Math.PI); stand.push([0.02, 0, 0.4], [-0.05, -1.2, 2.6]); }
    if (kind === 1) { row(-0.80, 0); row(0.80, Math.PI); stand.push([-0.5, 1.9, 1.3], [0.45, 2.2, -1.9], [0.5, -2.0, -1.2], [-0.4, -2.3, 1.8], [0, 2.7, 3.0]); }
    if (kind >= 2) { const z = L / 2 - 6.15; row(z - 0.45, 0, [-0.90, 0.90]); row(z + 0.45, Math.PI, [-0.90, 0.90]); row(L / 2 - 3.35, 0, [-0.90, 0.90]); stand.push([-0.45, L / 2 - 4.7, 1.2], [0.5, L / 2 - 4.5, -2.2], [0.4, L / 2 - 7.6, -1.4], [0, L / 2 - 7.4, 0.3]); }
    return { sit, stand };
}
function interiorGeometry(kind) {
    const L = LEN[kind], A = [], cab = kind >= 2, z0 = -L / 2, z1 = cab ? L / 2 - 2.62 : L / 2, zc = (z0 + z1) / 2, zl = z1 - z0;
    A.push(['b', 0, FLOOR - 0.03, zc, 2.34, 0.06, zl, '#4b5250'], ['b', 0, 2.74, zc, 2.2, 0.04, zl, '#e8ebe9']);
    for (const s of [-1, 1]) A.push(['b', s * 0.86, 2.67, zc, 0.34, 0.12, zl, '#d6dad8', 0, s * 0.35], ['c', s * 0.62, 2.18, zc, 0.016, zl - 0.2, '#e3b81f', Math.PI / 2]);
    const { sit } = places(kind), fab = ['#1f7a5c', '#195f4a', '#2a8f6d'];
    sit.forEach(([x, z, yaw], i) => { const f = Math.cos(yaw), col = fab[i % 3]; A.push(['b', x, FLOOR + 0.43, z, 0.41, 0.07, 0.42, col], ['b', x, FLOOR + 0.77, z - f * 0.235, 0.41, 0.66, 0.055, col, f * -0.10], ['b', x, FLOOR + 1.12, z - f * 0.262, 0.30, 0.05, 0.05, '#e3b81f'], ['b', x, FLOOR + 0.2, z, 0.10, 0.4, 0.30, '#30363a']); });
    for (const d of doorsOf(kind)) for (const dz of [-0.82, 0.82]) for (const s of [-1, 1]) { const z = L / 2 - d + dz; if (z < z1 - 0.1 && z > z0 + 0.1) A.push(['c', s * 0.98, FLOOR + 1.17, z, 0.018, 2.3, '#e3b81f']); }
    for (const d of doorsOf(kind)) A.push(['c', 0, FLOOR + 1.17, L / 2 - d, 0.02, 2.3, '#e3b81f'], ['b', 0.02, FLOOR + 1.15, L / 2 - d + 0.09, 0.13, 0.24, 0.10, '#23292b']);
    if (cab) {
        const f = L / 2;
        A.push(['b', 0, FLOOR - 0.03, f - 1.7, 2.1, 0.06, 1.9, '#2b2f31'], ['b', 0, 1.0, f - 2.62, 2.3, 1.3, 0.05, '#2f3638'], ['b', -0.88, 2.0, f - 2.62, 0.5, 1.45, 0.05, '#2f3638'],
            ['b', 0, 0.92, f - 0.98, 1.75, 0.10, 0.62, '#1c2022', 0.16], ['b', 0, 0.62, f - 0.95, 1.6, 0.55, 0.4, '#181b1d'], ['b', -0.42, 1.10, f - 0.95, 0.34, 0.24, 0.05, '#0c1a22', -0.35], ['b', 0.30, 1.10, f - 0.95, 0.34, 0.24, 0.05, '#0c1a22', -0.35],
            ['b', 0, FLOOR + 0.45, f - 1.86, 0.5, 0.10, 0.48, '#17191b'], ['b', 0, FLOOR + 0.92, f - 2.12, 0.48, 0.85, 0.10, '#17191b', -0.12]);
    }
    return build(A);
}
function glowGeometry(kind) { const L = LEN[kind], cab = kind >= 2, zl = L - (cab ? 2.8 : 0.3), zc = cab ? -1.3 : 0; return build([-0.42, 0.42].map((x) => ['b', x, 2.712, zc, 0.10, 0.02, zl, '#ffffff'])); }
function detailGeometry(kind) {
    const A = [], L = LEN[kind], dk = '#17191a', bog = (z) => { for (const s of [-1, 1]) { A.push(['b', s * 0.95, 0.30, z, 0.12, 0.26, 2.0, '#1b1d1e']); for (const w of [-0.92, 0.92]) A.push(['c', s * 0.74, 0.30, z + w, 0.29, 0.13, '#54585b', 0, Math.PI / 2]); } };
    if (kind === 0) { bog(0); A.push(['b', 0, 3.47, 0, 1.5, 0.14, 3.6, '#39423f'], ['b', 0, 3.57, 0.7, 1.1, 0.10, 1.2, '#2a302e']); }
    if (kind === 1) A.push(['b', 0, 3.46, 0, 1.5, 0.18, 5.2, '#2d3532'], ['b', 0, 3.57, -1.1, 1.2, 0.08, 1.7, '#3b4441']);
    if (kind >= 2) {
        bog(L / 2 - 5.3); A.push(['b', 0, 3.47, -1.0, 1.50, 0.18, 5.4, '#e9ebe9'], ['b', 0, 3.60, -2.2, 1.2, 0.09, 1.8, '#dfe2e0'], ['b', 0, 0.22, L / 2 - 0.95, 1.7, 0.16, 0.7, dk]);
        for (const s of [-1, 1]) A.push(['b', s * 1.27, 2.42, L / 2 - 1.42, 0.16, 0.26, 0.09, dk], ['b', s * 1.20, 2.60, L / 2 - 1.42, 0.10, 0.04, 0.05, dk]);
        // essuie-glace
        A.push(['b', -0.30, 1.76, L / 2 - 0.335, 0.025, 0.95, 0.025, '#0b0c0d', -0.28, -0.32], ['b', -0.10, 1.38, L / 2 - 0.25, 0.10, 0.06, 0.05, '#0b0c0d']);
    }
    return build(A);
}
function pantoGeometry() {
    return build([['b', 0, 3.58, 0, 1.1, 0.08, 1.3, '#202426'], ['b', -0.30, 4.02, -0.42, 0.045, 1.30, 0.045, '#15181a', -0.86], ['b', 0.30, 4.02, -0.42, 0.045, 1.30, 0.045, '#15181a', -0.86],
        ['b', -0.20, 4.72, -0.40, 0.035, 1.20, 0.035, '#15181a', 0.92], ['b', 0.20, 4.72, -0.40, 0.035, 1.20, 0.035, '#15181a', 0.92], ['b', 0, 5.08, 0.02, 1.5, 0.04, 0.06, '#0f1112'], ['b', 0, 5.08, 0.24, 1.5, 0.04, 0.06, '#0f1112'], ['b', 0, 5.03, 0.13, 0.5, 0.05, 0.22, '#1a1d1f']]);
}
function bellowsGeometry() {
    const A = []; for (let i = 0; i < 6; i++) { const w = i % 2 ? 2.14 : 2.28, h = i % 2 ? 2.86 : 2.98, z = (i - 2.5) * 0.075; for (const s of [-1, 1]) A.push(['b', s * w / 2, 0.30 + h / 2, z, 0.06, h, 0.075, i % 2 ? '#090a0a' : '#1b1d1e']); A.push(['b', 0, 0.30 + h, z, w, 0.06, 0.075, '#141617'], ['b', 0, 0.33, z, w, 0.06, 0.075, '#141617']); }
    return build(A);
}
/** Vantaux d'une caisse, réunis par sens de coulissement. h = -1 / +1, side = flanc. */
function leafGeometry(kind, side, h, glass) {
    const L = LEN[kind], A = [], x = side * (HALF - 0.012), G = { pos: [], nor: [], idx: [] };
    for (const d of doorsOf(kind)) {
        const z = L / 2 - d + h * 0.33, y0 = 0.40, y1 = 2.70, w = 0.64, m = '#0a0d0c';
        if (!glass) {
            A.push(['b', x, (y0 + y1) / 2, z - w / 2 + 0.03, 0.035, y1 - y0, 0.06, m], ['b', x, (y0 + y1) / 2, z + w / 2 - 0.03, 0.035, y1 - y0, 0.06, m], ['b', x, y1 - 0.05, z, 0.035, 0.10, w, m], ['b', x, y0 + 0.07, z, 0.035, 0.14, w, m], ['b', x, 1.02, z, 0.036, 0.05, w, m],
                ['b', x + side * 0.012, 1.22, z - h * 0.17, 0.02, 0.09, 0.13, '#cfd4d2'], ['b', x + side * 0.014, 1.66, z + h * 0.06, 0.012, 0.13, 0.10, '#e8ecea'], ['b', x, 1.13, z, 0.037, 0.035, w, '#9aa09e']);
        } else {
            const o = G.pos.length / 3; G.pos.push(x, y0, z - w / 2, x, y0, z + w / 2, x, y1, z + w / 2, x, y1, z - w / 2); for (let i = 0; i < 4; i++) G.nor.push(side, 0, 0);
            G.idx.push(...(side > 0 ? [o, o + 2, o + 1, o, o + 3, o + 2] : [o, o + 1, o + 2, o, o + 2, o + 3]));
        }
    }
    if (!glass) return build(A);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3)); g.setIndex(G.idx); return g;
}

// --- Textures --------------------------------------------------------------------------
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
/** Logo fictif « sonolib » : écriture liée, le premier o émet deux ondes sonores. */
function logoTexture(num) {
    return tex(512, 640, (g, W) => {
        g.clearRect(0, 0, W, 640); g.strokeStyle = g.fillStyle = '#10372c'; g.lineWidth = 15; g.lineCap = g.lineJoin = 'round';
        const y = 210, r = 27; let x = 62; const p = new Path2D();
        p.moveTo(x + 22, y - 24); p.bezierCurveTo(x - 12, y - 42, x - 24, y - 2, x + 6, y + 2); p.bezierCurveTo(x + 34, y + 8, x + 18, y + 42, x - 20, y + 24); x += 62; // s
        p.moveTo(x + r, y); p.arc(x, y, r, 0, 6.29); x += 48; // o
        p.moveTo(x, y + 28); p.lineTo(x, y - 24); p.bezierCurveTo(x + 14, y - 40, x + 46, y - 38, x + 46, y - 4); p.lineTo(x + 46, y + 28); x += 92; // n
        p.moveTo(x + r, y); p.arc(x, y, r, 0, 6.29); x += 50; // o
        p.moveTo(x, y - 82); p.lineTo(x, y + 14); p.quadraticCurveTo(x + 2, y + 30, x + 16, y + 26); x += 44; // l
        p.moveTo(x, y - 24); p.lineTo(x, y + 28); x += 32; // i
        p.moveTo(x, y - 82); p.lineTo(x, y + 26); p.moveTo(x + 54, y); p.arc(x + 27, y, r, 0, 6.29); // b
        g.stroke(p); g.beginPath(); g.arc(x - 32, y - 52, 9, 0, 7); g.fill();
        g.lineWidth = 9; g.strokeStyle = '#1fae63'; for (const q of [46, 64]) { g.beginPath(); g.arc(124, y, q, -2.3, -0.85); g.stroke(); }
        g.font = '500 25px Outfit, Futura, sans-serif'; g.textAlign = 'center'; g.fillText('Bounce City Mobilités', W / 2, y + 82);
        g.font = '700 92px Outfit, Futura, sans-serif'; g.fillText(num, W / 2 - 20, 560);
    });
}
/** Girouette à LED blanches, trame de points. */
function signTexture(code, dest) {
    return tex(768, 128, (g, W, H) => {
        g.fillStyle = '#020303'; g.fillRect(0, 0, W, H); g.fillStyle = '#f4fbff'; g.textBaseline = 'middle'; g.font = '700 84px ui-monospace, Menlo, monospace'; g.fillText(code.replace('T', ''), 26, 68); g.fillText(dest, 128, 68, W - 150);
        g.fillStyle = 'rgba(0,0,0,.62)'; for (let x = 0; x < W; x += 7) g.fillRect(x, 0, 2, H); for (let y = 0; y < H; y += 7) g.fillRect(0, y, W, 2);
    });
}
function mats() {
    if (_t.mats) return _t.mats;
    const inside = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05 });
    inside.onBeforeCompile = (s) => { s.uniforms.uInside = _t.inside; s.fragmentShader = 'uniform float uInside;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.95, 0.86) * uInside;'); };
    inside.customProgramCacheKey = () => 'citadis-inside';
    const M = _t.mats = {
        inside, detail: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3 }), leafGlass: new THREE.MeshStandardMaterial({ color: '#05100d', roughness: 0.04, metalness: 0.1, transparent: true, depthWrite: false, opacity: 0.86, envMapIntensity: 1.2 }), glow: new THREE.MeshBasicMaterial({ color: '#fff3dc' }),
        logo: [401, 403, 405, 408, 411, 414, 417, 420].map((n) => new THREE.MeshStandardMaterial({ map: logoTexture(String(n)), transparent: true, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }))
    };
    M.leafGlass.side = THREE.DoubleSide;
    setupMaterialForCsm(M.inside); setupMaterialForCsm(M.detail);
    return M;
}

// Destinations dans l'univers Bounce City
const DEST = { T1: ['BEAUBEAT', 'STEREONOX'], T2: ['GARE DU SYNTH', 'TOUR 44'], T3: ['PLACE DU MIX', "L'ERDE NORD"] };
let _count = 0;

export function buildTram(root, line, accentHex) {
    const M = mats(), accent = '#' + new THREE.Color(accentHex).getHexString(), dest = DEST[line] || DEST.T1, id = _count++;
    const cars = [], leaves = [], all = [], close = [], shells = [], riders = [];
    ORDER.forEach((kind, i) => {
        const L = LEN[kind], g = new THREE.Group(), inner = new THREE.Group(); g.name = `Tram_${line}_${i}`; g.add(inner); root.add(g); all.push(g);
        if (kind === 3) inner.rotation.y = Math.PI;
        const add = (geo, mat, o = {}) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; Object.assign(m, o); inner.add(m); return m; };
        const near_ = (...a) => { const m = add(...a); close.push(m); return m; };
        for (const part of bodyParts(kind, L, i === 1 || i === 5, accent)) {
            const body = add(part.geo, part.far, { castShadow: true }); body.userData.near = part.near; body.userData.far = part.far; shells.push(body);
            near_(part.geo, part.inner); near_(part.geo, part.glass, { renderOrder: 3 });
        }
        add(cached(`det${kind}`, () => detailGeometry(kind)), M.detail);
        near_(cached(`int${kind}`, () => interiorGeometry(kind)), M.inside); near_(cached(`glow${kind}`, () => glowGeometry(kind)), M.glow);
        const right = kind === 3 ? 1 : -1; // flanc côté quai dans le repère de la caisse
        if (doorsOf(kind).length) for (const side of [-1, 1]) for (const h of [-1, 1]) {
            const k = `${kind}${side}${h}`, f = near_(cached(`lf${k}`, () => leafGeometry(kind, side, h, false)), M.detail), q = near_(cached(`lg${k}`, () => leafGeometry(kind, side, h, true)), M.leafGlass, { renderOrder: 4 });
            if (side === right) leaves.push({ m: f, h, side }, { m: q, h, side });
        }
        if (i === 3) add(cached('panto', pantoGeometry), M.detail);
        if (kind >= 2) {
            for (const s of [-1, 1]) { const p = add(cached('logo', () => new THREE.PlaneGeometry(1.12, 1.40)), M.logo[id % M.logo.length], { renderOrder: 2 }); p.position.set(s * (HALF + 0.006), 0.95, L / 2 - 1.70); p.rotation.y = s * Math.PI / 2; }
            const sg = near_(cached('sign', () => new THREE.PlaneGeometry(1.35, 0.225)), new THREE.MeshBasicMaterial({ map: signTexture(line, dest[kind === 2 ? 0 : 1]) }));
            sg.material.color.setScalar(1.7); sg.position.set(0, 2.72, L / 2 - rake(2.72) - 0.17); sg.rotation.x = -0.28;
        }
        const P = places(kind);
        P.sit.forEach((p) => { if (Math.random() < 0.36) riders.push({ inner, x: p[0], z: p[1], yaw: p[2], clip: 'sit' }); });
        P.stand.forEach((p) => { if (Math.random() < 0.5) riders.push({ inner, x: p[0], z: p[1], yaw: p[2] + (Math.random() - 0.5), clip: 'idle' }); });
        if (kind === 2) riders.push({ inner, x: 0, z: L / 2 - 1.84, yaw: 0, clip: 'sit' });
        cars.push({ g, len: L, kind });
    });
    const bellows = [0, 1, 2, 3, 4, 5].map(() => { const b = new THREE.Mesh(cached('bel', bellowsGeometry), M.detail); b.castShadow = true; root.add(b); all.push(b); return b; });
    return { cars, bellows, leaves, parts: all, carMid: cars[3].g, close, shells, riders, detailed: null, v: 0, open: 0, dwell: 0, bell: 0 };
}

const _w = new THREE.Vector3(), _pos = new THREE.Vector3(), _rot = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _loc = new THREE.Matrix4(), _y = new THREE.Vector3(0, 1, 0);
/** Caisse de tram contenant ce point (marge r), en repère local ; null sinon. */
function carAt(x, z, r) {
    for (const t of _t.trams || []) for (const c of t.cars) {
        const p = c.g.position, dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > 49) continue;
        const a = c.g.rotation.y, cs = Math.cos(a), sn = Math.sin(a), lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) < HALF + 0.05 + r && Math.abs(lz) < c.len / 2 + GAP / 2 + r * 0.3) return { p, cs, sn, lx, lz };
    }
    return null;
}
/** Les rames sont solides : renvoie la position du joueur repoussée sur le côté. */
export function pushOutOfTrams(x, z, r) {
    const h = carAt(x, z, r); if (!h) return null; const nx = (h.lx < 0 ? -1 : 1) * (HALF + 0.06 + r);
    return { x: h.p.x + nx * h.cs + h.lz * h.sn, z: h.p.z - nx * h.sn + h.lz * h.cs };
}
/** La caméra passe au-dessus du toit au lieu de traverser la rame (elle semblait alors transparente). */
export function liftAboveTram(v) { const h = carAt(v.x, v.z, 0.55); if (h && v.y < h.p.y + 4.4) v.y = h.p.y + 4.4; }

/** Intérieur, vitrages, vantaux et voyageurs seulement pour les rames proches de la caméra. */
export function updateTramDetail(trams, cam) {
    _t.trams = trams;
    if (!cam) return;
    const list = []; let slow = 0, best = 1e9;
    for (const t of trams) {
        let d = 1e9; for (const c of t.cars) d = Math.min(d, Math.hypot(c.g.position.x - cam.x, c.g.position.z - cam.z));
        const seen = d < 520; if (seen !== t.seen) { t.seen = seen; t.parts.forEach((o) => { o.visible = seen; }); }
        if (!seen) { continue; }
        const on = d < DETAIL_R + (t.detailed ? 8 : 0);
        if (on !== t.detailed) { t.detailed = on; t.close.forEach((m) => { m.visible = on; }); t.shells.forEach((m) => { m.material = on ? m.userData.near : m.userData.far; m.castShadow = on; }); t.bellows.forEach((b) => { b.castShadow = on; }); }
        if (d < best) { best = d; slow = t.braking ? 1 : 0; }
        if (d < RIDER_R) {
            t.cars.forEach((c) => c.g.updateMatrixWorld(true));
            for (const r of t.riders) {
                _w.setFromMatrixPosition(r.inner.matrixWorld); if (Math.hypot(_w.x - cam.x, _w.z - cam.z) > RIDER_R) continue;
                _pos.set(r.x, FLOOR + 0.005, r.z); _rot.setFromAxisAngle(_y, r.yaw); r.matrix = r.matrix || new THREE.Matrix4(); r.matrix.multiplyMatrices(r.inner.matrixWorld, _loc.compose(_pos, _rot, _one)); list.push(r);
            }
        }
    }
    _t.brake.value += (slow - _t.brake.value) * 0.15;
    setBodyLight(_t.night.value, _t.brake.value);
    setRiders(list);
}

/** Abscisses des stations d'une ligne : quais projetés sur l'axe, quais jumeaux regroupés. */
export function projectStops(pts, stops) {
    const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const d = [];
    for (const [x, z] of stops) {
        let best = 9, at = -1;
        for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), q = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
            if (q < best) { best = q; at = acc[i - 1] + (acc[i] - acc[i - 1]) * t; }
        }
        if (at > 25 && at < acc[acc.length - 1] - 25) d.push(at);
    }
    d.sort((a, b) => a - b);
    const out = []; for (const v of d) { const l = out[out.length - 1]; if (l && v - l[0] < 60) { l.push(v); } else out.push([v]); }
    return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

/** Avance la rame et place les caisses. `rail(dist)` → {x, y, z, yaw} sur la voie de droite. */
export function tickTram(tr, dt, rail, player) {
    const dir = tr.dir, half = TRAM_LENGTH / 2;
    let target = V_MAX;
    if (tr.dwell > 0) {
        tr.dwell -= dt; tr.v = 0; target = 0; tr.braking = true;
        const want = tr.dwell > 1.6 && tr.dwell < DWELL - 0.6 ? 1 : 0;
        if (want === 0 && tr.open > 0.98 && tr.dwell <= 1.6) tramSound(tr, 'chime');
        tr.open += Math.max(-dt / 1.1, Math.min(dt / 1.1, want - tr.open));
    } else {
        tr.open = Math.max(0, tr.open - dt);
        let next = null;
        for (const s of tr.stopDists) { const ahead = (s - tr.dist) * dir; if (ahead > -0.6 && s !== tr.lastStop && (next === null || ahead < next[0])) next = [ahead, s]; }
        const end = dir > 0 ? tr.len - half - 1 - tr.dist : tr.dist - half - 1;
        const d = Math.max(0, Math.min(next ? next[0] : Infinity, end));
        target = Math.min(target, Math.sqrt(2 * A_BRAKE * Math.max(0, d - 0.15)));
        const a = rail(tr.dist + dir * half), b = rail(tr.dist + dir * (half + 16)); let bend = Math.abs(b.yaw - a.yaw) % (Math.PI * 2); if (bend > Math.PI) bend = Math.PI * 2 - bend;
        target = Math.min(target, V_MAX - Math.min(7.5, bend * 11));
        if (player) { // piéton ou voiture sur la voie : sonnette et freinage
            const dx = player.x - a.x, dz = player.z - a.z, f = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw), l = Math.abs(dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw));
            if (f > -1 && f < 30 && l < 2.2) { target = Math.min(target, Math.max(0, (f - 4) * 0.55)); if (tr.bell <= 0) { tramSound(tr, 'bell'); tr.bell = 2.4; } }
        }
        tr.bell -= dt;
        tr.braking = target < tr.v - 0.05;
        tr.v += Math.max(-2.6 * dt, Math.min(A_GO * dt, target - tr.v)); tr.v = Math.max(0, tr.v);
        tr.dist += dir * tr.v * dt;
        if (d < 0.5 && tr.v < 0.9) {
            if (next && next[0] <= end) { tr.dwell = DWELL; tr.lastStop = next[1]; }
            else { tr.dir = -dir; tr.lastStop = null; tr.dwell = 4; tr.v = 0; }
        }
    }
    let s = half;
    const ends = [];
    for (const c of tr.cars) {
        const f = rail(tr.dist + tr.dir * s), r = rail(tr.dist + tr.dir * (s - c.len)), h = Math.hypot(f.x - r.x, f.z - r.z) || 1;
        c.g.position.set((f.x + r.x) / 2, (f.y + r.y) / 2, (f.z + r.z) / 2);
        c.g.rotation.set(-Math.atan2(f.y - r.y, h), Math.atan2(f.x - r.x, f.z - r.z), 0, 'YXZ');
        ends.push([f, r]); s -= c.len + GAP;
    }
    tr.bellows.forEach((b, i) => { const p = ends[i][1], q = ends[i + 1][0]; b.position.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2); b.rotation.y = (Math.atan2(p.x - q.x, p.z - q.z)); });
    const o = tr.open * tr.open * (3 - 2 * tr.open), out = Math.min(1, o * 5) * 0.075;
    for (const l of tr.leaves) l.m.position.set(l.side * out, 0, l.h * o * 0.62);
}

export function setTramLight(hour) {
    const w = getDayWeights(hour); _t.night.value = Math.min(1, w.night + w.golden * 0.6);
    if (_t.mats) _t.mats.leafGlass.opacity = 0.88 - 0.30 * _t.night.value;
    _t.inside.value = 0.16 + _t.night.value * 0.55;
    if (_t.mats) _t.mats.glow.color.set('#fff3dc').multiplyScalar(1.1 + _t.night.value * 1.6);
}

// --- Sons synthétisés : aucun fichier à charger ---------------------------------------
const volume = () => (window._teaserActive || window.activeStudioLocation !== 'city' ? 0 : (window.masterVolume ?? 1) * (window.sfxVolume ?? 0.5));
function audio() {
    const ctx = window._gameAudioCtx; if (!ctx || ctx.state !== 'running') return null;
    if (_t.audio && _t.audio.ctx === ctx) return _t.audio;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let b = 0; for (let i = 0; i < len; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 9; }
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; n.connect(f).connect(out); n.start();
    const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'triangle'; og.gain.value = 0.05; o.connect(og).connect(out); o.start();
    return (window._tramAudio = _t.audio = { ctx, out, f, o, og });
}
/** Roulement et moteur de la rame la plus proche ; se coupe seul si la ville n'est plus affichée. */
export function updateTramAudio(trams, listener) {
    const A = audio(); if (!A || !listener) return;
    let best = null, bd = 70;
    for (const t of trams) for (const c of t.cars) { const d = Math.hypot(c.g.position.x - listener.x, c.g.position.z - listener.z); if (d < bd) { bd = d; best = t; } }
    const now = A.ctx.currentTime, g = best ? volume() * Math.pow(1 - bd / 70, 2) * (0.06 + 0.5 * best.v / V_MAX) : 0;
    A.out.gain.cancelScheduledValues(now); A.out.gain.setTargetAtTime(g, now, 0.12); A.out.gain.setTargetAtTime(0, now + 0.5, 0.15);
    if (best) { A.f.frequency.setTargetAtTime(160 + best.v * 75, now, 0.2); A.o.frequency.setTargetAtTime(70 + best.v * 52, now, 0.15); best.near = bd; }
    for (const t of trams) if (t !== best) t.near = 999;
}
function tramSound(tr, kind) {
    const A = audio(); if (!A || !(tr.near < 60)) return;
    const { ctx } = A, k = volume() * Math.pow(1 - tr.near / 60, 1.5) * 0.35, t0 = ctx.currentTime;
    const tone = (f, at, len, amp) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(k * amp, t0 + at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len); o.connect(g).connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.05); };
    if (kind === 'bell') for (const at of [0, 0.22]) { tone(1180, at, 0.7, 1); tone(2790, at, 0.35, 0.4); tone(4120, at, 0.2, 0.2); }
    else for (let i = 0; i < 4; i++) tone(i % 2 ? 880 : 1108, i * 0.2, 0.16, 0.5);
}
