#!/usr/bin/env node
/**
 * Façades en relief : extrait des emprises IGN les murs visibles depuis la rue, par quartier.
 * Sortie : assets/nantes/facades_<zone>.json, lu par js/city/nantes-facades.js.
 * Usage : node scripts/build_facades.mjs [zone]
 */
import fs from 'node:fs';
import path from 'node:path';
import {
    HALF_EXTENT, MONUMENT_EXCLUSIONS, classifyBuildingStyle, cleanRing, l93ToLocal, lineParts, loadIgnOrthoSampler,
    makeMntSampler, normalizeRingWinding, polygonParts, signedAreaXZ, spatialHash01
} from './build_nantes_tiles.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'raw_data', 'nantes');
const ZONES = {
    // Graslin / Crébillon / Pommeraye / Royale
    graslin: { minX: -500, maxX: 70, minZ: -340, maxZ: 30, plazas: [[-355, -86, 52], [-54, -201, 48]] },
    // Commerce, Feydeau, 50-Otages, Bouffay, cathédrale (hors zone Graslin)
    centre: { minX: -260, maxX: 720, minZ: -660, maxZ: 140, not: ['graslin'], plazas: [[-20, -62, 50], [318, -224, 42], [540, -598, 55], [92, -450, 40]] },
    // Tout le reste de la carte
    ville: { minX: -1400, maxX: 1400, minZ: -1400, maxZ: 1400, not: ['graslin', 'centre'], plazas: [], near: 20 }
};
const zoneName = process.argv[2] || 'graslin';
const Z = ZONES[zoneName];
if (!Z) throw new Error(`Zone inconnue : ${zoneName}`);

const read = (f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
const feats = (d) => Array.isArray(d) ? d : d.features;
const mnt = read('ign_mnt.json');
const sampleMNT = makeMntSampler(mnt);
const ortho = loadIgnOrthoSampler();
const r1 = (v) => Number(v.toFixed(2));
const PAD = 60;

const blds = [];
for (const f of feats(read('ign_buildings.json'))) {
    const props = f.properties || {};
    for (const poly of polygonParts(f.geometry)) {
        const ring = normalizeRingWinding(cleanRing(poly[0]), true);
        if (!ring) continue;
        const area = Math.abs(signedAreaXZ(ring));
        if (area < 9) continue;
        let cx = 0, cz = 0, gSum = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [x, z] of ring) {
            cx += x; cz += z; gSum += sampleMNT(x, z);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        cx /= ring.length; cz /= ring.length;
        if (Math.abs(cx) > HALF_EXTENT || Math.abs(cz) > HALF_EXTENT) continue;
        if (cx < Z.minX - PAD || cx > Z.maxX + PAD || cz < Z.minZ - PAD || cz > Z.maxZ + PAD) continue;
        if (MONUMENT_EXCLUSIONS.some((m) => Math.hypot(cx - m.x, cz - m.z) < m.r)) continue;
        // Mêmes altitudes que build_nantes_tiles.mjs : le relief se plaque exactement sur les tuiles
        const h = Math.max(3.5, Number(props.hauteur) || (Number(props.nombre_d_etages) * 3.1) || 8.5);
        const base = Math.max(sampleMNT(cx, cz), gSum / ring.length);
        const style = classifyBuildingStyle(cx, cz, h, area, props, ortho ? ortho.sampleRgb(cx, cz) : null);
        const year = Number(String(props.date_d_apparition || '').slice(0, 4)) || 0;
        blds.push({ ring, area, cx, cz, h, base, top: base + h, minX, maxX, minZ, maxZ, style, year, usage: String(props.usage_1 || '') });
    }
}

const inRing = (x, z, ring) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i], [xj, zj] = ring[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
};
/** Hauteur du bâtiment voisin collé à ce point (−∞ si à l'air libre). */
const BG = 40, bIdx = new Map(), bk = (x, z) => `${Math.floor(x / BG)}_${Math.floor(z / BG)}`;
for (const b of blds) for (let i = Math.floor(b.minX / BG); i <= Math.floor(b.maxX / BG); i++) for (let j = Math.floor(b.minZ / BG); j <= Math.floor(b.maxZ / BG); j++) { const k = `${i}_${j}`; if (!bIdx.has(k)) bIdx.set(k, []); bIdx.get(k).push(b); }
const neighbourTop = (x, z, self) => {
    let t = -Infinity;
    for (const b of bIdx.get(bk(x, z)) || []) {
        if (b === self || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        if (b.top > t && inRing(x, z, b.ring)) t = b.top;
    }
    return t;
};
const segs = [];
for (const f of feats(read('ign_roads.json'))) {
    const nature = String(f.properties?.nature || '');
    if (nature.includes('Bac')) continue;
    for (const line of lineParts(f.geometry)) {
        const p = line.map(([x, y]) => l93ToLocal(x, y));
        for (let i = 1; i < p.length; i++) {
            const a = p[i - 1], b = p[i];
            if (Math.max(a[0], b[0]) < Z.minX - PAD || Math.min(a[0], b[0]) > Z.maxX + PAD || Math.max(a[1], b[1]) < Z.minZ - PAD || Math.min(a[1], b[1]) > Z.maxZ + PAD) continue;
            segs.push([a, b]);
        }
    }
}
const sIdx = new Map(), RP = 26;
for (const s of segs) for (let i = Math.floor((Math.min(s[0][0], s[1][0]) - RP) / BG); i <= Math.floor((Math.max(s[0][0], s[1][0]) + RP) / BG); i++) for (let j = Math.floor((Math.min(s[0][1], s[1][1]) - RP) / BG); j <= Math.floor((Math.max(s[0][1], s[1][1]) + RP) / BG); j++) { const k = `${i}_${j}`; if (!sIdx.has(k)) sIdx.set(k, []); sIdx.get(k).push(s); }
const roadDist = (x, z) => {
    let best = Infinity;
    for (const [a, b] of sIdx.get(bk(x, z)) || []) {
        const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
    }
    return best;
};
const nearStreet = (x, z) => roadDist(x, z) < (Z.near || 24) || Z.plazas.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r);

const out = [];
let nStreet = 0, nParty = 0, len = 0;
for (const b of blds) {
    if ((Z.not || []).some((k) => { const q = ZONES[k]; return b.cx >= q.minX && b.cx <= q.maxX && b.cz >= q.minZ && b.cz <= q.maxZ; })) continue;
    if (b.cx < Z.minX || b.cx > Z.maxX || b.cz < Z.minZ || b.cz > Z.maxZ || b.area < 20 || b.h < 5) continue;
    const edges = [], n = b.ring.length;
    for (let i = 0; i < n; i++) {
        const a = b.ring[i], c = b.ring[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (L < 0.6) continue;
        const ux = (c[0] - a[0]) / L, uz = (c[1] - a[1]) / L, nx = -uz, nz = ux;
        const steps = Math.max(1, Math.round(L / 0.9)), runs = [];
        for (let s = 0; s < steps; s++) {
            const t = ((s + 0.5) / steps) * L, x = a[0] + ux * t + nx * 0.7, z = a[1] + uz * t + nz * 0.7;
            const top = neighbourTop(x, z, b);
            const kind = top > b.top - 1.2 ? null : (top > b.base + 2 ? 'p' : (nearStreet(x + nx * 2, z + nz * 2) ? 's' : null));
            const y0 = kind === 'p' ? top : 0, last = runs[runs.length - 1];
            const same = last && last.kind === kind && (kind !== 'p' || Math.abs(last.y0 - y0) < 0.8);
            if (same) { last.t1 = ((s + 1) / steps) * L; last.y0 = Math.min(last.y0, y0); }
            else runs.push({ kind, y0, t0: (s / steps) * L, t1: ((s + 1) / steps) * L });
        }
        for (const r of runs) {
            if (!r.kind || r.t1 - r.t0 < 0.8) continue;
            const p0 = [a[0] + ux * r.t0, a[1] + uz * r.t0], p1 = [a[0] + ux * r.t1, a[1] + uz * r.t1];
            // Bits d'angle : 1 = coin libre au départ, 2 = coin libre à l'arrivée (le parement s'y prolonge)
            const convex = (p, q, o) => (q[0] - p[0]) * (o[1] - p[1]) - (q[1] - p[1]) * (o[0] - p[0]);
            const prev = b.ring[(i - 1 + n) % n], next = b.ring[(i + 2) % n];
            let cor = 0;
            if (r.t0 < 0.01 && convex(prev, a, c) < 0) cor |= 1;
            if (r.t1 > L - 0.01 && convex(a, c, next) < 0) cor |= 2;
            const g0 = sampleMNT(p0[0], p0[1]), g1 = sampleMNT(p1[0], p1[1]);
            edges.push([r1(p0[0]), r1(p0[1]), r1(p1[0]), r1(p1[1]), r.kind === 's' ? 0 : r1(r.y0), cor, r1(Math.min(g0, g1))]);
            if (r.kind === 's') { nStreet++; len += r.t1 - r.t0; } else nParty++;
        }
    }
    if (!edges.some((e) => e[4] === 0)) continue;
    const modern = b.year >= 1950 && b.year !== 0 && !Z.plazas.some(([px, pz, r]) => Math.hypot(b.cx - px, b.cz - pz) < r + 30);
    // Styles : 0 tuffeau, 2 pans de bois, 3 enduit coloré, 4 hôtels d'armateurs de Feydeau
    const bouffay = b.cx > 170 && b.cx < 500 && b.cz > -380 && b.cz < -40, h1 = spatialHash01(b.cx, b.cz, 21);
    // 5 brique, 6 béton années 50-70, 7 contemporain, 8 bureaux vitrés
    const wm = b.style.wallMat, dwell = /sidentiel/.test(b.usage);
    const recent = b.h >= 25 && !dwell ? 8 : (b.year >= 1990 || b.cz > 330 ? 7 : 6);
    const kind = modern ? recent : zoneName === 'ville' ? (wm === 'mat_tower' ? (dwell ? 6 : 8) : wm === 'mat_modern' ? 7 : wm === 'mat_beton50' ? 6 : wm === 'mat_brick' ? 5 : (h1 < 0.45 || b.h < 9 ? 3 : 0)) : (b.style.wallMat === 'mat_feydeau' ? 4 : (bouffay && b.h < 20.5 ? (h1 < 0.30 ? 2 : (h1 < 0.72 ? 3 : 0)) : (b.h < 14 && h1 > 0.78 ? 3 : 0)));
    const flat = (b.style.roofKind === 'flat' || b.style.roofKind === 'crown') && kind < 5;
    out.push({
        b: r1(b.base), g: r1(b.top), y: b.year, m: kind >= 6 ? 1 : 0, k: kind, s: b.style.hasShopfront ? 1 : 0,
        r: flat && !modern ? b.ring.map(([x, z]) => [r1(x), r1(z)]) : 0, e: edges
    });
}
const file = path.join(ROOT, 'assets', 'nantes', `facades_${zoneName}.json`);
fs.writeFileSync(file, JSON.stringify({ zone: zoneName, bounds: { minX: Z.minX, maxX: Z.maxX, minZ: Z.minZ, maxZ: Z.maxZ }, buildings: out }));
console.log({ zone: zoneName, batiments: out.length, mursRue: nStreet, pignons: nParty, metresDeFacade: Math.round(len), modernes: out.filter((o) => o.m).length, toitsPlats: out.filter((o) => o.r).length, ko: Math.round(fs.statSync(file).size / 1024) });
