/**
 * Terrasses de café (assets/nantes/terraces.json) et places assises de la ville : les habitants viennent s'y installer.
 */
import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { addKnockable } from './knock.js';

const CELL = 40, _s = { grid: new Map() };
const key = (x, z) => `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`;
/** Une place assise : position, orientation du regard. */
export function addSeat(x, z, yaw, lift = 0) { const k = key(x, z); if (!_s.grid.has(k)) _s.grid.set(k, []); _s.grid.get(k).push({ x, z, yaw, lift, taken: null }); }
export function seatsNear(x, z, r) {
    const out = [], n = Math.ceil(r / CELL), i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const s of _s.grid.get(`${i0 + i}_${j0 + j}`) || []) if (Math.hypot(s.x - x, s.z - z) < r) out.push(s);
    return out;
}

function merge(list) {
    const p = [], n = [], ix = [];
    for (const g of list) { const o = p.length / 3, P = g.attributes.position; p.push(...P.array); n.push(...g.attributes.normal.array); if (g.index) for (const i of g.index.array) ix.push(o + i); else for (let i = 0; i < P.count; i++) ix.push(o + i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); return g;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), rod = (r, h, x, y, z) => new THREE.CylinderGeometry(r, r, h, 4, 1, true).translate(x, y + h / 2, z);

const meshes = [];
/** Chaque chaise ou table reste dans la géométrie du pâté de maisons ; renversée, on l'efface et on en tire une copie. */
function knockable(it, ground, material) {
    const attr = () => it.c.mesh.geometry.attributes.position;
    let saved = null;
    addKnockable({ x: it.x, z: it.z, r: it.r, h: it.h, sound: it.sound, mass: it.mass,
        spawn() {
            const G = it.c.mesh.geometry, P = [], N = [], C = [], I = [], y = ground(it.x, it.z);
            for (const [o, n, i0, ni] of it.parts) {
                const base = P.length / 3;
                for (let k = o; k < o + n; k++) { P.push(G.attributes.position.getX(k) - it.x, G.attributes.position.getY(k) - y, G.attributes.position.getZ(k) - it.z); N.push(G.attributes.normal.getX(k), G.attributes.normal.getY(k), G.attributes.normal.getZ(k)); C.push(G.attributes.color.getX(k), G.attributes.color.getY(k), G.attributes.color.getZ(k)); }
                for (let k = i0; k < i0 + ni; k++) I.push(G.index.array[k] - o + base);
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
            const m = new THREE.Mesh(g, material); m.position.set(it.x, y, it.z); return m;
        },
        hide() {
            const a = attr(); saved = it.parts.map(([o, n]) => a.array.slice(o * 3, (o + n) * 3));
            for (const [o, n] of it.parts) for (let k = o; k < o + n; k++) a.setXYZ(k, it.x, -50, it.z);
            a.needsUpdate = true;
        },
        restore() { const a = attr(); it.parts.forEach(([o], i) => a.array.set(saved[i], o * 3)); a.needsUpdate = true; }
    });
}
/** Les terrasses ne sont dessinées qu'à portée de vue utile. */
export function updateTerraces(x, z) { for (const m of meshes) { const s = m.geometry.boundingSphere; m.visible = Math.hypot(s.center.x - x, s.center.z - z) < s.radius + 110; } }

export async function loadTerraces(root, ground) {
    try {
        const list = await fetch('./assets/nantes/terraces.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
        const chairGeo = merge([box(0.42, 0.04, 0.42, 0, 0.45, 0), box(0.42, 0.40, 0.04, 0, 0.72, -0.21), ...[[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]].map(([x, z]) => rod(0.018, 0.45, x, 0, z))]);
        const tableGeo = merge([new THREE.CylinderGeometry(0.34, 0.34, 0.035, 10).translate(0, 0.73, 0), rod(0.03, 0.72, 0, 0, 0), box(0.36, 0.03, 0.36, 0, 0.015, 0), rod(0.035, 0.12, 0.1, 0.75, 0.05), rod(0.03, 0.1, -0.11, 0.75, -0.07)]);
        const cone = new THREE.ConeGeometry(1.25, 0.42, 8, 1, true).translate(0, 2.46, 0), valance = new THREE.CylinderGeometry(1.25, 1.25, 0.16, 8, 1, true).translate(0, 2.17, 0);
        // dessous du parasol : les mêmes faces retournées, pour garder une matière à une seule face (bien moins coûteuse)
        const flip = (g) => { const h = g.clone(), i = h.index.array, n = h.attributes.normal.array; for (let k = 0; k < i.length; k += 3) { const t = i[k + 1]; i[k + 1] = i[k + 2]; i[k + 2] = t; } for (let k = 0; k < n.length; k++) n[k] = -n[k]; return h; };
        const poleGeo = rod(0.028, 2.45, 0, 0, 0), canopyGeo = merge([cone, valance, flip(cone), flip(valance)]);
        // Une seule géométrie colorée par pâté de maisons et une seule matière : quelques appels de dessin pour mille tables
        const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15, side: THREE.FrontSide }); setupMaterialForCsm(material);
        const tones = { wicker: new THREE.Color('#9a7a52'), top: new THREE.Color('#d9d6cf'), iron: new THREE.Color('#1d1f22') }, colors = ['#7f1d1d', '#e9e2d0', '#14452f', '#1e2a4a', '#c2702e'].map((c) => new THREE.Color(c)), cells = new Map();
        const cell = (x, z) => { const k = `${Math.floor(x / 120)}_${Math.floor(z / 120)}`; let c = cells.get(k); if (!c) cells.set(k, c = { p: [], n: [], c: [], i: [] }); return c; };
        const d = new THREE.Object3D(), v = new THREE.Vector3(), put = (c, geo, tone, x, z, yaw) => {
            d.position.set(x, ground(x, z), z); d.rotation.set(0, yaw, 0); d.updateMatrix();
            const o = c.p.length / 3, P = geo.attributes.position, N = geo.attributes.normal;
            for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(d.matrix); c.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).transformDirection(d.matrix); c.n.push(v.x, v.y, v.z); c.c.push(tone.r, tone.g, tone.b); }
            for (const i of geo.index.array) c.i.push(o + i);
            return [o, P.count, c.i.length - geo.index.count, geo.index.count];
        };
        const items = [];
        for (const [x, z, yaw, tables, color] of list) {
            const ax = Math.cos(yaw), az = -Math.sin(yaw), c = cell(x, z); // axe de la façade
            for (let i = 0; i < tables; i++) {
                const u = (i - (tables - 1) / 2) * 2.0, tx = x + ax * u, tz = z + az * u;
                const table = { c, x: tx, z: tz, parts: [put(c, tableGeo, tones.top, tx, tz, 0)], r: 0.42, h: 1.1, sound: 'wood', mass: 1.3 }; items.push(table);
                for (const e of [-1, 1]) { const cx = tx + ax * e * 0.62, cz = tz + az * e * 0.62, face = Math.atan2(-ax * e, -az * e); items.push({ c, x: cx, z: cz, parts: [put(c, chairGeo, tones.wicker, cx, cz, face)], r: 0.26, h: 1, sound: 'wood', mass: 0.8 }); addSeat(cx, cz, face); }
                if (i % 2 === 0) table.parts.push(put(c, poleGeo, tones.iron, tx, tz, 0), put(c, canopyGeo, colors[color], tx, tz, yaw));
            }
        }
        for (const c of cells.values()) {
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(c.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(c.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c.c, 3)); g.setIndex(c.i); g.computeBoundingSphere();
            const m = new THREE.Mesh(g, material); m.name = 'Terrasses'; m.castShadow = m.receiveShadow = true; m.userData.dynamic = true; m.matrixAutoUpdate = false; root.add(m); meshes.push(m); c.mesh = m;
        }
        for (const it of items) knockable(it, ground, material);
    } catch (e) { console.warn('[Terrasses] indisponibles :', e); }
}
