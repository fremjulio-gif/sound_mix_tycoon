/**
 * Terrasses de café devant les commerces du centre.
 * Entrées : facades_*.json (rez-de-chaussée commerçants), colliders.json (immeubles), roads.json (chaussées).
 * Sortie : assets/nantes/terraces.json = [[x, z, cap (radians, vers la rue), tables, couleur], ...]
 *   node scripts/build_terraces.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const A = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'nantes'), read = (f) => JSON.parse(fs.readFileSync(path.join(A, f), 'utf8'));
const roads = read('roads.json').net || [], buildings = read('colliders.json');
const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

const inPoly = (x, z, d) => { let c = false; for (let i = 1, j = d.length - 2; i < d.length; j = i, i += 2) { const ax = d[i] / 10, az = d[i + 1] / 10, bx = d[j] / 10, bz = d[j + 1] / 10; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; };
const near = new Map();
for (const d of buildings) { const k = `${Math.floor(d[1] / 500)}_${Math.floor(d[2] / 500)}`; if (!near.has(k)) near.set(k, []); near.get(k).push(d); }
const built = (x, z) => { const i = Math.floor(x / 50), j = Math.floor(z / 50); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const d of near.get(`${i + a}_${j + b}`) || []) if (inPoly(x, z, d)) return true; return false; };
function roadGap(x, z) { // distance au bord de chaussée le plus proche
    let best = 99;
    for (const [hw, , lat, , ...p] of roads) {
        if (Math.abs(p[0] - x) > 250 || Math.abs(p[1] - z) > 250) continue;
        for (let i = 2; i < p.length; i += 2) { const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - hw - Math.abs(lat)); }
    }
    return best;
}
const inCore = (x, z) => Math.min(Math.hypot((x + 60) / 560, (z + 180) / 360), Math.hypot((x - 330) / 330, (z + 230) / 330)) < 1;

const out = [], taken = [];
for (const zone of ['graslin', 'centre', 'ville']) {
    for (const b of read(`facades_${zone}.json`).buildings) {
        if (!b.s || b.m) continue;
        for (const [x0, z0, x1, z1, party] of b.e) {
            const L = Math.hypot(x1 - x0, z1 - z0); if (L < 6 || party > 0) continue;
            const ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz, nz = ux, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, x = mx + nx * 1.9, z = mz + nz * 1.9;
            if (!inCore(x, z) || hash(mx, mz) > 0.42 || taken.some(([a, c]) => Math.hypot(a - x, c - z) < 9)) continue;
            const tables = Math.max(2, Math.min(4, Math.floor((L - 2) / 2.1)));
            const clear = [-1, 0, 1].every((e) => [0.9, 2.2, 3.4].every((o) => { const px = mx + nx * o + ux * e * tables, pz = mz + nz * o + uz * e * tables; return !built(px, pz) && (o > 3 || roadGap(px, pz) > 0.3); }));
            if (!clear) continue;
            taken.push([x, z]);
            out.push([+x.toFixed(2), +z.toFixed(2), +Math.atan2(nx, nz).toFixed(3), tables, Math.floor(hash(mz, mx) * 5)]);
        }
    }
}
fs.writeFileSync(path.join(A, 'terraces.json'), JSON.stringify(out));
console.log({ terrasses: out.length, tables: out.reduce((s, t) => s + t[3], 0) });
