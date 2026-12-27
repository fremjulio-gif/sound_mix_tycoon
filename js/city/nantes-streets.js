import { THREE } from '../core/libs.js';
import { getQuality } from '../core/quality.js';
import { addGroundDetail, applyScan, getPaving, makeLawnMaterial } from './city-materials.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { loadRoadFurniture, updateRoadFurniture } from './road-furniture.js';

/**
 * Sol des rues (scripts/build_roads.mjs, d'après OpenStreetMap © contributeurs OSM et l'IGN).
 * Par carreaux de 12,5 m : trottoir au niveau du terrain, chaussée DROP plus bas, bordure de granit entre les deux,
 * puis marquages, rues pavées, pistes cyclables et plateforme du tram. Les carreaux remplacent ceux du terrain.
 */
const CELL = 200, STEP = 5, DROP = 0.13, HALF = 1400, TILE = 12.5, NT = 224;
const KINDS = ['walk', 'road', 'old', 'cobble', 'cycle', 'bed', 'lawn', 'curb', 'slab', 'paint', 'groove', 'rail'];
const _s = { cells: [], mats: null, ready: false, raw: null, at: null, mask: { value: null }, maskOn: { value: 0 } };

export const areStreetsReady = () => _s.ready;
export function getStreetMaterials() { return _s.mats; }
/** Distance au bord de chaussée, pour que les pelouses n'empiètent pas sur les rues. */
export const roadMaskUniforms = { uRoadMask: _s.mask, uRoadMaskOn: _s.maskOn };

/** Profondeur de la chaussée sous le trottoir (m), ou -1 hors chaussée. Lue dans les triangles affichés. */
export function roadDrop(x, z) {
    if (!_s.at) return -1;
    const i = Math.floor((x + HALF) / TILE), j = Math.floor((z + HALF) / TILE); if (i < 0 || j < 0 || i >= NT || j >= NT) return -1;
    let o = _s.at[j * NT + i]; if (o < 0) return -1;
    const R = _s.raw, u = (x + HALF - i * TILE) * 20, v = (z + HALF - j * TILE) * 20; o += 9 + R[o + 4] * 3 + R[o + 5] * 3 + 0; const head = _s.at[j * NT + i], nv = R[head + 6], nt = R[head + 7], t0 = o + nv * 3;
    for (let k = 0; k < nt; k++) {
        const a = o + R[t0 + k * 3] * 3, b = o + R[t0 + k * 3 + 1] * 3, c = o + R[t0 + k * 3 + 2] * 3, ax = R[a], az = R[a + 1], bx = R[b] - ax, bz = R[b + 1] - az, cx = R[c] - ax, cz = R[c + 1] - az, D = bx * cz - bz * cx; if (!D) continue;
        const p = u - ax, q = v - az, s = (p * cz - q * cx) / D, t = (bx * q - bz * p) / D; if (s < -1e-3 || t < -1e-3 || s + t > 1.001) continue;
        return DROP * (R[a + 2] * (1 - s - t) + R[b + 2] * s + R[c + 2] * t) / 255;
    }
    return -1;
}

function materials(walkMat) {
    const asphalt = getPaving('asphalt'), sett = getPaving('sett');
    const mk = (o) => new THREE.MeshStandardMaterial({ metalness: 0.03, ...o });
    const off = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const m = {
        road: addGroundDetail(mk({ color: '#a2a4a8', map: asphalt.map, bumpMap: asphalt.bumpMap, bumpScale: 0.7, roughness: 0.86 }), 1, { tile: asphalt.tile, scan: true }),
        old: addGroundDetail(mk({ color: '#b3b2b1', map: sett.map, bumpMap: sett.bumpMap, bumpScale: 1.3, roughness: 0.84, ...off(-2) }), 0, { tile: 1.9, scan: true }),
        cobble: addGroundDetail(mk({ color: '#b3b2b1', map: sett.map, bumpMap: sett.bumpMap, bumpScale: 1.3, roughness: 0.84, ...off(-2) }), 0, { tile: sett.tile }),
        cycle: addGroundDetail(mk({ color: '#9a918a', map: asphalt.map, bumpMap: asphalt.bumpMap, bumpScale: 0.4, roughness: 0.84, ...off(-2) }), 0, { tile: asphalt.tile }),
        curb: addGroundDetail(mk({ color: '#c9c7c2', map: granite(), vertexColors: true, roughness: 0.82, ...off(-3) })),
        walk: walkMat,
        paint: paintMaterial(),
        bed: addGroundDetail(mk({ color: '#a9a8a6', map: sett.map, bumpMap: sett.bumpMap, bumpScale: 1.0, roughness: 0.86, ...off(-4) }), 0, { tile: sett.tile }),
        lawn: makeLawnMaterial(-4),
        groove: mk({ color: '#26231f', roughness: 0.9, ...off(-5) }),
        rail: new THREE.MeshStandardMaterial({ color: '#9da0a4', roughness: 0.26, metalness: 0.92, ...off(-6) })
    };
    m.slab = m.curb;
    applyScan(m.road, 'bitume', { normal: 1.1, tint: '#8b8e92' }); applyScan(m.old, 'paves', { normal: 1.0, tint: '#8e929b' });
    applyScan(m.cobble, 'paves2', { normal: 1.0, tint: '#b4b2ae' }); applyScan(m.bed, 'paves2', { normal: 0.8, tint: '#8f9092' });
    KINDS.forEach((k) => k !== 'walk' && setupMaterialForCsm(m[k]));
    return m;
}

/** Peinture routière : planche de pictogrammes 4 x 4, usée au passage des roues. */
function paintMaterial() {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S * 4; const g = c.getContext('2d'); g.fillStyle = g.strokeStyle = '#fff'; g.lineJoin = g.lineCap = 'round';
    const at = (k, f) => { g.save(); g.translate((k % 4) * S, Math.floor(k / 4) * S); f(); g.restore(); };
    at(0, () => g.fillRect(0, 0, S, S));
    at(2, () => { g.lineWidth = 15; const o = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); }; o(62, 168, 44); o(194, 168, 44); g.beginPath(); g.moveTo(62, 168); g.lineTo(98, 88); g.lineTo(168, 88); g.lineTo(122, 168); g.closePath(); g.moveTo(122, 168); g.lineTo(92, 74); g.moveTo(76, 66); g.lineTo(108, 66); g.moveTo(194, 168); g.lineTo(160, 58); g.lineTo(188, 50); g.stroke(); });
    const text = (t, px) => { g.font = `800 ${px}px Outfit, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, S / 2, S / 2 + 6, S - 14); };
    at(3, () => text('BUS', 150)); at(4, () => { g.lineWidth = 15; g.beginPath(); g.arc(S / 2, S / 2, 112, 0, 7); g.stroke(); text('30', 140); });
    const head = (x, y, a) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -46); g.lineTo(44, 34); g.lineTo(-44, 34); g.closePath(); g.fill(); g.restore(); };
    const up = (x = 128) => { g.fillRect(x - 13, 84, 26, 166); head(x, 50, 0); }, side = (d, x = 128) => { g.lineWidth = 26; g.lineCap = 'butt'; g.beginPath(); g.moveTo(x, 250); g.lineTo(x, 150); g.quadraticCurveTo(x, 108, x + d * 42, 108); g.stroke(); head(x + d * 72, 108, d * Math.PI / 2); };
    at(5, () => up()); at(6, () => side(-1, 158)); at(7, () => side(1, 98)); at(8, () => { up(168); side(-1, 168); }); at(9, () => { up(88); side(1, 88); });
    at(10, () => { for (let i = 0; i < 4; i++) for (let j = 0; j < 24; j++) { g.beginPath(); g.ellipse(32 + i * 64 + (j % 2 ? 0 : 0), 5.3 + j * 10.7, 19, 3.2, 0, 0, 7); g.fill(); } });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ color: '#d3d1c9', map: t, alphaTest: 0.35, roughness: 0.66, metalness: 0, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    m.onBeforeCompile = (sh) => {
        sh.vertexShader = 'varying vec3 vGW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = `varying vec3 vGW; float ph(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
            float pn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(ph(i), ph(i+vec2(1,0)), f.x), mix(ph(i+vec2(0,1)), ph(i+vec2(1,1)), f.x), f.y); }
            ` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            { vec2 p = vGW.xz; float zone = pn(p * 0.06 + 11.0), w = pn(p * 9.0) * 0.55 + pn(p * 31.0) * 0.45, near = clamp(1.3 - length(fwidth(p)) * 26.0, 0.0, 1.0), old = smoothstep(0.30, 0.85, zone);
              diffuseColor.a *= 1.0 - near * smoothstep(0.86 - old * 0.34, 0.90 - old * 0.30, w); diffuseColor.rgb *= mix(1.0, 0.62, old) * (0.90 + 0.16 * pn(p * 3.0)); }`);
    };
    m.customProgramCacheKey = () => 'road-paint'; return m;
}
function granite() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d'); g.fillStyle = '#a29d94'; g.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 2600; i++) { const v = (i * 7919) % 100; g.fillStyle = v > 50 ? 'rgba(255,252,245,.14)' : 'rgba(30,28,25,.16)'; g.fillRect((i * 73) % 256, (i * 151) % 64, 2, 2); }
    g.fillStyle = 'rgba(35,32,28,.75)'; g.fillRect(0, 0, 3, 64);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

class Strip {
    constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
    /** Bande entre deux profils transversaux successifs. */
    row(verts, link) {
        const o = this.p.length / 3, k = verts.length;
        for (const [x, y, z, nx, ny, nz, u, v, c] of verts) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(c, c, c); }
        if (link) for (let j = 0; j < k - 1; j += 2) { const a = o - k + j, b = a + 1, d = o + j, e = d + 1; this.i.push(a, d, b, b, d, e); }
    }
    geometry() {
        if (!this.i.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
        g.setIndex(this.i);
        faceUp(g);
        g.computeBoundingSphere();
        return g;
    }
}
/** Oriente chaque triangle du côté de sa normale stockée. */
function faceUp(g) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
        const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        if ((uy * vz - uz * vy) * n[a] + (uz * vx - ux * vz) * n[a + 1] + (ux * vy - uy * vx) * n[a + 2] < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    }
}

/** Échantillonne l'axe : positions + normales à onglet, tous les STEP mètres et à chaque sommet. */
function sampler(flat) {
    const pts = []; for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
    const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const dir = pts.slice(1).map((b, i) => { const a = pts[i], l = acc[i + 1] - acc[i] || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
    const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.5;
    const nrm = pts.map((_, i) => {
        const a = dir[i - 1] || (closed ? dir[dir.length - 1] : dir[0]), b = dir[i] || (closed ? dir[0] : dir[dir.length - 1]);
        let x = a[0] + b[0], z = a[1] + b[1]; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
        const k = 1 / Math.max(0.55, x * a[0] + z * a[1]); return [-z * k, x * k];
    });
    const L = acc[acc.length - 1];
    const at = (s) => {
        let i = 1; while (i < acc.length - 1 && acc[i] < s) i++;
        const l = acc[i] - acc[i - 1] || 1, t = Math.max(0, Math.min(1, (s - acc[i - 1]) / l)), a = pts[i - 1], b = pts[i], d = dir[i - 1], m = [-d[1], d[0]];
        // l'onglet ne s'applique qu'au voisinage du sommet
        const n = t < 1e-3 ? nrm[i - 1] : (t > 1 - 1e-3 ? nrm[i] : m);
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, n[0], n[1], d[0], d[1]];
    };
    const stops = (s0, s1) => {
        const out = [s0]; for (const a of acc) if (a > s0 + 0.05 && a < s1 - 0.05) out.push(a); out.push(s1);
        const fine = [out[0]]; for (let i = 1; i < out.length; i++) { const n = Math.ceil((out[i] - out[i - 1]) / STEP); for (let k = 1; k <= n; k++) fine.push(out[i - 1] + (out[i] - out[i - 1]) * k / n); }
        return fine;
    };
    return { L, at, stops };
}

/** Plateforme de tram pavée + rails à gorge, au ras du sol, d'un seul tenant. */
function buildTracks(routes, deck, cellAt) {
    for (const [flat, grass] of routes) {
        const S = sampler(flat), n = Math.max(1, Math.round(S.L / CELL));
        for (let part = 0; part < n; part++) {
            const a = S.L * part / n, b = S.L * (part + 1) / n, m = S.at((a + b) / 2), c = cellAt(m[0], m[1]);
            const cuts = [a, ...grass.flat().filter((g) => g > a + 0.1 && g < b - 0.1), b];
            for (let q = 1; q < cuts.length; q++) S.stops(cuts[q - 1], cuts[q]).forEach((s, k) => {
                const mid = (cuts[q - 1] + cuts[q]) / 2, soft = grass.some(([g0, g1]) => mid > g0 && mid < g1);
                const [x, z, nx, nz] = S.at(s), P = (d, dy, u, v) => { const px = x + nx * d, pz = z + nz * d; return [px, deck(px, pz) + dy, pz, 0, 1, 0, u, v, 0.62]; };
                const y = soft ? 0.015 : 0; c[soft ? 'lawn' : 'bed'].row([P(-3.15, y, 0, s), P(0, y, 0.5, s), P(0, y, 0.5, s), P(3.15, y, 1, s)], k > 0);
                c.curb.row([P(-3.37, 0.012, s, 0.2), P(-3.15, 0.012, s, 0.8), P(3.15, 0.012, s, 0.2), P(3.37, 0.012, s, 0.8)], k > 0);
                const r = [], g = []; for (const o of [-2.37, -0.93, 0.93, 2.37]) { r.push(P(o - 0.035, 0.026, 0, s), P(o + 0.035, 0.026, 1, s)); g.push(P(o - (soft ? 0.15 : 0.09), 0.021, 0, s), P(o + (soft ? 0.15 : 0.09), 0.021, 1, s)); }
                c.rail.row(r, k > 0); c.groove.row(g, k > 0);
                if (!soft) { const slab = []; for (const o of [-2.37, -0.93, 0.93, 2.37]) slab.push(P(o - 0.24, 0.016, 0.2, s), P(o - 0.10, 0.016, 0.8, s), P(o + 0.10, 0.016, 0.2, s), P(o + 0.24, 0.016, 0.8, s)); c.slab.row(slab, k > 0); } // longrines béton de part et d'autre des rails
            });
        }
    }
}

async function gunzip(res) { return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

function loadMask() {
    new THREE.ImageLoader().load('./assets/nantes/roadmask.png', (img) => { const t = new THREE.Texture(img); t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true; _s.mask.value = t; _s.maskOn.value = 1; });
}

/**
 * ground(x, z) : altitude du trottoir ; terrain : maillage du sol, dont les carreaux couverts sont retirés ; tint(x, z) : sa teinte.
 */
export async function loadNantesStreets(root, ground, walkMat, terrain, tint) {
    try {
        const get = (f) => fetch(`./assets/nantes/${f}`).then((r) => { if (!r.ok) throw new Error(`${f} HTTP ${r.status}`); return r; });
        const [raw, data, tracks] = await Promise.all([get('roads.bin').then(gunzip), get('roads.json').then((r) => r.json()), get('tracks.json').then((r) => r.json())]);
        const at = new Int32Array(NT * NT).fill(-1), order = []; let o = 0;
        while (o < raw.length) { const i = raw[o] | raw[o + 1] << 8, j = raw[o + 2] | raw[o + 3] << 8; at[j * NT + i] = o; order.push(o); let n = o + 9 + (raw[o + 4] + raw[o + 5] + raw[o + 6] + raw[o + 7]) * 3; for (let k = 0; k < raw[o + 8]; k++) n += 1 + raw[n] * 3; o = n; }
        _s.raw = raw; _s.at = at;
        const M = _s.mats = materials(walkMat), cells = new Map(); let t0 = performance.now(); const breathe = async () => { if (performance.now() - t0 > 8) { await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); } };
        const cellAt = (x, z) => {
            const i = Math.floor(x / CELL), j = Math.floor(z / CELL), key = `${i}_${j}`; let c = cells.get(key);
            if (!c) { c = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL }; for (const k of KINDS) c[k] = new Strip(); cells.set(key, c); } return c;
        };
        const normal = (x, z) => { const a = (ground(x - 2, z) - ground(x + 2, z)) / 4, b = (ground(x, z - 2) - ground(x, z + 2)) / 4, l = Math.hypot(a, 1, b); return [a / l, 1 / l, b / l]; };
        const patch = (st, V, nv, T, nt, X, Z, sunk) => {
            const base = st.p.length / 3; for (let k = 0; k < nv; k++) { const x = X + raw[V + k * 3] / 20, z = Z + raw[V + k * 3 + 1] / 20, n = normal(x, z); st.p.push(x, ground(x, z) - (sunk ? DROP * raw[V + k * 3 + 2] / 255 : 0), z); st.n.push(...n); st.u.push(x, z); if (sunk) st.c.push(1, 1, 1); else st.c.push(...tint(x, z)); }
            for (let k = 0; k < nt; k++) st.i.push(base + raw[T + k * 3], base + raw[T + k * 3 + 1], base + raw[T + k * 3 + 2]);
        };
        for (const h of order) {
            const X = (raw[h] | raw[h + 1] << 8) * TILE - HALF, Z = (raw[h + 2] | raw[h + 3] << 8) * TILE - HALF, c = cellAt(X + 1, Z + 1), [lv, lt, rv, rt, nc] = raw.subarray(h + 4, h + 9), LV = h + 9, LT = LV + lv * 3, RV = LT + lt * 3, RT = RV + rv * 3;
            patch(c.walk, LV, lv, LT, lt, X, Z, false); patch(c.road, RV, rv, RT, rt, X, Z, true);
            for (let k = 0, q = RT + rt * 3; k < nc; k++) { // caniveau, nez et dessus de la bordure ; la chaussée est à gauche du sens de parcours
                const n = raw[q++], P = []; for (let e = 0; e < n; e++, q += 3) P.push([X + raw[q] / 20, Z + raw[q + 1] / 20, DROP * raw[q + 2] / 255]); let s = (X + Z) * 0.37 % 1;
                P.forEach(([x, z, d], e) => {
                    const a = P[Math.max(0, e - 1)], b = P[Math.min(n - 1, e + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; if (e) s += Math.hypot(x - a[0], z - a[1]);
                    const y = ground(x, z), v = (off, yy, N, w, col) => [x + nx * off, yy, z + nz * off, ...N, s, w, col], up = [0, 1, 0], face = [nx, 0, nz];
                    c.curb.row([v(0.24, y - d + 0.004, up, 0, 0.46), v(0, y - d + 0.004, up, 0.4, 0.52), v(0, y - d - 0.01, face, 0, 0.70), v(0, y + 0.006, face, 0.2, 0.86), v(0, y + 0.006, up, 0.2, 1), v(-0.17, y + 0.006, up, 0.8, 1)], e > 0);
                });
            }
            await breathe();
        }
        buildTracks(tracks, ground, cellAt);
        for (const [hw, kind, ...flat] of data.strips) { // 0 pavés piétons, 1 piste cyclable, 2 rue pavée
            const S = sampler(flat); let run = 0;
            for (const s of S.stops(0, S.L)) {
                const [x, z, nx, nz] = S.at(s), d = roadDrop(x, z); if (kind === 2 ? d < 0 : d >= 0) { run = 0; continue; }
                const c = cellAt(...S.at(S.L / 2)), st = kind === 1 ? c.cycle : (kind === 0 ? c.old : c.cobble), y = 0.004 - Math.max(0, d), P = (q) => { const px = x + nx * q, pz = z + nz * q; return [px, ground(px, pz) + y, pz, 0, 1, 0, s, q, 1]; };
                st.row([P(-hw), P(0), P(0), P(hw)], run++ > 0);
                if (kind === 1) c.curb.row([-1, 1].flatMap((e) => [0, 0.10].map((w) => { const p = P(e * (hw + w)); p[1] += 0.003; p[7] = 0.5; p[8] = 0.8; return p; })), run > 1);
            }
            await breathe();
        }
        const K = data.marks; for (let i = 0; i < K.length; i += 6) {
            const x = K[i], z = K[i + 1], a = K[i + 2], w = K[i + 3] / 2, l = K[i + 4] / 2, k = K[i + 5], dx = Math.sin(a), dz = Math.cos(a), d0 = Math.max(0, roadDrop(x, z)), c = cellAt(x, z).paint, b = c.p.length / 3, u0 = (k % 4) / 4, v0 = 1 - Math.floor(k / 4) / 4;
            for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = x - dz * w * e + dx * l * f, pz = z + dx * w * e + dz * l * f, d = roadDrop(px, pz); c.p.push(px, ground(px, pz) - (d < 0 || k === 10 ? d0 : d) + 0.006, pz); c.n.push(0, 1, 0); c.u.push(k ? u0 + (e > 0 ? 0.249 : 0.001) : 0.1, k ? v0 - (f > 0 ? 0.001 : 0.249) : 0.9); c.c.push(1, 1, 1); }
            c.i.push(b, b + 1, b + 2, b, b + 2, b + 3); if (!(i % 600)) await breathe();
        }
        for (const c of cells.values()) {
            const g = new THREE.Group(); g.name = 'NantesStreets'; g.matrixAutoUpdate = false; g.visible = false;
            for (const k of KINDS) { const geo = c[k].geometry(); c[k] = null; if (!geo) continue; const m = new THREE.Mesh(geo, M[k]); m.name = `Rue_${k}`; m.receiveShadow = true; m.matrixAutoUpdate = false; g.add(m); }
            root.add(g); _s.cells.push({ x: c.x, z: c.z, g }); await breathe();
        }
        // Le terrain laisse la place aux carreaux de rue
        const src = terrain.geometry.index.array, keep = []; for (let q = 0; q < NT * NT; q++) if (at[q] < 0) for (let k = 0; k < 6; k++) keep.push(src[q * 6 + k]);
        terrain.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1)); terrain.position.y = 0; terrain.updateMatrix(); terrain.updateMatrixWorld(true);
        loadMask(); _s.ready = true; loadRoadFurniture(root, ground, data.furn);
    } catch (err) { _s.at = null; console.warn('[Voirie] rues détaillées indisponibles, rubans des tuiles conservés :', err); }
}

export function updateNantesStreets(x, z, rain, tSec = 0) {
    if (!_s.ready) return;
    const far = 620 * Math.max(0.6, getQuality().dist);
    for (const c of _s.cells) { const d = Math.hypot(x - c.x, z - c.z); c.g.visible = d < 1100; for (const m of c.g.children) m.visible = d < (/walk|road/.test(m.name) ? 1100 : (/cobble|old|lawn|bed|cycle/.test(m.name) ? far : far * 0.7)); }
    _s.mats.road.roughness = _s.mats.cycle.roughness = 0.86 - rain * 0.68; _s.mats.cobble.roughness = _s.mats.old.roughness = 0.84 - rain * 0.62; _s.mats.curb.roughness = 0.82 - rain * 0.5; _s.mats.bed.roughness = 0.86 - rain * 0.62; _s.mats.paint.roughness = 0.66 - rain * 0.4;
    updateRoadFurniture(x, z, tSec);
}
