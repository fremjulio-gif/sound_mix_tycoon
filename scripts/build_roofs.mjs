#!/usr/bin/env node
/**
 * Toits réels des immeubles, d'après le relevé laser IGN LiDAR HD (hauteurs sur le sol à 0,5 m, licence ouverte)
 * et les emprises IGN BD TOPO. Entrées : raw_data/nantes/lidar/mnh_i_j.bil (hors dépôt). Sortie : assets/nantes/roofs.bin.
 * Format (gzip) : par case de 300 m : i, j (int8), nb de triangles (uint32), puis par triangle : type (0 pente, 1 lisse),
 * couleur sRVB, et 3 sommets int16 (x, y, z) en pas de 2 cm relatifs à la case.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { HALF_EXTENT as H, MONUMENT_EXCLUSIONS, classifyBuildingStyle, cleanRing, loadIgnOrthoSampler, makeMntSampler, normalizeRingWinding, polygonParts, signedAreaXZ, spatialHash01 } from './build_nantes_tiles.mjs';

const ROOT = path.resolve(import.meta.dirname, '..'), RAW = path.join(ROOT, 'raw_data', 'nantes'), OUT = path.join(ROOT, 'assets', 'nantes');
const read = (f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')), feats = (d) => (Array.isArray(d) ? d : d.features);
/** Emprises remplacées par un modèle détaillé : [x, z, rayon]. */
/** Immeubles remplacés par un monument modélisé à la main : [x, z, rayon, natures IGN concernées]. */
export const LANDMARK_CLEAR = [[615.9, -361.7, 100, ['Château', 'Tour, donjon']], [-6, -322, 30, null], [-496, 803, 14, null], [-467, 863, 12, null], [-824, 700, 8, null]];

// --- Relevé laser : 4 x 4 dalles de 700 m à 0,5 m, ligne 0 au nord ----------------------------------------------------------
const N = 5600, PX = 0.5, G = new Float32Array(N * N);
for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const b = fs.readFileSync(path.join(RAW, 'lidar', `mnh_${i}_${j}.bil`)), a = new Float32Array(b.buffer, b.byteOffset, 1400 * 1400); for (let r = 0; r < 1400; r++) G.set(a.subarray(r * 1400, (r + 1) * 1400), (j * 1400 + r) * N + i * 1400); }
const raw = (x, z) => { const i = Math.max(0, Math.min(N - 1, Math.floor((x + H) / PX))), j = Math.max(0, Math.min(N - 1, Math.floor((z + H) / PX))); const v = G[j * N + i]; return v > -20 && v < 200 ? v : 0; };
const median = (x, z, r, step) => { const v = []; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) v.push(raw(x + a * step, z + b * step)); v.sort((p, q) => p - q); return v[v.length >> 1]; };

const inRing = (x, z, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const edgeDist = (x, z, rings) => { let d = 1e9; for (const ring of rings) for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return d; };

/** Triangulation de Delaunay incrémentale (Bowyer-Watson), points [x, z, y]. */
function delaunay(P) {
    const xs = P.map((p) => p[0]), zs = P.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, M = 20 * Math.max(10, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const Q = [...P, [cx - M, cz - M], [cx + M, cz - M], [cx, cz + M]], n = P.length;
    const circ = (a, b, c) => { const [ax, az] = Q[a], [bx, bz] = Q[b], [ux, uz] = Q[c], d = 2 * (ax * (bz - uz) + bx * (uz - az) + ux * (az - bz)); if (Math.abs(d) < 1e-9) return null; const a2 = ax * ax + az * az, b2 = bx * bx + bz * bz, c2 = ux * ux + uz * uz, x = (a2 * (bz - uz) + b2 * (uz - az) + c2 * (az - bz)) / d, z = (a2 * (ux - bx) + b2 * (ax - ux) + c2 * (bx - ax)) / d; return { a, b, c, x, z, r: (x - ax) ** 2 + (z - az) ** 2 }; };
    let T = [circ(n, n + 1, n + 2)];
    for (let i = 0; i < n; i++) {
        const [x, z] = Q[i], edges = new Map(), keep = [];
        for (const t of T) if ((x - t.x) ** 2 + (z - t.z) ** 2 < t.r - 1e-9) for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = a < b ? a * 8192 + b : b * 8192 + a; if (edges.has(k)) edges.delete(k); else edges.set(k, [a, b]); } else keep.push(t);
        for (const [a, b] of edges.values()) { const t = circ(a, b, i); if (t) keep.push(t); }
        T = keep;
    }
    return T.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}
const planeY = (A, B, C, x, z) => { const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]); if (Math.abs(d) < 1e-9) return null; const u = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (z - C[1])) / d, v = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (z - C[1])) / d, w = 1 - u - v; return u >= -1e-6 && v >= -1e-6 && w >= -1e-6 ? u * A[2] + v * B[2] + w * C[2] : null; };

const mnt = read('ign_mnt.json'), mntAt = makeMntSampler(mnt), ortho = loadIgnOrthoSampler();
const CELL = 300, cells = new Map(), stats = { immeubles: 0, triangles: 0, cheminees: 0, plats: 0, pentes: 0 };
const cellOf = (x, z) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL), k = `${i}_${j}`; let c = cells.get(k); if (!c) cells.set(k, c = { i, j, data: [], n: 0 }); return c; };
function emit(c, type, col, A, B, C) { // sommets [x, y, z] dans le repère du jeu
    const b = Buffer.alloc(22); b[0] = type; b[1] = col[0]; b[2] = col[1]; b[3] = col[2]; let o = 4; for (const p of [A, B, C]) { b.writeInt16LE(Math.round((p[0] - c.i * CELL) / 0.02), o); b.writeInt16LE(Math.round(p[1] / 0.02), o + 2); b.writeInt16LE(Math.round((p[2] - c.j * CELL) / 0.02), o + 4); o += 6; } c.data.push(b); c.n++; stats.triangles++;
}
const up = (c, type, col, A, B, C) => { const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]); if (ny >= 0) emit(c, type, col, A, B, C); else emit(c, type, col, A, C, B); };
const shade = (rgb, k) => rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

// Toutes les emprises, par cases de 20 m : sert à repérer le voisin plus haut dont le relevé « bave » sur un petit toit
const heightOf = (props) => Math.max(3.5, Number(props.hauteur) || (Number(props.nombre_d_etages) * 3.1) || 8.5);
const BUILDINGS = feats(read('ign_buildings.json')), NEAR = new Map();
for (const f of BUILDINGS) for (const poly of polygonParts(f.geometry)) {
    const ring = cleanRing(poly[0]); if (!ring || ring.length < 3) continue;
    const X = ring.map((p) => p[0]), Z = ring.map((p) => p[1]), entry = { ring, h: heightOf(f.properties || {}), box: [Math.min(...X) - 3, Math.max(...X) + 3, Math.min(...Z) - 3, Math.max(...Z) + 3] };
    for (let i = Math.floor(entry.box[0] / 20); i <= Math.floor(entry.box[1] / 20); i++) for (let j = Math.floor(entry.box[2] / 20); j <= Math.floor(entry.box[3] / 20); j++) { const k = `${i}_${j}`; if (!NEAR.has(k)) NEAR.set(k, []); NEAR.get(k).push(entry); }
}
const bleeds = (x, z, h, hG) => h > hG + 1.8 && (NEAR.get(`${Math.floor(x / 20)}_${Math.floor(z / 20)}`) || []).some((n) => n.h > hG + 4 && x > n.box[0] && x < n.box[1] && z > n.box[2] && z < n.box[3] && (inRing(x, z, n.ring) || edgeDist(x, z, [n.ring]) < 3));

for (const f of BUILDINGS) {
    const props = f.properties || {};
    for (const poly of polygonParts(f.geometry)) {
        const outer = normalizeRingWinding(cleanRing(poly[0]), true); if (!outer) continue;
        const area = Math.abs(signedAreaXZ(outer)); if (area < 9) continue;
        const cx = outer.reduce((s, p) => s + p[0], 0) / outer.length, cz = outer.reduce((s, p) => s + p[1], 0) / outer.length;
        if (Math.abs(cx) > H || Math.abs(cz) > H) continue;
        if (MONUMENT_EXCLUSIONS.some((m) => m.name !== 'Passage Pommeraye' && Math.hypot(cx - m.x, cz - m.z) < m.r) || LANDMARK_CLEAR.some(([x, z, r, natures]) => Math.hypot(cx - x, cz - z) < r && (!natures || natures.includes(props.nature)))) continue;
        const holes = poly.slice(1).map((r) => cleanRing(r)).filter((r) => r && r.length > 2), rings = [outer, ...holes], inside = (x, z) => inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h));
        const hG = heightOf(props), base = Math.max(mntAt(cx, cz), outer.reduce((s, p) => s + mntAt(p[0], p[1]), 0) / outer.length), gutter = base + hG;
        stats.immeubles++;

        // Échantillons intérieurs (1 m), plafonnés pour écarter les arbres qui débordent
        const X = outer.map((p) => p[0]), Z = outer.map((p) => p[1]), samples = [];
        for (let x = Math.min(...X) + 0.5; x < Math.max(...X); x += 1) for (let z = Math.min(...Z) + 0.5; z < Math.max(...Z); z += 1) if (inside(x, z) && edgeDist(x, z, rings) > 0.45) { const h = median(x, z, 1, 0.5); samples.push([x, z, bleeds(x, z, h, hG) ? hG + 0.8 : h]); }
        const hs = samples.map((s) => s[2]).sort((a, b) => a - b), cap = hs.length ? Math.min(hs[Math.floor(hs.length * 0.97)] + 0.4, hG + 14) : hG;
        const roofY = (h) => base + Math.max(hG, Math.min(cap, h));
        for (const s of samples) s[2] = roofY(s[2]);

        // Contour densifié : hauteur prise un peu à l'intérieur (les pignons montent avec le toit)
        const P = [], bound = [];
        for (const ring of rings) {
            const s = Math.sign(signedAreaXZ(ring)) || 1, outerRing = ring === outer, list = [];
            for (let i = 0; i < ring.length; i++) {
                const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
                const steps = Math.max(1, Math.ceil(L / 3.2)), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
                for (let k = 0; k < steps; k++) { const x = a[0] + (b[0] - a[0]) * k / steps, z = a[1] + (b[1] - a[1]) * k / steps;
                    let h = hG; for (const e of [1, -1]) { const px = x + nx * e * 0.8, pz = z + nz * e * 0.8; if (inside(px, pz)) { h = median(px, pz, 1, 0.45); if (bleeds(px, pz, h, hG)) h = hG + 0.8; break; } }
                    list.push([x, z, roofY(h)]); }
            }
            bound.push({ list, outerRing }); for (const p of list) P.push(p);
        }
        // Insertion gloutonne : on ajoute le point le plus mal rendu jusqu'à 35 cm d'écart
        const budget = Math.min(70, Math.floor(area / 14) + 2);
        let T = delaunay(P);
        const err = (s) => { for (const [a, b, c] of T) { const y = planeY(P[a], P[b], P[c], s[0], s[1]); if (y !== null) return Math.abs(y - s[2]); } return 0; };
        for (let added = 0; added < budget && samples.length;) {
            const scored = samples.map((s, i) => [err(s), i]).sort((a, b) => b[0] - a[0]); if (scored[0][0] < 0.5) break;
            const batch = []; for (const [e, i] of scored) { if (e < 0.5 || batch.length >= Math.max(1, Math.ceil(budget / 6))) break; const s = samples[i]; if (batch.every((q) => Math.hypot(q[0] - s[0], q[1] - s[1]) > 1.8) && P.every((q) => Math.hypot(q[0] - s[0], q[1] - s[1]) > 0.7)) batch.push(s); }
            if (!batch.length) break;
            for (const s of batch) P.push(s.slice()); added += batch.length; T = delaunay(P);
        }
        const tris = T.map((t) => t.map((i) => P[i])).filter(([a, b, c]) => inside((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3));

        // Matière et teinte : pente moyenne + couleur de la photo aérienne
        let flatA = 0, totA = 0;
        const slopeOf = ([a, b, c]) => { const ux = b[0] - a[0], uy = b[2] - a[2], uz = b[1] - a[1], vx = c[0] - a[0], vy = c[2] - a[2], vz = c[1] - a[1], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; return { s: Math.atan2(Math.hypot(nx, nz), Math.abs(ny)), a: Math.abs(ny) / 2 }; };
        for (const t of tris) { const q = slopeOf(t); totA += q.a; if (q.s < 0.21) flatA += q.a; }
        const flat = totA > 0 && flatA / totA > 0.62;
        const rgb = [0, 0, 0]; let n = 0; if (ortho) for (const s of samples.filter((_, i) => i % Math.max(1, Math.floor(samples.length / 12)) === 0).slice(0, 12)) { const c = ortho.sampleRgb(s[0], s[1]); if (c) { rgb[0] += c[0]; rgb[1] += c[1]; rgb[2] += c[2]; n++; } }
        const [r, g, b] = n ? rgb.map((v) => v / n) : [90, 92, 98], lum = 0.3 * r + 0.6 * g + 0.1 * b, hsh = spatialHash01(cx, cz, 71);
        let col, smooth = false;
        if (flat) { smooth = true; col = lum > 165 ? [196, 198, 199] : (g > r + 9 && g > b + 4 ? [92, 112, 66] : (r > g + 20 && r > b + 28 ? [150, 92, 70] : [128, 126, 120])); stats.plats++; }
        else { col = r > g + 16 && r > b + 24 ? [164, 88, 64] : (lum > 138 ? [138, 146, 156] : [84, 92, 108]); stats.pentes++; }
        col = shade(col, Math.max(0.82, Math.min(1.18, 0.86 + lum / 700 + (hsh - 0.5) * 0.18)));
        const style = classifyBuildingStyle(cx, cz, hG, area, props, ortho ? ortho.sampleRgb(cx, cz) : null);
        const wall = shade(style.wallMat === 'mat_brick' ? [156, 100, 80] : (style.wallMat === 'mat_modern' || style.wallMat === 'mat_tower' ? [178, 180, 182] : [206, 198, 182]), 0.90 + hsh * 0.16);
        const c = cellOf(cx, cz), v = (p) => [p[0], p[2], p[1]];
        for (const t of tris) { const q = slopeOf(t), steep = q.s > 1.27; up(c, steep ? 1 : (smooth || q.s < 0.14 ? 1 : 0), steep ? wall : (!flat && q.s < 0.14 ? shade([126, 134, 144], 0.9 + hsh * 0.2) : col), v(t[0]), v(t[1]), v(t[2])); }
        // Murs de raccord et pignons : du haut de l'ancien mur jusqu'au bord du toit ; acrotère sur les toits plats
        for (const { list: full, outerRing } of bound) {
            // points alignés (à 18 cm près) retirés : un seul pan de mur
            const list = full.slice(); for (let i = 1; i < list.length - 1 && list.length > 4; i++) { const a = list[i - 1], p = list[i], d = list[i + 1], ux = d[0] - a[0], uy = d[2] - a[2], uz = d[1] - a[1], L2 = ux * ux + uy * uy + uz * uz || 1, t = ((p[0] - a[0]) * ux + (p[2] - a[2]) * uy + (p[1] - a[1]) * uz) / L2; if (t > 0 && t < 1 && Math.hypot(p[0] - a[0] - ux * t, p[2] - a[2] - uy * t, p[1] - a[1] - uz * t) < 0.18) { list.splice(i, 1); i--; } }
            const s = (Math.sign(signedAreaXZ(list)) || 1) * (outerRing ? 1 : -1);
            for (let i = 0; i < list.length; i++) {
                const a = list[i], d = list[(i + 1) % list.length], lift = flat ? 0.45 : 0.02, y0 = gutter - 0.35;
                const A = [a[0], y0, a[1]], B = [d[0], y0, d[1]], C = [d[0], d[2] + lift, d[1]], D = [a[0], a[2] + lift, a[1]];
                // face tournée vers l'extérieur
                const nx = -(d[1] - a[1]) * s, nz = (d[0] - a[0]) * s, fx = (B[2] - A[2]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[2] - A[2]), fz = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]), out = fx * -nx + fz * -nz >= 0;
                if (out) { emit(c, 1, wall, A, B, C); emit(c, 1, wall, A, C, D); } else { emit(c, 1, wall, A, C, B); emit(c, 1, wall, A, D, C); }
            }
        }
        // Cheminées et édicules : bosses étroites au-dessus du toit
        const spikes = samples.length ? [] : null;
        if (spikes) {
            const seen = new Set(), k = (x, z) => `${Math.round(x * 2)}_${Math.round(z * 2)}`, high = new Map();
            for (let x = Math.min(...X); x < Math.max(...X); x += 0.5) for (let z = Math.min(...Z); z < Math.max(...Z); z += 0.5) { if (!inside(x, z) || edgeDist(x, z, rings) < 0.3) continue; const h = raw(x, z); if (h < hG + 0.5 || h > cap + 3.5 || bleeds(x, z, h, hG)) continue; const m = median(x, z, 3, 0.55); if (h - m > 1.0) high.set(k(x, z), [x, z, h, m]); }
            let count = 0;
            for (const [key, s0] of high) {
                if (seen.has(key) || count >= (area > 120 ? 3 : 2) || area < 28) continue; const stack = [s0], comp = []; seen.add(key);
                while (stack.length) { const q = stack.pop(); comp.push(q); for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5]]) { const nk = k(q[0] + dx, q[1] + dz); if (high.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(high.get(nk)); } } }
                if (comp.length < 3 || comp.length > 14) continue;
                const xs = comp.map((q) => q[0]), zs = comp.map((q) => q[1]), top = base + Math.max(...comp.map((q) => q[2])), bot = base + Math.min(...comp.map((q) => q[3])) - 0.5;
                const x0 = Math.min(...xs), x1 = Math.max(...xs) + 0.45, z0 = Math.min(...zs), z1 = Math.max(...zs) + 0.45, brick = shade(hsh > 0.45 ? [158, 98, 76] : [196, 188, 170], 0.9 + spatialHash01(x0, z0, 3) * 0.2), C4 = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
                C4.forEach((a, i) => { const d = C4[(i + 1) % 4]; emit(c, 1, brick, [a[0], bot, a[1]], [d[0], top, d[1]], [d[0], bot, d[1]]); emit(c, 1, brick, [a[0], bot, a[1]], [a[0], top, a[1]], [d[0], top, d[1]]); });
                up(c, 1, shade(brick, 0.7), [x0, top, z0], [x1, top, z0], [x1, top, z1]); up(c, 1, shade(brick, 0.7), [x0, top, z0], [x1, top, z1], [x0, top, z1]); count++; stats.cheminees++;
            }
        }
    }
}
const parts = [];
for (const c of cells.values()) { const h = Buffer.alloc(6); h.writeInt8(c.i, 0); h.writeInt8(c.j, 1); h.writeUInt32LE(c.n, 2); parts.push(h, ...c.data); }
fs.writeFileSync(path.join(OUT, 'roofs.bin'), zlib.gzipSync(Buffer.concat(parts), { level: 9 }));
console.log({ ...stats, cases: cells.size, Mo: +(fs.statSync(path.join(OUT, 'roofs.bin')).size / 1e6).toFixed(1) });
