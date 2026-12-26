#!/usr/bin/env node
/**
 * Voirie continue : axes IGN + tronçons de trottoir déjà coupés aux carrefours.
 * Sortie : assets/nantes/streets.json, lu par js/city/nantes-streets.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HALF_EXTENT, cleanRing, l93ToLocal, lineParts, makeMntSampler, polygonParts } from './build_nantes_tiles.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'raw_data', 'nantes', f), 'utf8'));
const feats = (d) => Array.isArray(d) ? d : d.features;
const mnt = read('ign_mnt.json'), sampleMNT = makeMntSampler(mnt);
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'nantes', 'nantes_manifest.json'), 'utf8'));
const r1 = (v) => Math.round(v * 100) / 100;

const roads = [];
for (const f of feats(read('ign_roads.json'))) {
    const p = f.properties || {}, nature = String(p.nature || ''), imp = Number(p.importance) || 5;
    if (/Sentier|Escalier|Bac/.test(nature) || Number(p.position_par_rapport_au_sol) < 0) continue;
    const w = Math.max(3.4, Math.min(11.6, Number(p.largeur_de_chaussee) || (imp <= 2 ? 10.5 : imp <= 4 ? 6.8 : 4.8)));
    for (const line of lineParts(f.geometry)) {
        let cur = [];
        const flush = () => { if (cur.length > 1) roads.push({ hw: w / 2, imp, nature, lanes: Number(p.nombre_de_voies) || 1, both: /Double/i.test(String(p.sens_de_circulation || '')), pts: cur }); cur = []; };
        for (const c of line) {
            const [x, z] = l93ToLocal(c[0], c[1]), g = sampleMNT(x, z), y = c.length > 2 && Number.isFinite(c[2]) ? c[2] - mnt.waterBaseZ : g;
            // Les ponts ont déjà leur propre tablier modélisé
            if (Math.abs(x) > HALF_EXTENT || Math.abs(z) > HALF_EXTENT || (y > 3.5 && g < 1.2)) { flush(); continue; }
            const last = cur[cur.length - 1];
            if (!last || Math.hypot(x - last[0], z - last[1]) > 0.35) cur.push([x, z]);
        }
        flush();
    }
}

// Index spatial des emprises (rues + plateformes de tram) pour couper les trottoirs
const G = 24, grid = new Map();
const addSeg = (a, b, hw, id) => {
    for (let i = Math.floor((Math.min(a[0], b[0]) - hw) / G); i <= Math.floor((Math.max(a[0], b[0]) + hw) / G); i++)
        for (let j = Math.floor((Math.min(a[1], b[1]) - hw) / G); j <= Math.floor((Math.max(a[1], b[1]) + hw) / G); j++) {
            const k = `${i}_${j}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([a, b, hw, id]);
        }
};
roads.forEach((r, id) => { for (let i = 1; i < r.pts.length; i++) addSeg(r.pts[i - 1], r.pts[i], r.hw + 2.4, id); });
for (const t of manifest.tramLines || []) for (let i = 1; i < t.pts.length; i++) addSeg(t.pts[i - 1], t.pts[i], 3.6 + 2.4, -1);
const covered = (x, z, self, pad) => {
    for (const [a, b, hw, id] of grid.get(`${Math.floor(x / G)}_${Math.floor(z / G)}`) || []) {
        if (id === self) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < hw - 2.4 + pad) return true;
    }
    return false;
};

// Emprises bâties, pour que les piétons longent les murs sans les traverser
const bGrid = new Map(), BG = 30;
for (const f of feats(read('ign_buildings.json'))) for (const poly of polygonParts(f.geometry)) {
    const ring = cleanRing(poly[0]); if (!ring || ring.length < 3) continue;
    const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]), b = { ring, a: Math.min(...xs) - 1, b: Math.max(...xs) + 1, c: Math.min(...zs) - 1, d: Math.max(...zs) + 1 };
    if (b.b < -HALF_EXTENT || b.a > HALF_EXTENT || b.d < -HALF_EXTENT || b.c > HALF_EXTENT) continue;
    for (let i = Math.floor(b.a / BG); i <= Math.floor(b.b / BG); i++) for (let j = Math.floor(b.c / BG); j <= Math.floor(b.d / BG); j++) { const k = `${i}_${j}`; if (!bGrid.has(k)) bGrid.set(k, []); bGrid.get(k).push(b); }
}
const blocked = (x, z, pad) => {
    for (const b of bGrid.get(`${Math.floor(x / BG)}_${Math.floor(z / BG)}`) || []) {
        if (x < b.a || x > b.b || z < b.c || z > b.d) continue;
        let inside = false;
        for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) {
            const [xi, zi] = b.ring[i], [xj, zj] = b.ring[j], dx = xj - xi, dz = zj - zi, t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)));
            if (Math.hypot(x - xi - dx * t, z - zi - dz * t) < pad) return true;
            if ((zi > z) !== (zj > z) && x < (dx * (z - zi)) / dz + xi) inside = !inside;
        }
        if (inside) return true;
    }
    return false;
};
const ways = []; let wayKm = 0;
const addWay = (at, a, b, offs, raised) => {
    let cur = [];
    const flush = () => { let l = 0; for (let i = 1; i < cur.length; i++) l += Math.hypot(cur[i][0] - cur[i - 1][0], cur[i][1] - cur[i - 1][1]); if (l > 7) { ways.push([raised, ...cur.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10])]); wayKm += l / 1000; } cur = []; };
    const n = Math.max(1, Math.ceil((b - a) / 3));
    for (let i = 0; i <= n; i++) {
        const [x, z, dx, dz] = at(a + (b - a) * i / n), o = offs.find((q) => !blocked(x - dz * q, z + dx * q, 0.85));
        if (o === undefined) flush(); else cur.push([x - dz * o, z + dx * o]);
    }
    flush();
};

const out = [], parked = [];
let walks = 0, km = 0;
roads.forEach((r, id) => {
    const acc = [0]; for (let i = 1; i < r.pts.length; i++) acc.push(acc[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]));
    const L = acc[acc.length - 1]; km += L / 1000;
    const at = (s) => { let i = 1; while (i < acc.length - 1 && acc[i] < s) i++; const a = r.pts[i - 1], b = r.pts[i], l = acc[i] - acc[i - 1] || 1, t = (s - acc[i - 1]) / l; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const [mx, mz] = at(L / 2);
    const cobble = (mx >= -480 && mx <= 680 && mz >= -580 && mz <= 120 && r.imp >= 4) || /piéton/i.test(r.nature);
    const runs = [];
    const scan = (off, pad, min, push) => {
        const n = Math.max(2, Math.ceil(L / 1.2)); let s0 = null;
        for (let i = 0; i <= n; i++) {
            const s = (i / n) * L, [x, z, dx, dz] = at(s), free = !covered(x - dz * off, z + dx * off, id, pad);
            if (free && s0 === null) s0 = s;
            if ((!free || i === n) && s0 !== null) { const e = free ? s : ((i - 1) / n) * L; if (e - s0 > min) push(s0, e); s0 = null; }
        }
    };
    if (!cobble && r.imp <= 5) for (const side of [1, -1]) scan(side * (r.hw + 1.1), 1.0, 2.2, (a, b) => { runs.push([side, r1(a), r1(b)]); walks++; addWay(at, a, b, [1.15, 0.85, 0.55].map((q) => side * (r.hw + q)), 1); });
    // Stationnement : en file sur la chaussée si elle est large, à cheval sur le trottoir sinon
    if (!cobble && r.hw >= 2.4 && r.hw < 5.6 && !/Rond/.test(r.nature)) for (const [side, a, b] of runs) {
        if (r.hw < 3.3 && side < 0) continue;
        const off = r.hw >= 2.9 ? r.hw - 1.02 : r.hw + 0.12;
        for (let s = a + 6; s < b - 6; s += 5.5) {
            const h = Math.abs(Math.sin(s * 12.9 + id * 78.2) * 43758.5) % 1, [x, z, dx, dz] = at(s); if (h > 0.62) continue;
            const px = x - dz * off * side, pz = z + dx * off * side; if (covered(px, pz, id, 2.2) || blocked(px, pz, 1.5)) continue;
            parked.push(r1(px), r1(pz), r1(Math.atan2(dx * side, dz * side) + (h - 0.3) * 0.05), Math.floor(h * 1e4) % 97);
        }
    }
    if (cobble) for (const side of [1, -1]) addWay(at, 0, L, [r.hw + 0.5, r.hw - 0.3, r.hw - 0.9].filter((q) => q > 0.3).map((q) => side * q), 0);
    const dash = [];
    if (!cobble && r.both && r.hw >= 2.9) scan(0, 3.0, 9, (a, b) => dash.push([r1(a), r1(b)]));
    out.push([r1(r.hw), cobble ? 1 : 0, r.pts.flatMap(([x, z]) => [r1(x), r1(z)]), runs, dash]);
});
// Plateforme de tram : gazon hors du centre, pavés aux carrefours et en station
const tracks = []; let grassKm = 0;
for (const pts of manifest.tramRoutes || []) {
    const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = acc[acc.length - 1], n = Math.ceil(L / 3), runs = []; let s0 = null;
    for (let k = 0; k <= n; k++) {
        const s = k / n * L; let i = 1; while (i < acc.length - 1 && acc[i] < s) i++;
        const a = pts[i - 1], b = pts[i], t = (s - acc[i - 1]) / (acc[i] - acc[i - 1] || 1), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
        const paved = (x > -420 && x < 640 && z > -600 && z < 130) || covered(x, z, -1, 1.5) || (manifest.props.tramStops || []).some(([p, q]) => Math.hypot(p - x, q - z) < 27) || sampleMNT(x, z) < 1.2;
        if (!paved && s0 === null) s0 = s;
        if ((paved || k === n) && s0 !== null) { if (s - s0 > 9) { runs.push([r1(s0), r1(s)]); grassKm += (s - s0) / 1000; } s0 = null; }
    }
    tracks.push([pts.flat(), runs]);
}
fs.writeFileSync(path.join(ROOT, 'assets', 'nantes', 'tracks.json'), JSON.stringify(tracks)); console.log({ voies: tracks.length, gazonKm: r1(grassKm) });
fs.writeFileSync(path.join(ROOT, 'assets', 'nantes', 'parked.json'), JSON.stringify(parked)); console.log({ garees: parked.length / 4 });
fs.writeFileSync(path.join(ROOT, 'assets', 'nantes', 'walkways.json'), JSON.stringify(ways));
console.log({ cheminements: ways.length, kmPietons: Math.round(wayKm) });
const file = path.join(ROOT, 'assets', 'nantes', 'streets.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log({ rues: out.length, km: Math.round(km), trottoirs: walks, ko: Math.round(fs.statSync(file).size / 1024) });
