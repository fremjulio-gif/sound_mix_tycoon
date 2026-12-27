import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Toits réels des immeubles (scripts/build_roofs.mjs, relevé laser IGN LiDAR HD) : pentes d'ardoise, zinc ou tuile,
 * toits plats, pignons et cheminées. Ils remplacent les toits schématiques des tuiles.
 */
const CELL = 300, _r = { cells: [], ready: false, x: 1e9, z: 1e9 };
export const areRoofsReady = () => _r.ready;
// pentes raides repérées au mètre près : seules elles portent des lucarnes
const G = 2800, steep = new Uint8Array(G * G);
const mark = (x, z) => { const i = Math.floor(x + 1400), j = Math.floor(z + 1400); if (i >= 0 && j >= 0 && i < G && j < G) steep[j * G + i] = 1; };
export const isSteepRoof = (x, z) => steep[Math.floor(z + 1400) * G + Math.floor(x + 1400)] === 1;

function tileTexture(draw) { const c = document.createElement('canvas'); c.width = c.height = 256; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t; }
const noise = (i) => { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); };

export async function loadNantesRoofs(root) {
    try {
        const res = await fetch('./assets/nantes/roofs.bin'); if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), dv = new DataView(buf);
        // rangs d'ardoises (2,4 m par motif)
        const slate = tileTexture((g) => { g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 256, 256); const rows = 14, h = 256 / rows; let k = 0; for (let j = 0; j < rows; j++) { for (let x = -(j % 2) * 9; x < 256; x += 18) { const v = 205 + Math.floor(noise(++k) * 50); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 1, j * h + 1, 16, h - 1); } g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, j * h, 256, 2); } });
        const flat = tileTexture((g) => { g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 2600; i++) { const v = 170 + Math.floor(noise(i) * 85); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(noise(i + 0.3) * 256, noise(i + 0.7) * 256, 3, 3); } });
        const mats = [new THREE.MeshStandardMaterial({ map: slate, vertexColors: true, roughness: 0.58, metalness: 0.1 }), new THREE.MeshStandardMaterial({ map: flat, vertexColors: true, roughness: 0.86, metalness: 0.02 })];
        mats.forEach(setupMaterialForCsm);
        const lin = new Float32Array(256); const tmp = new THREE.Color(); for (let i = 0; i < 256; i++) lin[i] = tmp.setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r;
        let o = 0, t0 = performance.now();
        while (o < buf.byteLength) {
            const ci = dv.getInt8(o), cj = dv.getInt8(o + 1), n = dv.getUint32(o + 2, true); o += 6; const ox = ci * CELL, oz = cj * CELL;
            const count = [0, 0]; for (let t = 0; t < n; t++) count[dv.getUint8(o + t * 22)]++;
            const G = count.map((c) => ({ p: new Float32Array(c * 9), n: new Float32Array(c * 9), c: new Float32Array(c * 9), u: new Float32Array(c * 6), k: 0 }));
            for (let t = 0; t < n; t++, o += 22) {
                const type = dv.getUint8(o), g = G[type], k = g.k++ * 9, r = lin[dv.getUint8(o + 1)], gr = lin[dv.getUint8(o + 2)], b = lin[dv.getUint8(o + 3)], P = g.p;
                for (let v = 0; v < 3; v++) { P[k + v * 3] = ox + dv.getInt16(o + 4 + v * 6, true) * 0.02; P[k + v * 3 + 1] = dv.getInt16(o + 6 + v * 6, true) * 0.02; P[k + v * 3 + 2] = oz + dv.getInt16(o + 8 + v * 6, true) * 0.02; }
                const ux = P[k + 3] - P[k], uy = P[k + 4] - P[k + 1], uz = P[k + 5] - P[k + 2], vx = P[k + 6] - P[k], vy = P[k + 7] - P[k + 1], vz = P[k + 8] - P[k + 2];
                let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
                if (type === 0 && ny > 0.25 && ny < 0.84) for (let s = 0; s <= 1; s += 0.2) for (let q = 0; q <= 1 - s; q += 0.2) mark(P[k] + ux * s + vx * q, P[k + 2] + uz * s + vz * q);
                // uv le long de la courbe de niveau puis dans la pente : les rangs d'ardoise restent horizontaux
                const h = Math.hypot(nx, nz), tx = h > 1e-3 ? nz / h : 1, tz = h > 1e-3 ? -nx / h : 0, bx = ny * tz, by = nz * tx - nx * tz, bz = -ny * tx, scale = type === 0 ? 2.4 : 4;
                for (let v = 0; v < 3; v++) { const q = k + v * 3; g.n[q] = nx; g.n[q + 1] = ny; g.n[q + 2] = nz; g.c[q] = r; g.c[q + 1] = gr; g.c[q + 2] = b; const uvk = (k / 9) * 6 + v * 2; g.u[uvk] = (P[q] * tx + P[q + 2] * tz) / scale; g.u[uvk + 1] = (P[q] * bx + P[q + 1] * by + P[q + 2] * bz) / scale; }
            }
            const meshes = [];
            G.forEach((g, type) => {
                if (!g.k) return; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(g.p, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(g.n, 3)); geo.setAttribute('color', new THREE.BufferAttribute(g.c, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(g.u, 2)); geo.computeBoundingSphere();
                const m = new THREE.Mesh(geo, mats[type]); m.name = 'Toits'; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.dynamic = true; root.add(m); meshes.push(m);
            });
            _r.cells.push({ x: ox + CELL / 2, z: oz + CELL / 2, meshes });
            if (performance.now() - t0 > 8) { await new Promise((q) => setTimeout(q, 0)); t0 = performance.now(); }
        }
        _r.ready = true; window._roofsReady = true;
    } catch (e) { console.warn('[Toits] relevé indisponible, toits des tuiles conservés :', e); }
}

/** Les ombres portées ne concernent que les cases proches. */
export function updateNantesRoofs(x, z) {
    if (!_r.ready || Math.hypot(x - _r.x, z - _r.z) < 20) return; _r.x = x; _r.z = z;
    for (const c of _r.cells) { const near = Math.hypot(x - c.x, z - c.z) < 330; for (const m of c.meshes) m.castShadow = near; }
}

const _v = new THREE.Vector3();
/** Tuiles GLB : masque leurs toits schématiques, et les cheminées et lucarnes en boîte qui les accompagnaient. */
export function stripTileRoofs(tile) {
    tile.updateMatrixWorld(true);
    tile.traverse((o) => {
        const name = (o.isMesh && (o.userData.mat || o.material.name)) || ''; if (!name) return;
        if (/^mat_roof_/.test(name)) { o.visible = false; return; }
        if (!/brick|tuffeau/.test(name) || !o.geometry.index) return;
        const P = o.geometry.attributes.position, ix = o.geometry.index.array, keep = []; let cut = 0;
        for (let i = 0; i < ix.length; i += 3) {
            let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
            for (let k = 0; k < 3; k++) { _v.fromBufferAttribute(P, ix[i + k]).applyMatrix4(o.matrixWorld); x0 = Math.min(x0, _v.x); x1 = Math.max(x1, _v.x); y0 = Math.min(y0, _v.y); y1 = Math.max(y1, _v.y); z0 = Math.min(z0, _v.z); z1 = Math.max(z1, _v.z); }
            if (x1 - x0 < 0.9 && z1 - z0 < 0.9 && y1 - y0 < 1.5) cut++; else keep.push(ix[i], ix[i + 1], ix[i + 2]);
        }
        if (cut) o.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
    });
}
