import { THREE } from '../core/libs.js';
import { addGroundDetail, applyScan, getPaving } from './city-materials.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { buildBoats } from './boats.js';

/** Bord de l'eau : distance signée à la rive (m, > 0 dans l'eau) lue dans water.png, et murs de quai en pierre. */
const _w = { data: null, n: 0, tex: { value: null }, on: { value: 0 } }, HALF = 1400, RANGE = 12;
export const waterUniforms = { uWaterMap: _w.tex, uWaterOn: _w.on };

export function shoreDistance(x, z) {
    if (!_w.data) return null;
    const n = _w.n, u = Math.max(0, Math.min(n - 1.001, (x + HALF) / (2 * HALF) * n - 0.5)), v = Math.max(0, Math.min(n - 1.001, (z + HALF) / (2 * HALF) * n - 0.5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, D = _w.data, k = j * n + i;
    return (((D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + n] * (1 - a) + D[k + n + 1] * a) * b) / 127.5 - 1) * RANGE;
}

export async function loadWaterEdge(root, ground, onReady) {
    try {
        const img = await new THREE.ImageLoader().loadAsync('./assets/nantes/water.png'), n = img.width, c = document.createElement('canvas'); c.width = c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, n, n).data, out = new Uint8Array(n * n); for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
        const t = new THREE.DataTexture(out, n, n, THREE.RedFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; _w.data = out; _w.n = n; _w.tex.value = t; _w.on.value = 1; if (onReady) onReady();
        const runs = await fetch('./assets/nantes/quays.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }); buildQuays(root, ground, runs); window._boats = buildBoats(root, runs, shoreDistance);
    } catch (e) { console.warn('[Quais] rives détaillées indisponibles :', e); }
}

function buildQuays(root, ground, runs) {
    const slab = getPaving('slab'), wall = addGroundDetail(new THREE.MeshStandardMaterial({ color: '#b3aea4', map: slab.map, bumpMap: slab.bumpMap, bumpScale: 1.6, vertexColors: true, roughness: 0.9, metalness: 0.02, side: THREE.DoubleSide })), cope = addGroundDetail(new THREE.MeshStandardMaterial({ color: '#aeaba4', roughness: 0.82, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    [wall, cope].forEach(setupMaterialForCsm);
    applyScan(wall, 'quai', { normal: 1.2, tint: '#cfc8ba', repeat: 2 }); applyScan(cope, 'dalles', { normal: 0.8, tint: '#c9c6bf' }); const cells = new Map();
    const B = () => ({ p: [], n: [], u: [], c: [], i: [] }), quad = (b, v, n, uv, col) => { const o = b.p.length / 3; v.forEach((q) => b.p.push(...q)); for (let k = 0; k < 4; k++) { b.n.push(...n); b.c.push(...col[k]); } b.u.push(...uv); b.i.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    for (const r of runs) for (let i = 2, s = 0; i < r.length; i += 2) {
        const ax = r[i - 2], az = r[i - 1], bx = r[i], bz = r[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue; const steps = Math.max(1, Math.ceil(L / 10)), ux = (bx - ax) / L, uz = (bz - az) / L; let nx = -uz, nz = ux; if (shoreDistance((ax + bx) / 2 + nx * 2.5, (az + bz) / 2 + nz * 2.5) < shoreDistance((ax + bx) / 2 - nx * 2.5, (az + bz) / 2 - nz * 2.5)) { nx = -nx; nz = -nz; }
        for (let k = 0; k < steps; k++) {
            const P = (t) => [ax + ux * L * t, az + uz * L * t], [x0, z0] = P(k / steps), [x1, z1] = P((k + 1) / steps), y0 = ground(x0, z0) - 0.03, y1 = ground(x1, z1) - 0.03, l = L / steps, key = `${Math.floor(x0 / 200)}_${Math.floor(z0 / 200)}`;
            let c = cells.get(key); if (!c) cells.set(key, c = { w: B(), t: B(), x: (Math.floor(x0 / 200) + 0.5) * 200, z: (Math.floor(z0 / 200) + 0.5) * 200 }); const wet = [0.32, 0.36, 0.30], dry = [1, 1, 1];
            quad(c.w, [[x0 + nx * 0.06, -1.6, z0 + nz * 0.06], [x1 + nx * 0.06, -1.6, z1 + nz * 0.06], [x1 + nx * 0.06, y1, z1 + nz * 0.06], [x0 + nx * 0.06, y0, z0 + nz * 0.06]], [nx, 0, nz], [s / 4, -0.4, (s + l) / 4, -0.4, (s + l) / 4, y1 / 4, s / 4, y0 / 4], [wet, wet, dry, dry]);
            const o = 0.05, q = 0.62, up = [0, 1, 0]; quad(c.t, [[x0 + nx * 0.14, y0 + o, z0 + nz * 0.14], [x1 + nx * 0.14, y1 + o, z1 + nz * 0.14], [x1 - nx * q, y1 + o, z1 - nz * q], [x0 - nx * q, y0 + o, z0 - nz * q]], up, [0, 0, 1, 0, 1, 1, 0, 1], [dry, dry, dry, dry]); quad(c.t, [[x0 + nx * 0.14, y0 - 0.22, z0 + nz * 0.14], [x1 + nx * 0.14, y1 - 0.22, z1 + nz * 0.14], [x1 + nx * 0.14, y1 + o, z1 + nz * 0.14], [x0 + nx * 0.14, y0 + o, z0 + nz * 0.14]], [nx, 0, nz], [0, 0, 1, 0, 1, 1, 0, 1], [dry, dry, dry, dry]); quad(c.t, [[x0 - nx * q, y0 - 0.2, z0 - nz * q], [x1 - nx * q, y1 - 0.2, z1 - nz * q], [x1 - nx * q, y1 + o, z1 - nz * q], [x0 - nx * q, y0 + o, z0 - nz * q]], [-nx, 0, -nz], [0, 0, 1, 0, 1, 1, 0, 1], [dry, dry, dry, dry]); s += l;
        }
    }
    for (const c of cells.values()) for (const [b, m] of [[c.w, wall], [c.t, cope]]) {
        const p = b.p, n = b.n, ix = b.i; for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, e = ix[i + 1] * 3, f = ix[i + 2] * 3, ux = p[e] - p[a], uy = p[e + 1] - p[a + 1], uz = p[e + 2] - p[a + 2], vx = p[f] - p[a], vy = p[f + 1] - p[a + 1], vz = p[f + 2] - p[a + 2]; if ((uy * vz - uz * vy) * n[a] + (uz * vx - ux * vz) * n[a + 1] + (ux * vy - uy * vx) * n[a + 2] < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3)); g.setIndex(ix); const o = new THREE.Mesh(g, m); o.name = 'Quais'; o.receiveShadow = true; o.matrixAutoUpdate = false; root.add(o);
    }
}
