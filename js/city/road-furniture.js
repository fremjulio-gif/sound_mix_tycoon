import { whiteMap } from './white-map.js';
import { addCircle } from './obstacles.js';
import { addKnockable } from './knock.js';
import { THREE } from '../core/libs.js';
import { getQuality } from '../core/quality.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { roadDrop } from './nantes-streets.js';

/** Mobilier de voirie posé d'après OpenStreetMap : feux, stops, cédez-le-passage, arrêts de bus, potelets, avaloirs. */
const _f = { sets: [], x: 1e9, z: 1e9, grid: new Map(), t: 0, phase: -1, ready: false }, _d = new THREE.Object3D(), G = 40;
const RED = new THREE.Color(3.2, 0.10, 0.05), AMBER = new THREE.Color(3.0, 1.25, 0.08), GREEN = new THREE.Color(0.10, 2.4, 0.75), OFF = [new THREE.Color(0.055, 0.008, 0.006), new THREE.Color(0.05, 0.03, 0.004), new THREE.Color(0.005, 0.04, 0.02)];

/** 0 rouge, 1 orange, 2 vert : cycle de 34 s, axes perpendiculaires en opposition. */
function lightState(yaw) { const c = (_f.t + (Math.abs(Math.sin(yaw)) > 0.707 ? 17 : 0)) % 34; return c < 13 ? 2 : (c < 15.5 ? 1 : 0); }

/** Distance au feu rouge ou orange qui s'adresse à un véhicule, ou null. */
/** Poteaux d'arrêt de bus, pour que les TempoBus s'y arrêtent. */
export const busStops = () => (_f.busStops || []);
export function redLightAhead(x, z, fx, fz) {
    if (!_f.ready) return null; let best = null; const i = Math.floor(x / G), j = Math.floor(z / G);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of _f.grid.get(`${i + a}_${j + b}`) || []) { const dx = s[0] - x, dz = s[1] - z, f = dx * fx + dz * fz; if (f < 1.5 || f > 24 || Math.abs(dx * fz - dz * fx) > 7 || Math.sin(s[2]) * fx + Math.cos(s[2]) * fz > -0.75) continue; if (lightState(s[2]) !== 2 && (best === null || f < best)) best = f; }
    return best;
}

function merge(list) { // [géométrie, couleur]
    const p = [], n = [], c = [], u = [], ix = [];
    for (const [g, hex, uv] of list) { const o = p.length / 3, P = g.attributes.position, k = new THREE.Color(hex); p.push(...P.array); n.push(...g.attributes.normal.array); for (let i = 0; i < P.count; i++) { c.push(k.r, k.g, k.b); u.push(...(uv ? [uv[0] + g.attributes.uv.getX(i) * uv[2], uv[1] + g.attributes.uv.getY(i) * uv[2]] : [0.02, 0.02])); } for (const i of g.index.array) ix.push(o + i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); return g;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), rod = (r, h, x, y, z, k = 10) => new THREE.CylinderGeometry(r, r, h, k).translate(x, y + h / 2, z), face = (s, x, y, z) => new THREE.PlaneGeometry(s, s).translate(x, y, z);

/** Planche 2 x 2 : fond blanc, stop, cédez-le-passage, tête d'arrêt de bus. */
function signs() {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S * 2; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, S, S, S);
    const poly = (n, r, a, cx, cy) => { g.beginPath(); for (let i = 0; i < n; i++) g.lineTo(cx + Math.cos(a + i / n * 6.2832) * r, cy + Math.sin(a + i / n * 6.2832) * r); g.closePath(); };
    g.fillStyle = '#fff'; poly(8, 126, Math.PI / 8, 128, 128); g.fill(); g.fillStyle = '#b3121d'; poly(8, 116, Math.PI / 8, 128, 128); g.fill(); g.fillStyle = '#fff'; g.font = '800 84px Outfit, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 128, 134, 196);
    g.lineJoin = 'round'; g.fillStyle = '#fff'; g.strokeStyle = '#b3121d'; g.lineWidth = 30; poly(3, 122, Math.PI / 2, 384, 100); g.fill(); g.stroke();
    g.fillStyle = '#0f5a45'; g.beginPath(); g.roundRect(S + 6, S + 6, S - 12, S - 12, 26); g.fill(); g.fillStyle = '#fff'; g.font = '800 92px Outfit, Arial, sans-serif'; g.fillText('BUS', 384, 352); g.font = '600 38px Outfit, Arial, sans-serif'; g.fillText('TempoBus', 384, 436);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function loadRoadFurniture(root, ground, furn) {
    const base = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.35 }), plate = new THREE.MeshStandardMaterial({ map: signs(), vertexColors: true, alphaTest: 0.5, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide }), lens = new THREE.MeshBasicMaterial({ color: '#ffffff' }), glass = new THREE.MeshStandardMaterial({ map: whiteMap(), color: '#9fb6bd', roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false });
    [base, plate].forEach(setupMaterialForCsm); const grey = '#80868a', dark = '#1a1d20', alu = '#9aa0a4';
    const add = (list, step, far, meshes, solid = 0) => { const items = []; for (let i = 0; i < list.length; i += step) { const x = list[i], z = list[i + 1]; if (solid) addCircle(x, z, solid, 2.8); items.push({ x, z, y: ground(x, z) - Math.max(0, roadDrop(x, z)), yaw: step > 2 ? list[i + 2] : 0, ext: list[i + 3] }); } _f.sets.push({ items, far, near: [], meshes: meshes.map(([geo, mat, max, o = {}]) => { const m = new THREE.InstancedMesh(geo, mat, max); m.frustumCulled = false; m.count = 0; m.receiveShadow = !o.glow; m.castShadow = Boolean(o.shadow); m.userData.lodRegistered = true; m.name = o.name || 'Voirie'; root.add(m); return { m, max, ...o }; }) }); return _f.sets[_f.sets.length - 1]; };
    // Feu tricolore français : mât gris, caisson noir liseré de blanc, répétiteur à hauteur des yeux
    _f.feux = add(furn.feux, 3, 230, [[merge([[rod(0.055, 3.45, 0, 0, 0), grey], [rod(0.10, 0.5, 0, 0, 0), dark], [box(0.44, 1.04, 0.03, 0, 2.98, 0.10), '#e8e8e4'], [box(0.38, 0.98, 0.05, 0, 2.98, 0.115), dark], [box(0.27, 0.86, 0.17, 0, 2.98, 0.20), dark], [box(0.13, 0.36, 0.09, 0, 1.52, 0.09), dark], ...[3.27, 2.98, 2.69].map((y) => [box(0.25, 0.02, 0.15, 0, y + 0.125, 0.35), dark])]), base, 90, { shadow: true, name: 'Feux' }]], 0.16);
    const L = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16), lens, 90 * 6); L.frustumCulled = false; L.count = 0; L.setColorAt(0, RED); L.userData.lodRegistered = true; root.add(L); _f.lens = L;
    const post = (h) => [rod(0.032, h, 0, 0, 0, 8), alu];
    add(furn.stops, 3, 170, [[merge([post(2.55)]), base, 40, {}], [merge([[face(0.72, 0, 2.28, 0.045), '#ffffff', [0, 0.5, 0.5]]]), plate, 40, { name: 'Stop' }]], 0.09);
    add(furn.cedez, 3, 170, [[merge([post(2.5)]), base, 70, {}], [merge([[face(0.80, 0, 2.24, 0.045), '#ffffff', [0.5, 0.5, 0.5]]]), plate, 70, { name: 'Cedez' }]], 0.09);
    // Arrêt de bus : poteau et, là où il existe, abri vitré avec banc
    _f.busStops = []; for (let i = 0; i < furn.bus.length; i += 5) _f.busStops.push([furn.bus[i], furn.bus[i + 1]]);
    add(furn.bus, 5, 200, [[merge([[rod(0.04, 2.75, 0, 0, 0), dark], [box(0.36, 0.62, 0.03, 0, 1.5, 0.05), '#e9e9e6']]), base, 30, { shadow: true }], [merge([[face(0.46, 0, 2.55, 0.05), '#ffffff', [0.5, 0, 0.5]], [face(0.46, 0, 2.55, -0.05), '#ffffff', [0.5, 0, 0.5]]]), plate, 30, {}],
        [merge([[box(3.9, 0.09, 1.55, 2.6, 2.46, -0.35), dark], ...[0.75, 2.6, 4.45].map((x) => [box(0.07, 2.42, 0.07, x, 1.21, -1.02), dark]), [box(2.3, 0.05, 0.36, 2.4, 0.47, -0.78), '#7c5a3c'], [box(0.06, 0.45, 0.3, 1.5, 0.22, -0.78), dark], [box(0.06, 0.45, 0.3, 3.3, 0.22, -0.78), dark]]), base, 30, { shadow: true, only: true, name: 'Abribus' }], [merge([[box(3.7, 2.0, 0.012, 2.6, 1.28, -1.02), '#ffffff'], [box(0.012, 2.0, 1.1, 0.75, 1.28, -0.46), '#ffffff']]), glass, 30, { only: true }]], 0.3);
    const posts2 = add(furn.potelets, 2, 120, [[merge([[rod(0.042, 1.02, 0, 0, 0, 8), '#24282b'], [rod(0.046, 0.10, 0, 0.86, 0, 8), '#dcdcd8'], [new THREE.SphereGeometry(0.044, 8, 4).translate(0, 1.02, 0), '#24282b']]), base, 700, { name: 'Potelets' }]]);
    for (const it of posts2.items) addKnockable({ x: it.x, z: it.z, r: 0.09, h: 1.05, sound: 'metal', mass: 1,
        spawn() { const m = new THREE.Mesh(posts2.meshes[0].m.geometry, base); m.position.set(it.x, it.y, it.z); return m; },
        hide() { it.down = true; _f.x = 1e9; }, restore() { it.down = false; _f.x = 1e9; } });
    add(furn.avaloirs, 3, 70, [[merge([[box(0.34, 0.012, 0.52, 0, 0.004, 0), '#15171a'], ...[-0.18, -0.06, 0.06, 0.18].map((z) => [box(0.30, 0.012, 0.035, 0, 0.012, z), '#3a3e42'])]), base, 60, {}]]);
    for (const s of _f.feux.items) { const k = `${Math.floor(s.x / G)}_${Math.floor(s.z / G)}`; if (!_f.grid.has(k)) _f.grid.set(k, []); _f.grid.get(k).push([s.x, s.z, s.yaw]); }
    _f.ready = true;
}

function paintLights() {
    let n = 0; const L = _f.lens; for (const s of _f.feux.near) { const st = lightState(s.yaw), fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        for (const [y, r, o] of [[2.98, 0.095, 0.292], [1.52, 0.038, 0.14]]) for (let k = 0; k < 3; k++) { _d.position.set(s.x + fx * o, s.y + y + (1 - k) * (r > 0.05 ? 0.29 : 0.105), s.z + fz * o); _d.rotation.set(0, s.yaw, 0); _d.scale.setScalar(r); _d.updateMatrix(); L.setMatrixAt(n, _d.matrix); L.setColorAt(n++, k === st ? [RED, AMBER, GREEN][k] : OFF[k]); } }
    _d.scale.setScalar(1); L.count = n; L.visible = n > 0; L.instanceMatrix.needsUpdate = L.instanceColor.needsUpdate = true;
}

export function updateRoadFurniture(x, z, tSec) {
    if (!_f.ready) return; _f.t = tSec; const ph = [0, 13, 15.5, 17, 30, 32.5].filter((k) => k <= tSec % 34).length, moved = Math.hypot(x - _f.x, z - _f.z) > 12;
    if (moved) {
        _f.x = x; _f.z = z; const q = Math.max(0.5, Math.min(1.2, getQuality().dist));
        for (const S of _f.sets) { const R = S.far * q, near = []; for (const s of S.items) { const dx = s.x - x, dz = s.z - z, d = dx * dx + dz * dz; if (d < R * R) { s.d = d; near.push(s); } } near.sort((a, b) => a.d - b.d); S.near = near.slice(0, S.meshes[0].max);
            for (const M of S.meshes) { let n = 0; for (const s of S.near) { if (n >= M.max || (M.only && !s.ext) || s.down) continue; _d.position.set(s.x, s.y, s.z); _d.rotation.set(0, s.yaw, 0); _d.updateMatrix(); M.m.setMatrixAt(n++, _d.matrix); } M.m.count = n; M.m.visible = n > 0; M.m.instanceMatrix.needsUpdate = true; } }
    }
    if (moved || ph !== _f.phase) { _f.phase = ph; paintLights(); }
}
