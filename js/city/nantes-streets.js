import { THREE } from '../core/libs.js';
import { getQuality } from '../core/quality.js';
import { addGroundDetail, applyScan, getPaving, makeLawnMaterial } from './city-materials.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Voirie nantaise continue (scripts/build_streets.mjs) : chaussée, caniveau, bordure de granit,
 * trottoir surélevé et marquage. Remplace les rubans des tuiles, dont les raccords étaient ouverts.
 */
const CELL = 200, STEP = 9, ROAD_Y = 0.045, WALK_Y = 0.115, WALK_W = 2.0;
const KINDS = ['road', 'cobble', 'old', 'bed', 'lawn', 'curb', 'walk', 'paint', 'groove', 'rail'];
const _s = { cells: [], mats: null, ready: false };

export const areStreetsReady = () => _s.ready;
export function getStreetMaterials() { return _s.mats; }

function materials(walkMat) {
    const asphalt = getPaving('asphalt'), sett = getPaving('sett');
    const mk = (o) => new THREE.MeshStandardMaterial({ metalness: 0.03, ...o });
    const off = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const m = {
        road: addGroundDetail(mk({ color: '#a2a4a8', map: asphalt.map, bumpMap: asphalt.bumpMap, bumpScale: 0.7, roughness: 0.86, ...off(-2) }), 1, { tile: asphalt.tile, scan: true }),
        old: addGroundDetail(mk({ color: '#b3b2b1', map: sett.map, bumpMap: sett.bumpMap, bumpScale: 1.3, roughness: 0.84, ...off(-2) }), 0, { tile: 1.9, scan: true }),
        cobble: addGroundDetail(mk({ color: '#b3b2b1', map: sett.map, bumpMap: sett.bumpMap, bumpScale: 1.3, roughness: 0.84, ...off(-2) }), 0, { tile: sett.tile }),
        curb: addGroundDetail(mk({ color: '#c9c7c2', map: granite(), vertexColors: true, roughness: 0.82, ...off(-3) })),
        walk: walkMat,
        paint: mk({ color: '#d9d6cd', roughness: 0.7, ...off(-5) }),
        bed: addGroundDetail(mk({ color: '#a9a8a6', map: sett.map, bumpMap: sett.bumpMap, bumpScale: 1.0, roughness: 0.86, ...off(-4) }), 0, { tile: sett.tile }),
        lawn: makeLawnMaterial(-4),
        groove: mk({ color: '#26231f', roughness: 0.9, ...off(-5) }),
        rail: new THREE.MeshStandardMaterial({ color: '#9da0a4', roughness: 0.26, metalness: 0.92, ...off(-6) })
    };
    applyScan(m.road, 'bitume', { normal: 1.1, tint: '#8b8e92' }); applyScan(m.old, 'paves', { normal: 1.0, tint: '#8e929b' });
    [m.old, m.lawn, m.road, m.cobble, m.curb, m.paint, m.bed, m.groove, m.rail].forEach((x) => setupMaterialForCsm(x));
    return m;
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
            });
        }
    }
}

export async function loadNantesStreets(root, ground, walkMat, deck) {
    try {
        const res = await fetch('./assets/nantes/streets.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const roads = await res.json(), cells = new Map(), M = _s.mats = materials(walkMat);
        const cellAt = (x, z) => {
            const i = Math.floor(x / CELL), j = Math.floor(z / CELL), key = `${i}_${j}`;
            let c = cells.get(key);
            if (!c) { c = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL }; for (const k of KINDS) c[k] = new Strip(); cells.set(key, c); }
            return c;
        };
        buildTracks(await fetch('./assets/nantes/tracks.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }), deck, cellAt);
        let t0 = performance.now();
        for (const [hw, cobble, flat, walks, dash] of roads) {
            const S = sampler(flat), mid = S.at(S.L / 2), c = cellAt(mid[0], mid[1]);
            const surf = cobble ? (hw < 2.2 ? c.old : c.cobble) : c.road, y0 = ROAD_Y - (cobble ? 0.012 : 0);
            const flatRow = (st, s, d0, d1, dy, link, v = 1) => {
                const [x, z, nx, nz] = S.at(s);
                st.row([d0, d1].map((d) => { const px = x + nx * d, pz = z + nz * d; return [px, ground(px, pz) + dy, pz, 0, 1, 0, s / 1.0, d, v]; }), link);
            };
            // Deux demi-chaussées (suivent mieux le relief) + bouts arrondis qui ferment les carrefours
            for (const side of [-1, 1]) S.stops(0, S.L).forEach((s, k) => flatRow(surf, s, 0, side * hw, y0, k > 0));
            for (const [s, dirSign] of [[0, -1], [S.L, 1]]) {
                const [x, z, , , dx, dz] = S.at(s), o = surf.p.length / 3, N = 8;
                surf.p.push(x, ground(x, z) + y0, z); surf.n.push(0, 1, 0); surf.u.push(0, 0); surf.c.push(1, 1, 1);
                for (let k = 0; k <= N; k++) {
                    const a = (k / N - 0.5) * Math.PI, ca = Math.cos(a) * hw * dirSign, sa = Math.sin(a) * hw, px = x + dx * ca - dz * sa, pz = z + dz * ca + dx * sa;
                    surf.p.push(px, ground(px, pz) + y0, pz); surf.n.push(0, 1, 0); surf.u.push(0, 0); surf.c.push(1, 1, 1);
                    if (k) surf.i.push(o, o + k, o + k + 1);
                }
            }
            for (const [side, a, b] of walks) {
                const stops = S.stops(a, b);
                stops.forEach((s, k) => {
                    const [x, z, nx, nz] = S.at(s), P = (d, dy) => { const px = x + nx * side * d, pz = z + nz * side * d; return [px, ground(px, pz) + dy, pz]; };
                    const out = [-nx * side, 0, -nz * side], up = [0, 1, 0], v = (p, n, q, col) => [...p, ...n, s / 1.0, q, col];
                    // caniveau, nez de bordure, dessus de bordure
                    c.curb.row([v(P(hw - 0.28, ROAD_Y + 0.004), up, 0, 0.42), v(P(hw, ROAD_Y + 0.004), up, 0.4, 0.50),
                        v(P(hw, ROAD_Y), out, 0, 0.72), v(P(hw, WALK_Y + 0.012), out, 0.2, 0.86),
                        v(P(hw, WALK_Y + 0.012), up, 0.2, 1), v(P(hw + 0.22, WALK_Y + 0.012), up, 0.8, 1)], k > 0);
                    c.walk.row([v(P(hw + 0.22, WALK_Y), up, 0, 0.72), v(P(hw + WALK_W, WALK_Y), up, 1, 0.72), v(P(hw + WALK_W, WALK_Y), out.map((q) => -q), 0, 0.6), v(P(hw + WALK_W, -0.12), out.map((q) => -q), 1, 0.6)], k > 0);
                });
            }
            for (const [a, b] of dash) for (let s = a + 1; s + 3 < b; s += 7.5) for (let k = 0; k < 2; k++) flatRow(c.paint, s + k * 3, -0.06, 0.06, ROAD_Y + 0.006, k > 0);
            if (performance.now() - t0 > 8) { await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }
        }
        for (const c of cells.values()) {
            const g = new THREE.Group(); g.name = 'NantesStreets'; g.matrixAutoUpdate = false; g.visible = false;
            for (const k of KINDS) {
                const geo = c[k].geometry(); if (!geo) continue;
                const m = new THREE.Mesh(geo, M[k]); m.receiveShadow = true; m.matrixAutoUpdate = false; g.add(m);
            }
            root.add(g); _s.cells.push({ x: c.x, z: c.z, g });
        }
        _s.ready = true;
    } catch (err) { console.warn('[Voirie] streets.json indisponible, rubans des tuiles conservés :', err); }
}

export function updateNantesStreets(x, z, rain) {
    if (!_s.ready) return;
    const far = 620 * Math.max(0.6, getQuality().dist);
    for (const c of _s.cells) c.g.visible = Math.hypot(x - c.x, z - c.z) < far;
    _s.mats.road.roughness = 0.86 - rain * 0.68; _s.mats.cobble.roughness = _s.mats.old.roughness = 0.84 - rain * 0.62; _s.mats.curb.roughness = 0.82 - rain * 0.5; _s.mats.bed.roughness = 0.86 - rain * 0.62;
}
