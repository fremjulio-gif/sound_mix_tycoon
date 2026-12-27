/**
 * Emprises exactes des immeubles pour les collisions et la caméra (IGN BD TOPO).
 * Sortie : assets/nantes/colliders.json = [[sommet, x0, z0, x1, z1, ...], ...] en décimètres.
 *   node scripts/build_colliders.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { HALF_EXTENT, MONUMENT_EXCLUSIONS, polygonParts, cleanRing, normalizeRingWinding, signedAreaXZ, makeMntSampler } from './build_nantes_tiles.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), RAW = path.join(ROOT, 'raw_data', 'nantes');
const read = (f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')), ign = read('ign_buildings.json'), mntAt = makeMntSampler(read('ign_mnt.json'));
// Immeubles remplacés par un monument (qui fournit ses propres collisions) : mêmes règles que les toits
const CLEAR = [[615.9, -361.7, 100, ['Château', 'Tour, donjon']], [-6, -322, 30, null], [-496, 803, 14, null], [-467, 863, 12, null], [-824, 700, 8, null]];

/** Douglas-Peucker sur un anneau : garde la forme à 25 cm près, sans plafond de sommets. */
function simplify(ring, tol) {
    if (ring.length <= 4) return ring;
    let far = 1, best = -1; for (let i = 1; i < ring.length; i++) { const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (d > best) { best = d; far = i; } }
    const rdp = (pts) => {
        const [a, b] = [pts[0], pts[pts.length - 1]], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1e-9; let m = 0, k = 0;
        for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((pts[i][0] - a[0]) * dz - (pts[i][1] - a[1]) * dx) / L; if (d > m) { m = d; k = i; } }
        return m > tol ? [...rdp(pts.slice(0, k + 1)).slice(0, -1), ...rdp(pts.slice(k))] : [a, b];
    };
    return [...rdp(ring.slice(0, far + 1)).slice(0, -1), ...rdp([...ring.slice(far), ring[0]]).slice(0, -1)];
}

const out = [];
for (const f of (Array.isArray(ign) ? ign : ign.features)) {
    const props = f.properties || {};
    for (const poly of polygonParts(f.geometry)) {
        let ring = cleanRing(poly[0]); if (!ring) continue; ring = normalizeRingWinding(ring, true);
        if (Math.abs(signedAreaXZ(ring)) < 2) continue;
        const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
        if (Math.abs(cx) > HALF_EXTENT || Math.abs(cz) > HALF_EXTENT) continue;
        if (MONUMENT_EXCLUSIONS.some((m) => m.name !== 'Passage Pommeraye' && Math.hypot(cx - m.x, cz - m.z) < m.r)) continue;
        if (CLEAR.some(([x, z, r, natures]) => Math.hypot(cx - x, cz - z) < r && (!natures || natures.includes(props.nature)))) continue;
        const h = Math.max(3.5, Number(props.hauteur) || (Number(props.nombre_d_etages) * 3.1) || 8.5), base = Math.max(mntAt(cx, cz), 0);
        out.push([Math.round((base + h + 4) * 10), ...simplify(ring, 0.25).flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)])]);
    }
}
const file = path.join(ROOT, 'assets', 'nantes', 'colliders.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log({ immeubles: out.length, Mo: +(fs.statSync(file).size / 1e6).toFixed(2) });
