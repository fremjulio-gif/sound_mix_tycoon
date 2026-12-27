/**
 * Bateaux amarrés le long des quais : péniches de l'Erdre et de la Loyre, vedettes, voiliers et leurs pontons.
 * Une seule géométrie par secteur de 250 m.
 */
import { Kit, M, O } from './monument-kit.js';
import { addCircle } from './obstacles.js';

const PI = Math.PI;
const rng = (seed) => { let s = (seed * 2654435761) >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** Coque : contour vu de dessus (étrave vers +Z), flancs légèrement évasés et pont. */
function hull(k, L, W, H, kind, deck) {
    const half = [[0, -L / 2], [W * 0.42, -L / 2 + 0.3], [W / 2, -L / 2 + 1.6], [W / 2, L * 0.22], [W * 0.36, L * 0.38], [W * 0.16, L * 0.47], [0, L / 2]];
    const ring = [...half, ...half.slice(1, -1).reverse().map(([x, z]) => [-x, z])], low = ring.map(([x, z]) => [x * 0.82, z * 0.96]);
    k.walls(low, -0.5, H, kind, 0, ring); k.cap(ring, H, deck); k.walls(ring, H - 0.12, H + 0.14, M.STEEL);
}
function barge(k, r) { // péniche habitée : longue cale, roufs, timonerie à l'arrière, plantes sur le pont
    const L = 19 + r() * 9, W = 4.6, H = 1.05, paint = [M.STEEL, M.BLUE, M.RED, M.BRONZE][Math.floor(r() * 4)];
    hull(k, L, W, H, paint, M.WOOD);
    const c = r() > 0.5 ? M.MARBLE : M.WOOD; k.box(0, H, -0.5, W - 1.1, 1.05, L * 0.5, c, 0, M.LEAD);
    for (let z = -L * 0.22; z < L * 0.22; z += 2.1) for (const e of [-1, 1]) k.open(e * (W / 2 - 0.55), H + 0.25, z, 1.1, 0.6, e * PI / 2, O.FOYER);
    k.box(0, H, -L / 2 + 3.4, 2.6, 2.1, 2.8, M.MARBLE, 0, M.STEEL); for (const e of [-1, 1]) k.open(e * 1.31, H + 1.0, -L / 2 + 3.4, 2.0, 0.8, e * PI / 2, O.FOYER); k.open(0, H + 1.0, -L / 2 + 4.82, 2.0, 0.8, 0, O.FOYER);
    k.tube([[0.8, H + 2.1, -L / 2 + 3], [0.8, H + 3.4, -L / 2 + 3]], 0.09, M.STEEL, 6);
    for (let i = 0; i < 5; i++) { const z = L * 0.28 + i * 0.55 - r(), x = (r() - 0.5) * (W - 2); if (z < L * 0.4) { k.drum(x, z, 0.24, H, H + 0.4, M.BRICK, 8); k.ball(x, H + 0.72, z, 0.36, 0.4, 0.36, M.BRONZE, 7); } }
    for (const z of [-L / 2 + 0.8, L * 0.34]) for (const e of [-1, 1]) k.tube([[e * (W / 2 - 0.35), H, z], [e * (W / 2 - 0.35), H + 0.35, z]], 0.12, M.STEEL, 6);
    return { L, W };
}
function cruiser(k, r) { // vedette de plaisance
    const L = 6.5 + r() * 2.5, W = 2.5, H = 0.75; hull(k, L, W, H, M.MARBLE, M.MARBLE);
    k.box(0, H, -0.3, W - 0.7, 0.85, L * 0.36, M.MARBLE, 0, M.MARBLE); for (const e of [-1, 1]) k.open(e * (W / 2 - 0.35), H + 0.3, -0.3, L * 0.28, 0.42, e * PI / 2, O.FOYER); k.open(0, H + 0.3, -0.3 + L * 0.18, W - 1.0, 0.42, 0, O.FOYER);
    k.box(0, H, -L / 2 + 1.1, W - 0.8, 0.35, 1.2, [M.BLUE, M.RED, M.WOOD][Math.floor(r() * 3)], 0);
    k.tube([[-W / 2 + 0.25, H + 0.1, 0.8], [0, H + 0.75, L / 2 - 0.5], [W / 2 - 0.25, H + 0.1, 0.8]], 0.03, M.STEEL, 4);
    return { L, W };
}
function sailboat(k, r) {
    const L = 7 + r() * 3, W = 2.6, H = 0.7; hull(k, L, W, H, r() > 0.6 ? M.BLUE : M.MARBLE, M.WOOD);
    k.box(0, H, -0.6, 1.5, 0.55, L * 0.3, M.MARBLE, 0, M.MARBLE); const top = H + L * 1.15;
    k.tube([[0, H, 0.5], [0, top, 0.5]], 0.07, M.MARBLE, 6); k.tube([[0, H + 1.3, 0.5], [0, H + 1.3, -L * 0.34]], 0.06, M.MARBLE, 5); k.tube([[0, H + 1.45, 0.4], [0, H + 1.5, -L * 0.32]], 0.16, [M.BLUE, M.RED, M.SAIL][Math.floor(r() * 3)], 7);
    for (const [x, z] of [[0, L / 2 - 0.1], [0, -L / 2 + 0.2], [-W / 2 + 0.2, 0.4], [W / 2 - 0.2, 0.4]]) k.tube([[0, top - 0.2, 0.5], [x, H + 0.1, z]], 0.012, M.STEEL, 3);
    return { L, W };
}

export function buildBoats(root, runs, shore) {
    const cells = new Map(), taken = [], r = rng(2026);
    const wet = (x, z, ux, uz, L) => [-0.5, -0.25, 0, 0.25, 0.5].every((f) => shore(x + ux * L * f, z + uz * L * f) > 1.6);
    for (const run of runs) {
        let carry = 8 + r() * 20;
        for (let i = 2; i < run.length; i += 2) {
            const ax = run[i - 2], az = run[i - 1], bx = run[i], bz = run[i + 1], seg = Math.hypot(bx - ax, bz - az); if (seg < 0.05) continue;
            const ux = (bx - ax) / seg, uz = (bz - az) / seg; let nx = -uz, nz = ux;
            if (shore((ax + bx) / 2 + nx * 3, (az + bz) / 2 + nz * 3) < shore((ax + bx) / 2 - nx * 3, (az + bz) / 2 - nz * 3)) { nx = -nx; nz = -nz; }
            for (; carry < seg; carry += 26 + r() * 46) {
                const erdre = az < -500, roll = r(), type = erdre ? (roll < 0.62 ? barge : (roll < 0.88 ? cruiser : sailboat)) : (roll < 0.3 ? barge : (roll < 0.68 ? cruiser : sailboat));
                const size = type === barge ? [28, 4.6] : [10, 2.6], off = size[1] / 2 + 1.5, x = ax + ux * carry + nx * off, z = az + uz * carry + nz * off;
                if (Math.abs(x) > 1370 || Math.abs(z) > 1370 || !wet(x, z, ux, uz, size[0]) || taken.some(([a, b, l]) => Math.hypot(a - x, b - z) < (l + size[0]) / 2 + 3)) continue;
                taken.push([x, z, size[0]]);
                const key = `${Math.floor(x / 250)}_${Math.floor(z / 250)}`; let c = cells.get(key); if (!c) cells.set(key, c = { k: new Kit(), x: (Math.floor(x / 250) + 0.5) * 250, z: (Math.floor(z / 250) + 0.5) * 250 });
                const k = c.k, ry = Math.atan2(ux, uz) + (r() > 0.5 ? PI : 0); k.at(x - c.x, 0.05, z - c.z, ry + (r() - 0.5) * 0.03);
                const { L, W } = type(k, r);
                // amarres jusqu'au quai, et ponton flottant pour les petits bateaux
                k.at(x - c.x, 0.05, z - c.z, Math.atan2(nx, nz));
                for (const e of [-1, 1]) k.tube([[e * L * 0.3, 0.9, -(off - W / 2) + 0.2], [e * L * 0.36, 1.2, -off]], 0.025, M.WOOD, 4);
                if (type !== barge && r() > 0.45) { k.box(0, -0.15, -off + 0.75, L * 0.85, 0.35, 1.3, M.WOOD, 0, M.WOOD); for (const e of [-1, 1]) k.tube([[e * L * 0.36, -0.6, -off + 0.75], [e * L * 0.36, 0.55, -off + 0.75]], 0.1, M.STEEL, 6); }
            }
            carry -= seg;
        }
    }
    for (const c of cells.values()) { const m = c.k.mesh('Bateaux'); m.position.set(c.x, 0, c.z); m.matrixAutoUpdate = false; m.updateMatrix(); root.add(m); }
    return taken.length;
}
