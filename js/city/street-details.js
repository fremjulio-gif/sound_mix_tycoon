/**
 * Détails de rue de Bounce City : poubelles, bancs, arceaux et vélos garés, trottinettes, colonnes d'affiches,
 * plaques de rue, barrières de chantier, plaques d'égout, rustines, fissures, taches et détritus.
 * Tout est posé au chargement d'après les trottoirs et les rues, puis dessiné seulement autour du joueur.
 */
import { THREE } from '../core/libs.js';
import { getQuality } from '../core/quality.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { plainDepth, whiteMap } from './white-map.js';
import { roadDrop } from './nantes-streets.js';
import { addCircle, buildingsNear, circlesNear, loadBuildingObstacles } from './obstacles.js';
import { addKnockable } from './knock.js';
import { addSeat } from './terraces.js';
import { bikeGeometry } from './vehicles.js';
import { RAMPS, RAMP_LEN } from './ramps.js';

const CELL = 40, _s = { sets: [], x: 1e9, z: 1e9, ready: false, seed: 4242 };
const rnd = () => { _s.seed = (_s.seed * 1664525 + 1013904223) >>> 0; return _s.seed / 4294967296; };
const key = (x, z, c = CELL) => `${Math.floor(x / c)}_${Math.floor(z / c)}`;
const _d = new THREE.Object3D(), _col = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3(), _q = new THREE.Quaternion();

// --- Formes ----------------------------------------------------------------------------------
function merge(list) { // [géométrie, couleur]
    const p = [], n = [], c = [], u = [], ix = [];
    for (const [g, hex, uv] of list) {
        const o = p.length / 3, P = g.attributes.position, k = new THREE.Color(hex); p.push(...P.array); n.push(...g.attributes.normal.array);
        for (let i = 0; i < P.count; i++) { c.push(k.r, k.g, k.b); u.push(...(uv ? [uv[0] + g.attributes.uv.getX(i) * uv[2], uv[1] + g.attributes.uv.getY(i) * uv[3]] : [0.001, 0.001])); }
        if (g.index) for (const i of g.index.array) ix.push(o + i); else for (let i = 0; i < P.count; i++) ix.push(o + i);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); return g;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r0, r1, h, y, k = 12, open = false) => new THREE.CylinderGeometry(r0, r1, h, k, 1, open).translate(0, y, 0);
const binGeometry = () => merge([[cyl(0.26, 0.22, 0.86, 0.45), '#2f4a3d'], [cyl(0.29, 0.29, 0.07, 0.92), '#1c2b24'], [cyl(0.20, 0.20, 0.02, 0.955), '#08090a'], [cyl(0.268, 0.268, 0.09, 0.66), '#c9c9c2'], [cyl(0.23, 0.23, 0.05, 0.025), '#141816']]);
const benchGeometry = () => merge([
    ...[-0.13, 0.04, 0.21].map((z) => [box(1.8, 0.045, 0.14, 0, 0.45, z), '#8a6238']), ...[0.62, 0.80].map((y) => [box(1.8, 0.13, 0.04, 0, y, -0.24 - (y - 0.62) * 0.18), '#8a6238']),
    ...[-0.78, 0.78].flatMap((x) => [[box(0.06, 0.45, 0.46, x, 0.22, 0.02), '#23262a'], [box(0.06, 0.55, 0.05, x, 0.66, -0.26), '#23262a']])
]);
const rackGeometry = () => merge([-0.75, 0, 0.75].flatMap((x) => [[box(0.04, 0.80, 0.04, x, 0.40, -0.28), '#5b6065'], [box(0.04, 0.80, 0.04, x, 0.40, 0.28), '#5b6065'], [box(0.04, 0.04, 0.60, x, 0.80, 0), '#5b6065']]));
const scooterGeometry = () => merge([
    [box(0.17, 0.05, 0.70, 0, 0.13, 0), '#202428'], [box(0.14, 0.012, 0.52, 0, 0.162, -0.02), '#0c0d0e'],
    [box(0.035, 0.94, 0.035, 0, 0.60, 0.38), '#8b9096'], [box(0.46, 0.035, 0.035, 0, 1.08, 0.38), '#202428'], [box(0.08, 0.10, 0.05, 0, 0.98, 0.41), '#17b978'],
    ...[-0.40, 0.42].map((z) => [new THREE.CylinderGeometry(0.11, 0.11, 0.07, 12).rotateZ(Math.PI / 2).translate(0, 0.11, z), '#0b0c0d'])
]);
const barrierGeometry = () => merge([
    [box(1.5, 0.24, 0.06, 0, 0.82, 0), '#e8641b'], [box(1.5, 0.24, 0.06, 0, 0.52, 0), '#e8641b'], ...[-0.5, 0, 0.5].flatMap((x) => [[box(0.22, 0.245, 0.065, x, 0.82, 0), '#f1f0ea'], [box(0.22, 0.245, 0.065, x + 0.25, 0.52, 0), '#f1f0ea']]),
    ...[-0.68, 0.68].flatMap((x) => [[box(0.06, 0.96, 0.05, x, 0.48, 0), '#9a9ea2'], [box(0.09, 0.05, 0.52, x, 0.03, 0), '#3a3d40']])
]);

/** Colonne d'affiches : concerts et soirées inventés de la ville. */
function posters() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 384; const g = c.getContext('2d');
    const LIST = [['BOUNCE FEST', 'LES NEFS · 14 JUIN', '#f2c230', '#141414'], ['NUIT 808', 'STÉRÉOLOOP · 23H', '#1d2a6b', '#f4f4f0'], ['DJ KWEEN', 'PLACE ROYALE', '#d63d55', '#fff4e8'], ['SAMPLE CLUB', 'QUAI DE LA BASSE', '#0f6b52', '#eafff6'], ['LOFI SUNDAY', 'BORD DE L’ERDE', '#e8ddc4', '#2a2118'], ['BEAT BATTLE', 'FORT DES DUCS', '#111114', '#ff7a3d'], ['MARCHÉ AUX VINYLES', 'CHAQUE SAMEDI', '#8a3fa8', '#ffffff'], ['GOLD TAPE', 'NOUVEL ALBUM', '#c9a23a', '#101010']];
    g.fillStyle = '#ddd8cc'; g.fillRect(0, 0, 1024, 384);
    LIST.forEach(([title, sub, bg, ink], i) => {
        const x = (i % 4) * 256 + 8, y = Math.floor(i / 4) * 192 + 6, w = 240, h = 180;
        g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = ink; g.globalAlpha = 0.16; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + w * 0.72, y + h * 0.34, 16 + k * 13, 0, 7); g.lineWidth = 5; g.strokeStyle = ink; g.stroke(); } g.globalAlpha = 1;
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 34px Outfit, Arial, sans-serif'; g.fillText(title, x + w / 2, y + h * 0.58, w - 16); g.font = '600 18px Outfit, Arial, sans-serif'; g.fillText(sub, x + w / 2, y + h * 0.80, w - 16);
    });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function columnGeometry() {
    const drum = new THREE.CylinderGeometry(0.55, 0.55, 2.3, 28, 1, true).translate(0, 1.55, 0);
    return merge([[drum, '#ffffff', [0, 0, 1, 1]], [cyl(0.60, 0.60, 0.42, 0.21, 28), '#173a2c'], [cyl(0.66, 0.58, 0.14, 2.76, 28), '#173a2c'], [new THREE.SphereGeometry(0.60, 24, 8, 0, 6.2832, 0, 1.25).scale(1, 0.55, 1).translate(0, 2.80, 0), '#1f4d3a'], [cyl(0.02, 0.05, 0.28, 3.20, 8), '#173a2c']]);
}
/** Plaques de rue : noms inventés, fond bleu à liseré blanc, comme en France. */
const NAMES = ['Rue du Sample', 'Allée des Basses', 'Cours du Mix', 'Rue de la Boucle', 'Place du Beat', 'Quai du Refrain', 'Rue Kick-et-Snare', 'Passage du Vinyle', 'Boulevard 808', 'Rue des Platines', 'Impasse du Solo', 'Avenue Autotune', 'Rue du Couplet', 'Allée Lo-Fi', 'Rue du Mastering', 'Chaussée du Tempo'];
function signTexture() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 512);
    NAMES.forEach((name, i) => { const x = (i % 2) * 512, y = Math.floor(i / 2) * 64; g.fillStyle = '#123a8c'; g.fillRect(x + 2, y + 2, 508, 60); g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(x + 9, y + 8, 494, 48); g.fillStyle = '#fff'; g.font = '700 34px Outfit, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, x + 256, y + 33, 470); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function signGeometry(i) {
    const uv = [(i % 2) * 0.5, 1 - (Math.floor(i / 2) + 1) / 8, 0.5, 1 / 8];
    return merge([[cyl(0.03, 0.03, 2.6, 1.3, 8), '#8d9296'], [new THREE.PlaneGeometry(1.05, 0.135).translate(0, 2.55, 0.035), '#ffffff', uv], [new THREE.PlaneGeometry(1.05, 0.135).rotateY(Math.PI).translate(0, 2.55, -0.035), '#ffffff', uv]]);
}

/** Planche des marques au sol, 4 x 2 cases : égout, trappe, rustine, fissure, tache, papier, feuilles, gomme. */
function decalAtlas() {
    const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2; const g = c.getContext('2d');
    const cell = (i, draw) => { g.save(); g.translate((i % 4) * S, Math.floor(i / 4) * S); g.beginPath(); g.rect(0, 0, S, S); g.clip(); draw(); g.restore(); };
    const speck = (n, a, r = 3) => { for (let i = 0; i < n; i++) { g.fillStyle = rnd() > 0.5 ? `rgba(0,0,0,${a * rnd()})` : `rgba(255,255,255,${a * rnd() * 0.6})`; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * r, 1 + rnd() * r); } };
    const disc = (x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    cell(0, () => { disc(128, 128, 124, '#35373a'); disc(128, 128, 106, '#4b4d50'); g.strokeStyle = '#26282a'; g.lineWidth = 6; for (const r of [98, 68, 34]) { g.beginPath(); g.arc(128, 128, r, 0, 7); g.stroke(); } for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(128 + Math.cos(i / 12 * 6.283) * 36, 128 + Math.sin(i / 12 * 6.283) * 36); g.lineTo(128 + Math.cos(i / 12 * 6.283) * 96, 128 + Math.sin(i / 12 * 6.283) * 96); g.stroke(); } g.fillStyle = '#8a8d90'; g.font = '700 26px Arial'; g.textAlign = 'center'; g.fillText('BOUNCE CITY', 128, 138, 120); g.globalCompositeOperation = 'source-atop'; speck(700, 0.35); });
    cell(1, () => { g.fillStyle = '#3a3c3f'; g.fillRect(14, 14, 228, 228); g.fillStyle = '#55585b'; g.fillRect(26, 26, 204, 204); g.fillStyle = '#404245'; for (let y = 40; y < 220; y += 26) for (let x = 40; x < 220; x += 26) g.fillRect(x, y, 14, 14); g.globalCompositeOperation = 'source-atop'; speck(600, 0.3); });
    cell(2, () => { g.fillStyle = 'rgba(14,14,16,0.62)'; g.beginPath(); g.moveTo(22, 40); for (const [x, y] of [[92, 26], [214, 34], [236, 120], [222, 224], [130, 234], [30, 216], [38, 130]]) g.lineTo(x + rnd() * 10, y + rnd() * 10); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = 4; g.stroke(); g.globalCompositeOperation = 'source-atop'; speck(1400, 0.4, 2); });
    cell(3, () => { g.strokeStyle = 'rgba(8,8,9,0.8)'; g.lineCap = 'round'; const crack = (x, y, a, len, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(x, y); for (let i = 0; i < len; i++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 11; y += Math.sin(a) * 11; g.lineTo(x, y); if (w > 1.6 && rnd() < 0.12) { g.stroke(); crack(x, y, a + (rnd() - 0.5) * 2.4, Math.floor(len * 0.4), w * 0.6); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); } } g.stroke(); }; crack(12, 100 + rnd() * 60, 0.05, 20, 3.4); });
    cell(4, () => { for (let i = 0; i < 9; i++) { const x = 70 + rnd() * 116, y = 70 + rnd() * 116, r = 16 + rnd() * 52, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(10,8,6,0.45)'); gr.addColorStop(1, 'rgba(10,8,6,0)'); disc(x, y, r, gr); } });
    cell(5, () => { for (let i = 0; i < 5; i++) { g.save(); g.translate(40 + rnd() * 170, 40 + rnd() * 170); g.rotate(rnd() * 6.283); g.fillStyle = ['#8f8b80', '#776f5c', '#99968c', '#6f2c22', '#2a4766'][i]; const w = 12 + rnd() * 18, h = 9 + rnd() * 14; g.beginPath(); g.moveTo(-w / 2, -h / 2); g.lineTo(w / 2, -h / 2 + rnd() * 8); g.lineTo(w / 2 - rnd() * 8, h / 2); g.lineTo(-w / 2 + rnd() * 6, h / 2 - rnd() * 6); g.fill(); g.restore(); } for (let i = 0; i < 14; i++) { g.save(); g.translate(rnd() * S, rnd() * S); g.rotate(rnd() * 6.283); g.fillStyle = '#8a6c46'; g.fillRect(-11, -2.5, 22, 5); g.fillStyle = '#a8a296'; g.fillRect(-11, -2.5, 8, 5); g.restore(); } });
    cell(6, () => { for (let i = 0; i < 46; i++) { g.save(); g.translate(24 + rnd() * 208, 24 + rnd() * 208); g.rotate(rnd() * 6.283); g.fillStyle = ['#8a6b2a', '#a87f30', '#6f5a22', '#94551f', '#77702c'][i % 5]; g.beginPath(); g.ellipse(0, 0, 9 + rnd() * 9, 5 + rnd() * 4, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke(); g.restore(); } });
    cell(7, () => { for (let i = 0; i < 60; i++) disc(rnd() * S, rnd() * S, 2 + rnd() * 4.5, `rgba(20,20,22,${0.25 + rnd() * 0.5})`); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 12; return t;
}

// --- Semis -----------------------------------------------------------------------------------
function inPoly(x, z, p) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; }
function lineGrid(lines, step) {
    const grid = new Set();
    for (const pts of lines) for (let i = 2; i < pts.length; i += 2) { const ax = pts[i - 2], az = pts[i - 1], bx = pts[i], bz = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / step) || 1; for (let k = 0; k <= n; k++) grid.add(key(ax + (bx - ax) * k / n, az + (bz - az) * k / n, 3)); }
    return (x, z) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (grid.has(key(x + a * 3, z + b * 3, 3))) return true; return false; };
}
/** Dédoublonne : un seul objet d'un type par carré de côté d. */
function spacer(d) { const used = new Map(); return (x, z) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, pz] of used.get(key(x + a * d, z + b * d, d)) || []) if (Math.hypot(px - x, pz - z) < d) return false; const k = key(x, z, d); if (!used.has(k)) used.set(k, []); used.get(k).push([x, z]); return true; }; }

export async function loadStreetDetails(root, ground, isWater) {
    try {
        const get = (f) => fetch(`./assets/nantes/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f} HTTP ${r.status}`); return r.json(); });
        const [ways, roads, tracks] = await Promise.all([get('walkways'), get('roads'), get('tracks'), loadBuildingObstacles()]);
        const onTrack = lineGrid(tracks.map((t) => t[0]), 3);
        const onRoad = (x, z) => roadDrop(x, z) >= 0;
        /** La place est libre : ni mur, ni eau, ni chaussée, ni voie de tram, ni autre obstacle. */
        const free = (x, z, r) => {
            if (Math.abs(x) > 1380 || Math.abs(z) > 1380 || onTrack(x, z) || isWater(x, z)) return false;
            const walls = buildingsNear(x - r - 0.5, z - r - 0.5, x + r + 0.5, z + r + 0.5);
            for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { if (walls.some((w) => inPoly(x + dx, z + dz, w.p)) || onRoad(x + dx, z + dz)) return false; }
            return !circlesNear(x - r, z - r, x + r, z + r).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r);
        };

        const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
        const posterMat = new THREE.MeshStandardMaterial({ map: posters(), vertexColors: true, roughness: 0.7, metalness: 0.05 });
        const plateMat = new THREE.MeshStandardMaterial({ map: signTexture(), vertexColors: true, roughness: 0.5, metalness: 0.1 });
        const bikeMat = new THREE.MeshStandardMaterial({ map: whiteMap(), vertexColors: true, roughness: 0.4, metalness: 0.45 });
        const decalMat = new THREE.MeshStandardMaterial({ map: decalAtlas(), transparent: true, depthWrite: false, roughness: 0.75, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
        [solidMat, posterMat, plateMat, bikeMat, decalMat].forEach(setupMaterialForCsm);

        const bg = bikeGeometry();
        bg.setAttribute('color', bg.getAttribute('aTone')); bg.deleteAttribute('aTone'); bg.deleteAttribute('aPart');

        const set = (name, geo, material, max, far, o = {}) => {
            const mesh = new THREE.InstancedMesh(geo, material, max);
            mesh.name = `Rue_detail_${name}`; mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = Boolean(o.shadow);
            mesh.userData.lodRegistered = true; mesh.userData.dynamic = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            if (o.tint || material.map && !o.decal) { mesh.setColorAt(0, _col.set('#ffffff')); mesh.instanceColor.array.fill(1); }
            if (mesh.castShadow && material.map) mesh.customDepthMaterial = plainDepth();
            if (o.decal) mesh.renderOrder = 1;
            root.add(mesh);
            const S = { name, mesh, max, far, grid: new Map(), count: 0, tilt: o.decal };
            _s.sets.push(S); return S;
        };
        const put = (S, item) => { const k = key(item.x, item.z); if (!S.grid.has(k)) S.grid.set(k, []); S.grid.get(k).push(item); S.count++; return item; };
        const stand = (S, x, z, yaw, extra = {}) => put(S, { x, z, y: ground(x, z), yaw, ...extra });
        const knockable = (S, it, def) => addKnockable({
            x: it.x, z: it.z, ...def,
            spawn() {
                let g = S.mesh.geometry;
                if (it.color) { g = g.clone(); const c = g.attributes.color, k = _col.set(it.color); for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k.r, c.getY(i) * k.g, c.getZ(i) * k.b); }
                const m = new THREE.Mesh(g, solidMat); m.position.set(it.x, it.y, it.z); m.rotation.y = it.yaw; return m;
            },
            hide() { it.down = true; _s.x = 1e9; }, restore() { it.down = false; _s.x = 1e9; }
        });

        const bins = set('poubelle', binGeometry(), solidMat, 60, 95), benches = set('banc', benchGeometry(), solidMat, 30, 95, { shadow: true });
        const racks = set('arceau', rackGeometry(), solidMat, 16, 90), bikes = set('velo', bg, bikeMat, 40, 85, { tint: true, shadow: true });
        const scooters = set('trottinette', scooterGeometry(), solidMat, 30, 85), columns = set('colonne', columnGeometry(), posterMat, 10, 220, { shadow: true });
        const barriers = set('barriere', barrierGeometry(), solidMat, 24, 140, { shadow: true });
        const plates = NAMES.map((_, i) => set(`plaque${i}`, signGeometry(i), plateMat, 4, 100));
        const BIKE_TINTS = ['#7a1418', '#1d4b43', '#d8dadb', '#1b2d55', '#c28a1c', '#17191b'];

        // trottoirs : mobilier le long des cheminements
        const space = { bin: spacer(34), bench: spacer(55), rack: spacer(90), scoot: spacer(70), column: spacer(190), plate: spacer(120) };
        const WALL_SIDE = [1.0, -1.0];
        let tick = 0;
        for (const way of ways) {
            const pts = way.slice(1);
            let acc = rnd() * 12;
            for (let i = 2; i < pts.length; i += 2) {
                const ax = pts[i - 2], az = pts[i - 1], dx = pts[i] - ax, dz = pts[i + 1] - az, len = Math.hypot(dx, dz);
                if (len < 0.1) continue;
                const fx = dx / len, fz = dz / len;
                for (; acc < len; acc += 13) {
                    const side = WALL_SIDE[rnd() < 0.5 ? 0 : 1], off = 0.9 + rnd() * 0.5, x = ax + fx * acc - fz * off * side, z = az + fz * acc + fx * off * side;
                    const along = Math.atan2(fx, fz), face = Math.atan2(fz * side, -fx * side);
                    const roll = rnd();
                    if (roll < 0.34) {
                        if (free(x, z, 0.4) && space.bin(x, z)) { const it = stand(bins, x, z, along); knockable(bins, it, { r: 0.28, h: 1, sound: 'plastic', mass: 1.4 }); }
                    } else if (roll < 0.50) {
                        if (free(x, z, 1.1) && space.bench(x, z)) { stand(benches, x, z, face); for (const k of [-0.55, 0.55]) { const sx = x + Math.cos(face) * k, sz = z - Math.sin(face) * k; addSeat(sx, sz, face); addCircle(sx, sz, 0.45, 0.9); } }
                    } else if (roll < 0.62) {
                        if (free(x, z, 1.3) && space.rack(x, z)) {
                            stand(racks, x, z, along); addCircle(x, z, 0.35, 0.8);
                            const n = 1 + Math.floor(rnd() * 3);
                            for (let k = 0; k < n; k++) { const u = (k - 1) * 0.75 + 0.2, bx = x + Math.cos(along) * u, bz = z - Math.sin(along) * u; const color = BIKE_TINTS[Math.floor(rnd() * BIKE_TINTS.length)]; const it = stand(bikes, bx, bz, along + (rnd() - 0.5) * 0.1, { color }); knockable(bikes, it, { r: 0.3, h: 1.05, sound: 'metal', mass: 1.2 }); }
                        }
                    } else if (roll < 0.74) {
                        if (free(x, z, 0.6) && space.scoot(x, z)) { const it = stand(scooters, x, z, face + (rnd() - 0.5) * 0.7); knockable(scooters, it, { r: 0.24, h: 1.1, sound: 'metal', mass: 1 }); }
                    } else if (roll < 0.80) {
                        if (free(x, z, 1.2) && space.column(x, z)) { stand(columns, x, z, rnd() * 6.283); addCircle(x, z, 0.66, 3.2); }
                    } else if (roll < 0.90) {
                        if (free(x, z, 0.3) && space.plate(x, z)) { stand(plates[Math.floor(rnd() * plates.length)], x, z, along); addCircle(x, z, 0.08, 2.7); }
                    }
                }
                acc -= len;
            }
            if (++tick % 300 === 0) await new Promise((r) => setTimeout(r, 0));
        }

        // tremplins : un coin de chantier autour de chacun
        for (const [x, z, yaw] of RAMPS) {
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            for (const [u, v, turn] of [[1.2, 2.7, 0], [3.4, 2.7, 0], [1.2, -2.7, 0], [3.4, -2.7, 0], [RAMP_LEN - 0.6, 2.8, 0.25], [RAMP_LEN - 0.6, -2.8, -0.25]]) {
                const bx = x + fx * u + fz * v, bz = z + fz * u - fx * v;
                const it = stand(barriers, bx, bz, yaw + Math.PI / 2 + turn); knockable(barriers, it, { r: 0.55, h: 1, sound: 'plastic', mass: 1.1 });
            }
        }

        // marques au sol
        const decal = (i, max, far) => { const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, (i % 4 + uv.getX(k) * 0.98 + 0.01) / 4, 1 - (Math.floor(i / 4) + 1) / 2 + (uv.getY(k) * 0.98 + 0.01) / 2); return set(`sol${i}`, geo, decalMat, max, far, { decal: true }); };
        const D = { manhole: decal(0, 90, 75), hatch: decal(1, 60, 60), patch: decal(2, 70, 85), crack: decal(3, 90, 60), stain: decal(4, 70, 60), litter: decal(5, 80, 45), leaves: decal(6, 80, 55), gum: decal(7, 70, 35) };
        const flat = (S, x, z, yaw, w, l = w) => {
            const y = ground(x, z), e = 0.6, gx = (ground(x + e, z) - ground(x - e, z)) / (2 * e), gz = (ground(x, z + e) - ground(x, z - e)) / (2 * e);
            if (Math.abs(gx) > 0.25 || Math.abs(gz) > 0.25) return; // à cheval sur une bordure
            put(S, { x, z, y: y + 0.014, yaw, w, l, gx, gz });
        };
        for (const [hw, , lat, , ...flatPts] of roads.net) {
            if (hw < 1.6) continue;
            let acc = rnd() * 10;
            for (let i = 2; i < flatPts.length; i += 2) {
                const ax = flatPts[i - 2], az = flatPts[i - 1], dx = flatPts[i] - ax, dz = flatPts[i + 1] - az, len = Math.hypot(dx, dz);
                if (len < 0.1) continue;
                const fx = dx / len, fz = dz / len, yaw = Math.atan2(fx, fz);
                for (; acc < len; acc += 7) {
                    const at = (v, u = 0) => [ax + fx * (acc + u) - fz * v, az + fz * (acc + u) + fx * v];
                    const roll = rnd(), v = (rnd() - 0.5) * hw * 1.4 + lat * 0.3;
                    const [x, z] = at(v);
                    if (!onRoad(x, z)) continue;
                    if (roll < 0.13) flat(D.manhole, x, z, rnd() * 6.283, 0.72);
                    else if (roll < 0.20) flat(D.patch, x, z, yaw + (rnd() - 0.5) * 0.15, 1.1 + rnd() * 1.4, 1.4 + rnd() * 2.6);
                    else if (roll < 0.36) flat(D.crack, x, z, yaw + Math.PI / 2 + (rnd() - 0.5) * 1.2, 1.6 + rnd() * 1.8);
                    else if (roll < 0.48) flat(D.stain, x, z, rnd() * 6.283, 0.7 + rnd() * 1.1);
                    // caniveau : feuilles et papiers s'y accumulent
                    const g = at((rnd() < 0.5 ? 1 : -1) * (hw - 0.45), rnd() * 5);
                    if (onRoad(g[0], g[1])) { const r2 = rnd(); if (r2 < 0.24) flat(D.leaves, g[0], g[1], yaw, 0.6 + rnd() * 0.5, 1 + rnd() * 1.4); else if (r2 < 0.36) flat(D.litter, g[0], g[1], rnd() * 6.283, 0.6 + rnd() * 0.4); }
                }
                acc -= len;
            }
            if (++tick % 300 === 0) await new Promise((r) => setTimeout(r, 0));
        }
        for (const way of ways) {
            const pts = way.slice(1);
            for (let i = 2; i < pts.length; i += 2) {
                if (rnd() > 0.5) continue;
                const t = rnd(), x = pts[i - 2] + (pts[i] - pts[i - 2]) * t + (rnd() - 0.5) * 1.6, z = pts[i - 1] + (pts[i + 1] - pts[i - 1]) * t + (rnd() - 0.5) * 1.6, roll = rnd();
                if (onRoad(x, z) || isWater(x, z)) continue;
                if (roll < 0.22) flat(D.hatch, x, z, Math.atan2(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]), 0.42 + rnd() * 0.2);
                else if (roll < 0.52) flat(D.gum, x, z, rnd() * 6.283, 1 + rnd());
                else if (roll < 0.64) flat(D.litter, x, z, rnd() * 6.283, 0.5 + rnd() * 0.3);
                else if (roll < 0.72) flat(D.stain, x, z, rnd() * 6.283, 0.5 + rnd() * 0.5);
            }
            if (++tick % 500 === 0) await new Promise((r) => setTimeout(r, 0));
        }
        _s.ready = true; _s.x = 1e9;
    } catch (err) { console.warn('[Détails de rue] indisponibles :', err); }
}

export function updateStreetDetails(x, z) {
    if (!_s.ready || Math.hypot(x - _s.x, z - _s.z) < 8) return;
    _s.x = x; _s.z = z;
    const q = Math.max(0.55, Math.min(1.2, getQuality().dist)), near = [];
    for (const S of _s.sets) {
        const R = S.far * q, n = Math.ceil(R / CELL), i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
        near.length = 0;
        for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const it of S.grid.get(`${i0 + i}_${j0 + j}`) || []) { if (it.down) continue; const d = (it.x - x) ** 2 + (it.z - z) ** 2; if (d < R * R) { it.d = d; near.push(it); } }
        if (near.length > S.max) near.sort((a, b) => a.d - b.d);
        const count = Math.min(S.max, near.length), mesh = S.mesh;
        for (let k = 0; k < count; k++) {
            const it = near[k];
            _d.position.set(it.x, it.y, it.z);
            if (S.tilt) {
                _d.quaternion.setFromUnitVectors(UP, _n.set(-it.gx, 1, -it.gz).normalize()).multiply(_q.setFromAxisAngle(UP, it.yaw));
                _d.scale.set(it.w, 1, it.l);
            } else { _d.rotation.set(0, it.yaw, 0); _d.scale.setScalar(1); }
            _d.updateMatrix(); mesh.setMatrixAt(k, _d.matrix);
            if (it.color) mesh.setColorAt(k, _col.set(it.color));
        }
        mesh.count = count; mesh.visible = count > 0;
        if (count) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
    }
}
window._debugStreetDetails = () => Object.fromEntries(_s.sets.map((S) => [S.name, [S.count, S.mesh.count]]));
