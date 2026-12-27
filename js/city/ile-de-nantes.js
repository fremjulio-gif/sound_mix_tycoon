import { THREE } from '../core/libs.js';
import { C, Kit, M, O, collidePoly, grow, rect } from './monument-kit.js';
import { emit } from '../core/juice.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Le quartier des Chantiers, île de Nantes : les trois nefs à leur emprise réelle, la Galerie des automates, le Grand Éléphant
 * qui se balade, le Manège des Abysses, la Fabrique à Sons et la tour Tempo, le sol du parc.
 * Noms affichés : univers Bounce City. Emprises : IGN BD TOPO et orthophoto.
 */
const PI = Math.PI;
const turn = (P, ry) => P.map(([x, z]) => [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)]);
function put(root, k, x, y, z, name) { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.add(k.mesh(`${name}_corps`)); root.add(g); return g; }

/** Emprises IGN remplacées par les modèles de ce fichier. */
export const FABRIQUE = [[-505, 766], [-520, 769], [-511, 808], [-503, 839], [-498, 842], [-476, 837], [-474, 830], [-481, 799], [-488, 789], [-499, 791]];
export const BLOCKHAUS = [[-478, 853], [-475, 875], [-456, 873], [-458, 852]];
export const CAROUSEL = { x: -824, z: 700, r: 10.6 };
const signs = [], glows = [], spins = [];
let elephantState = null;

function signTexture(text, sub, bg, fg) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 192; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 1024, 192); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg;
    g.font = '800 96px Outfit, Futura, Arial, sans-serif'; g.fillText(text, 512, sub ? 80 : 100, 960);
    if (sub) { g.font = '500 40px Outfit, Futura, Arial, sans-serif'; g.fillText(sub, 512, 156, 960); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function sign(parent, text, sub, w, x, y, z, ry, bg = '#0d0f14', fg = '#f4f4f5') {
    const map = signTexture(text, sub, bg, fg), m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.15, roughness: 0.6 });
    setupMaterialForCsm(m); signs.push(m);
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.1875), m); o.position.set(x, y, z); o.rotation.y = ry; o.userData.dynamic = true; parent.add(o); return o;
}
function glow(parent, list, color, r = 0.14) {
    const m = new THREE.MeshBasicMaterial({ color }), I = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 6, 4), m, list.length), d = new THREE.Object3D();
    list.forEach((p, i) => { d.position.set(...p); d.updateMatrix(); I.setMatrixAt(i, d.matrix); });
    I.userData.dynamic = true; I.frustumCulled = false; glows.push({ m, base: new THREE.Color(color) }); parent.add(I); return I;
}

// --- Les trois nefs ------------------------------------------------------------------------------------------------------------
function buildHalls(root, env) {
    const X = -558.5, Z = 764, A = 0.259, y0 = env.ground(X, Z), k = new Kit(); k.at(0, 0, 0, A);
    const W = 52, L = 178, n = 3, w = W / n, H = 12.5, bays = 20, step = L / bays;
    k.box(0, -1.6, 0, W + 3, 1.62, L + 3, M.GREY, 0, M.FLOOR);
    for (let c = 0; c <= n; c++) {
        const x = -W / 2 + c * w;
        for (let q = 0; q <= bays; q++) { const z = -L / 2 + q * step; k.box(x, 0, z, 0.75, H, 0.75, M.GREY); k.box(x, 0, z, 1.25, 0.5, 1.25, M.GREY); k.box(x, H - 3.4, z, 1.5, 0.35, 0.9, M.GREY); }
        k.box(x, H - 3.05, 0, 0.3, 0.6, L, M.OCHRE); k.box(x, H, 0, 0.5, 0.5, L, M.STEEL);
        for (let q = 0; q < bays; q++) { const z = -L / 2 + q * step; k.tube([[x, H - 3, z], [x, H, z + step]], 0.07, M.STEEL, 4); k.tube([[x, H, z], [x, H - 3, z + step]], 0.07, M.STEEL, 4); }
    }
    // charpentes, couvertures blanches à deux pans et verrières faîtières
    for (let c = 0; c < n; c++) {
        const cx = -W / 2 + (c + 0.5) * w, rise = 4.6, apex = H + 0.5 + rise;
        for (let q = 0; q <= bays; q++) { const z = -L / 2 + q * step;
            k.tube([[cx - w / 2, H + 0.4, z], [cx, apex, z], [cx + w / 2, H + 0.4, z]], 0.12, M.STEEL, 5); k.tube([[cx - w / 2, H + 0.4, z], [cx + w / 2, H + 0.4, z]], 0.08, M.STEEL, 4);
            for (const f of [-0.5, 0, 0.5]) k.tube([[cx + f * w / 2, H + 0.4, z], [cx + f * w / 2, H + 0.4 + rise * (1 - Math.abs(f)), z]], 0.06, M.STEEL, 4);
            for (const e of [-1, 1]) k.tube([[cx + e * w / 4, H + 0.4, z], [cx, apex, z]], 0.05, M.STEEL, 4); }
        for (const e of [-1, 1]) {
            const slope = (a, b, kind, st = 0) => { const x1 = cx + e * w / 2 * a, x2 = cx + e * w / 2 * b, y1 = apex - rise * a + 0.12, y2 = apex - rise * b + 0.12; k.quad([x1, y1, -L / 2], [x1, y1, L / 2], [x2, y2, L / 2], [x2, y2, -L / 2], kind, st, kind === M.OPEN ? [0, 0, L, 0, L, 3, 0, 3] : null, L, 3, [e * 0.4, 1, 0]); };
            slope(1, 0.46, M.SHED); slope(0.46, 0.14, M.OPEN, O.FOYER); slope(0.14, 0, M.SHED);
        }
        for (const e of [-1, 1]) k.quad([cx - w / 2, H + 0.4, e * L / 2], [cx + w / 2, H + 0.4, e * L / 2], [cx, apex, e * L / 2], [cx, apex, e * L / 2], M.OPEN, O.FOYER, [0, 0, w, 0, w / 2, rise, w / 2, rise], w, rise, [0, 0, e]);
    }
    // Galerie des automates : nef est, côté nord, entièrement vitrée
    const gx = W / 2 - w / 2, gw = w - 1.2, gz = -52, gl = 62;
    for (const e of [-1, 1]) { for (let q = 0; q < 14; q++) { const z = gz - gl / 2 + (q + 0.5) * gl / 14; k.open(gx + e * gw / 2, 0.1, z, gl / 14 - 0.25, 6.4, e * PI / 2, O.FOYER); } k.box(gx + e * gw / 2, 6.5, gz, 0.35, 0.9, gl, M.WOOD, 0, M.WOOD); }
    for (const e of [-1, 1]) { for (let q = 0; q < 4; q++) k.open(gx - gw / 2 + (q + 0.5) * gw / 4, 0.1, gz + e * gl / 2, gw / 4 - 0.25, 6.4, e > 0 ? 0 : PI, O.FOYER); k.box(gx, 6.5, gz + e * gl / 2, gw, 0.9, 0.35, M.WOOD, 0, M.WOOD); }
    k.cap(rect(gx, gz, gw, gl), 7.4, M.WOOD);
    creatures(k, gx, 7.4, gz);
    branch(k, -W / 2 - 0.4, -L / 2 + 26);
    k.at();
    const g = put(root, k, X, y0, Z, 'Nefs');
    const world = (x, z) => { const [a, b] = turn([[x, z]], A)[0]; return [X + a, Z + b]; };
    for (let c = 0; c <= n; c++) for (let q = 0; q <= bays; q++) { const [x, z] = world(-W / 2 + c * w, -L / 2 + q * step); env.push(x, z, 0.62, 0.62, y0 + H); }
    collidePoly(env.push, X, Z, turn(rect(gx, gz, gw, gl), A), 1.5);
    // lampes suspendues et grandes enseignes aux deux pignons
    const lamps = []; for (let c = 0; c < n; c++) for (let q = 0; q < bays; q += 2) lamps.push([...turn([[-W / 2 + (c + 0.5) * w, -L / 2 + (q + 0.5) * step]], A)[0]].reduce((o, v, i) => (o[i * 2] = v, o), [0, H - 1.4, 0]));
    glow(g, lamps, '#ffd9a0', 0.22);
    for (const [z, ry] of [[-L / 2 - 0.3, A + PI], [L / 2 + 0.3, A]]) { const [x, zz] = turn([[0, z]], A)[0]; sign(g, 'LES GRANDES NEFS', 'Les Automates de l’île', 20, x, H + 0.9, zz, ry, '#7c1d1d', '#fde8c8'); }
    return { x: X, z: Z };
}

/** Créatures mécaniques exposées sur le toit-terrasse de la galerie : héron, fourmi géante, araignée. */
function creatures(k, gx, y, gz) {
    const leg = (a, b, c, r = 0.14) => k.tube([a, b, c], r, M.STEEL, 6);
    // héron aux ailes déployées
    const hz = gz - 18; for (const e of [-1, 1]) { leg([gx + e * 0.5, y, hz], [gx + e * 0.7, y + 1.6, hz - 0.6], [gx + e * 0.4, y + 2.8, hz]); for (let q = 0; q < 7; q++) k.quad([gx + e * 0.6, y + 3.9, hz - 0.8 + q * 0.28], [gx + e * (6.4 - q * 0.5), y + 5.6 - q * 0.16, hz - 1.4 + q * 0.5], [gx + e * (6.1 - q * 0.5), y + 5.45 - q * 0.16, hz - 0.95 + q * 0.5], [gx + e * 0.6, y + 3.8, hz - 0.45 + q * 0.28], M.SAIL, 0, null, 0, 0, [0, 1, 0]); k.tube([[gx + e * 0.6, y + 3.95, hz - 0.8], [gx + e * 6.4, y + 5.65, hz - 1.4]], 0.09, M.WOOD, 6); }
    k.ball(gx, y + 3.4, hz, 0.9, 0.85, 1.7, M.WOOD, 16); k.tube([[gx, y + 3.8, hz + 1.2], [gx, y + 5.2, hz + 2.1], [gx, y + 6.2, hz + 1.7], [gx, y + 6.8, hz + 2.3]], 0.2, M.WOOD, 8); k.ball(gx, y + 6.85, hz + 2.45, 0.34, 0.34, 0.48, M.WOOD, 10); k.tube([[gx, y + 6.8, hz + 2.8], [gx, y + 6.45, hz + 4.6]], (t) => 0.13 * (1 - t) + 0.02, M.IVORY, 8);
    // fourmi
    const az = gz + 2; for (const [z, r] of [[-1.7, 1.05], [0, 0.7], [1.5, 0.85]]) k.ball(gx, y + 1.7, az + z, r * 0.8, r * 0.75, r, M.RED, 14);
    for (const e of [-1, 1]) { for (const q of [-0.9, 0.1, 1.0]) leg([gx + e * 0.5, y + 1.6, az + q * 0.6], [gx + e * 2.0, y + 2.6, az + q], [gx + e * 2.8, y, az + q * 1.7]); k.tube([[gx + e * 0.3, y + 2.3, az + 2.0], [gx + e * 0.9, y + 3.4, az + 2.7], [gx + e * 1.4, y + 3.1, az + 3.6]], 0.05, M.STEEL, 5); }
    // araignée
    const sz = gz + 20; k.ball(gx, y + 2.4, sz - 0.6, 1.5, 1.2, 1.8, M.HIDE, 16); k.ball(gx, y + 2.2, sz + 1.3, 0.8, 0.7, 0.8, M.HIDE, 12);
    for (const e of [-1, 1]) for (let q = 0; q < 4; q++) leg([gx + e * 0.8, y + 2.2, sz + q * 0.6 - 0.6], [gx + e * 3.2, y + 4.2, sz + (q - 1.5) * 1.7], [gx + e * 4.4, y, sz + (q - 1.5) * 2.6], 0.12);
}

/** La branche du futur arbre aux hérons : bras d'acier en porte-à-faux, passerelle en bois et jardinières. */
function branch(k, x0, z0) {
    const pts = [[x0, 0, z0], [x0 - 2.5, 6, z0 + 0.5], [x0 - 8, 10, z0 + 1.5], [x0 - 15, 11.2, z0 + 1], [x0 - 22, 12.6, z0 - 1.5]];
    k.tube(pts, (t) => 1.35 - 1.0 * t, M.STEEL, 12);
    for (const [a, b] of [[1, 3], [2, 4]]) k.tube([pts[a], [(pts[a][0] + pts[b][0]) / 2, pts[b][1] - 3.4, (pts[a][2] + pts[b][2]) / 2 + 2], pts[b]], 0.22, M.STEEL, 7);
    for (let q = 0; q < 24; q++) { const t = q / 23, x = x0 - 6 - t * 16, y = 10.6 + t * 1.7, z = z0 + 1.6 - t * 3; k.box(x, y, z, 0.66, 0.16, 2.6, M.WOOD, 0, M.WOOD); }
    for (const e of [-1.3, 1.3]) k.tube([[x0 - 6, 11.7, z0 + 1.6 + e], [x0 - 22, 13.4, z0 - 1.4 + e]], 0.06, M.STEEL, 5);
    for (const [t, s] of [[0.15, 1.3], [0.45, 1.0], [0.75, 1.2], [0.98, 1.6]]) { const x = x0 - 6 - t * 16, y = 10.6 + t * 1.7, z = z0 + 1.6 - t * 3; k.drum(x, z + 1.9, 0.7, y - 0.2, y + 0.5, M.BRONZE, 10); for (let i = 0; i < 7; i++) k.ball(x + Math.sin(i * 2.4) * 0.6 * s, y + 0.9 + (i % 3) * 0.35, z + 1.9 + Math.cos(i * 2.4) * 0.6 * s, 0.42 * s, 0.36 * s, 0.42 * s, M.BRONZE, 7); }
}

// --- Le Grand Éléphant --------------------------------------------------------------------------------------------------------
/** Boucle sur l'esplanade, à l'ouest des nefs. */
const ROUTE = [[-623, 652], [-658, 658], [-712, 660], [-748, 680], [-790, 700], [-774, 736], [-728, 762], [-668, 774], [-624, 752], [-612, 724]];
const curve = new THREE.CatmullRomCurve3(ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'catmullrom', 0.5);
const SPEED = 1.25, STRIDE = 3.4, _p = new THREE.Vector3(), _t = new THREE.Vector3();

function part(build) { const k = new Kit(); build(k); return k; }
function elephantModel() {
    const g = new THREE.Group(); g.name = 'Elephant'; g.userData.dynamic = true;
    const body = part((k) => {
    const oval = (S, kind, seg = 26) => { const rows = S.map(([z, y, rx, ry, dy = 0], i) => { const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], row = []; for (let q = 0; q <= seg; q++) { const t = q / seg * 6.28318, c = Math.cos(t), s = Math.sin(t), nz = -((b[2] - a[2]) * c * c + (b[3] - a[3]) * s * s) / ((b[0] - a[0]) || 1); const l = Math.hypot(c / rx, s / ry) || 1; row.push(k.vert(c * rx, y + s * ry + (s < 0 ? dy * s : 0), z, c / rx / l, s / ry / l, nz, t * (rx + ry) / 2, z, kind)); } return row; }); for (let i = 0; i + 1 < rows.length; i++) for (let q = 0; q < seg; q++) { const [a, b, c, d] = [rows[i][q], rows[i][q + 1], rows[i + 1][q + 1], rows[i + 1][q]]; k.tri(a, b, c); k.tri(a, c, d); } };
    oval([[-6.4, 6.6, 0.25, 0.3], [-6.1, 6.6, 1.5, 1.7], [-5.2, 6.7, 2.45, 2.55], [-3.6, 6.9, 2.95, 2.95], [-1.2, 7.0, 3.15, 3.10], [1.4, 7.0, 3.05, 3.05], [3.2, 7.2, 2.60, 2.75], [4.4, 7.6, 2.0, 2.3], [5.0, 7.8, 1.6, 1.9]], M.WOOD); oval([[4.2, 8.3, 1.2, 1.5], [4.8, 8.6, 1.75, 2.05], [5.8, 8.7, 1.95, 2.2], [6.8, 8.5, 1.75, 2.0], [7.6, 8.0, 1.35, 1.65], [8.3, 7.4, 1.0, 1.15], [8.8, 7.0, 0.78, 0.85]], M.WOOD, 22);
    
    for (const s of [-1, 1]) { const tu = []; for (let i = 0; i <= 14; i++) { const t = i / 14; tu.push([s * (0.95 + 0.75 * Math.sin(t * 2.4)), 6.7 - 1.9 * Math.sin(t * 1.9) + 1.5 * t * t, 8.0 + 4.4 * t]); } k.tube(tu, (t) => 0.27 * Math.pow(1 - t, 0.55) + 0.02, M.IVORY, 12); k.ball(s * 1.50, 9.0, 7.12, 0.14, 0.20, 0.22, M.STEEL, 10); k.ball(s * 1.56, 9.0, 7.18, 0.09, 0.10, 0.10, M.GOLD, 8); k.tube([[s * 1.45, 9.35, 6.8], [s * 1.68, 9.42, 7.15], [s * 1.48, 9.32, 7.55]], 0.10, M.WOOD, 6); }
    for (const s of [-1, 1]) { k.box(s * 3.6, 6.4, -1.1, 1.9, 0.35, 6.4, M.WOOD, 0, M.WOOD); k.tube([[s * 4.5, 6.35, 2.2], [s * 4.75, 6.3, -1.1], [s * 4.5, 6.35, -4.4]], 0.26, M.WOOD, 10); k.rail([[s * 2.9, 2.1], [s * 4.5, 2.1], [s * 4.7, -1.1], [s * 4.5, -4.3], [s * 2.9, -4.3]], 6.75, 1.05, C.IRON, false); for (const z of [2.0, -1.1, -4.2]) { k.tube([[s * 3.2, 6.7, z], [s * 3.2, 9.9, z]], 0.10, M.WOOD, 8); k.lathe(s * 4.35, z, [[0.02, 9.1], [0.13, 8.7], [0.30, 8.5], [0.22, 8.25], [0.34, 8.1], [0.16, 7.9], [0.14, 6.8]], M.RED, 10); } k.quad([s * 2.7, 9.9, 2.3], [s * 2.7, 9.9, -4.5], [s * 4.5, 9.2, -4.5], [s * 4.5, 9.2, 2.3], M.RED, 0, null, 0, 0, [0, 1, 0]); }
    k.box(0, 9.85, -1.2, 6.2, 0.3, 8.6, M.WOOD, 0, M.WOOD); k.rail(rect(0, -1.2, 6.2, 8.6), 10.15, 1.1, C.IRON); for (const x of [-2.7, 0, 2.7]) for (const z of [2.7, -5.1]) k.tube([[x, 10.1, z], [x * 1.15, 13.0 + (x ? 0 : 0.7), z * 1.05]], 0.07, M.STEEL, 6); for (const s of [-1, 1]) for (let q = 0; q < 6; q++) { const z = 3.4 - q * 1.55, y = (e) => 13.7 - 0.9 * e * e; k.quad([0, y(0), z], [0, y(0), z - 1.55], [s * 3.8, y(1), z - 1.55], [s * 3.8, y(1), z], M.SAIL, 0, null, 0, 0, [0, 1, 0]); }
    for (const [x, y, z] of [[-1.8, 10.15, 2.2], [1.5, 10.15, 2.4], [2.4, 10.15, -2.0], [-4.0, 6.75, 0.6], [4.0, 6.75, -2.6], [-0.4, 10.15, -4.6]]) k.statue(x, y, z, 1.7, M.HIDE, x);
    k.box(0, 0.9, -7.6, 3.0, 0.5, 4.6, M.STEEL); k.box(0, 1.4, -8.3, 2.4, 1.9, 2.0, M.STEEL); for (const s of [-1, 1]) { const ar = []; for (let q = 0; q <= 10; q++) { const a = q / 10 * 2.6 - 0.2; ar.push([s * 1.2, 1.2 + Math.sin(a) * 4.9, -5.9 - Math.cos(a) * -0.2 - (1 - Math.cos(a)) * 2.0]); } k.tube(ar, 0.24, M.STEEL, 6); for (const z of [-6.2, -9.0]) k.tube([[s * 1.25, 0.72, z], [s * 1.75, 0.72, z]], 0.72, M.STEEL, 18); }
    });
    g.add(body.mesh('Elephant_corps'));
    const pivot = (name, x, y, z, k) => { const o = new THREE.Group(); o.name = name; o.position.set(x, y, z); o.add(k.mesh(`${name}_corps`)); g.add(o); return o; };
    const trunk = pivot('Trompe', 0, 7.4, 8.7, part((k) => { k.at(0, -7.4, -8.7);
    const tr = [], N = 34; for (let i = 0; i <= N; i++) { const t = i / N; tr.push([Math.sin(t * 3) * 0.12, 7.0 - 5.6 * t + 0.7 * Math.max(0, t - 0.8) * 5 * (t - 0.8), 8.7 + 1.15 * Math.sin(t * 2.1) - 0.2 * t + 0.9 * Math.max(0, t - 0.75) * 2.5]); } k.tube(tr, (t, i) => (0.72 - 0.46 * t) * (i % 3 === 0 ? 0.84 : (i % 3 === 1 ? 1.0 : 1.03)), M.WOOD, 14); k.tube(tr, (t) => 0.50 - 0.33 * t, M.STEEL, 8);
    }));
    const ears = [-1, 1].map((s) => pivot(`Oreille${s}`, s * 1.75, 9.5, 5.5, part((k) => { k.at(-s * 1.75, -9.5, -5.5);
    const R = 12, C0 = [s * 1.75, 9.5, 5.5], ear = []; for (let a = 0; a <= R; a++) { const t = a / R, an = -2.05 + 3.0 * t, L = (2.9 + 0.95 * Math.sin(t * 3.1)) * (1 + 0.05 * Math.cos(a * 3.14159)), row = []; for (let q = 0; q <= 6; q++) { const d = q / 6 * L; row.push([C0[0] + s * (0.10 + 0.34 * Math.sin(q / 6 * 2.6)) + s * d * 0.62, C0[1] + Math.sin(an) * d * 0.95, C0[2] - Math.cos(an) * d * 0.70]); } ear.push(row); } for (let a = 0; a < R; a++) for (let q = 0; q < 6; q++) k.quad(ear[a][q], ear[a + 1][q], ear[a + 1][q + 1], ear[a][q + 1], M.HIDE, 0, [a * 0.42, q * 0.45, a * 0.42 + 0.42, q * 0.45, a * 0.42 + 0.42, q * 0.45 + 0.45, a * 0.42, q * 0.45 + 0.45], 0, 0, [s, 0, 0]); for (let a = 0; a <= R; a += 3) k.tube(ear[a].map((p) => [p[0] + s * 0.03, p[1], p[2]]), (t) => 0.055 - 0.03 * t, M.STEEL, 5);
    })));
    const legs = [[-1.75, 3.3, 0], [1.75, 3.3, 0.5], [-1.85, -3.9, 0.75], [1.85, -3.9, 0.25]].map(([x, z, phase]) => {
        const o = pivot(`Patte${phase}`, x, 6.2, z, part((k) => { k.at(-x, -6.2, -z); const l = 0; k.tube([[x, 6.2, z], [x, 3.4, z + l * 0.6], [x, 0.8, z + l]], 0.30, M.STEEL, 8); k.tube([[x * 1.02, 6.4, z - 0.1], [x * 1.06, 5.3, z + l * 0.2], [x * 1.04, 4.0, z + l * 0.5]], (t) => 1.18 - 0.36 * t, M.WOOD, 16); k.tube([[x * 1.02, 3.75, z + l * 0.55], [x, 2.7, z + l * 0.75], [x, 1.75, z + l * 0.9]], (t) => 0.86 - 0.14 * t, M.WOOD, 16); k.tube([[x, 1.6, z + l * 0.92], [x, 1.05, z + l]], 0.80, M.WOOD, 16); k.ball(x, 0.52, z + l + 0.12, 0.98, 0.52, 1.12, M.WOOD, 18); for (let q = -1; q <= 1; q++) k.ball(x + q * 0.42, 0.36, z + l + 1.12 - Math.abs(q) * 0.16, 0.19, 0.24, 0.14, M.IVORY, 8); }));
        o.userData.phase = phase; o.userData.rest = o.position.clone(); return o;
    });
    return { g, trunk, ears, legs };
}

function buildElephant(root, env) {
    const e = elephantModel(); root.add(e.g);
    elephantState = { ...e, ground: env.ground, root, s: 0, L: curve.getLength(), last: 0, x: ROUTE[0][0], z: ROUTE[0][1], yaw: 0, spray: 9, call: 14 };
    moveElephant(0);
}

function moveElephant(dt) {
    const E = elephantState; if (!E) return;
    E.s = (E.s + SPEED * dt) % E.L; const u = E.s / E.L; curve.getPointAt(u, _p); curve.getTangentAt(u, _t);
    E.x = _p.x; E.z = _p.z; E.yaw = Math.atan2(_t.x, _t.z);
    const cycle = E.s / STRIDE;
    E.g.position.set(E.x, E.ground(E.x, E.z) + 0.02 + Math.abs(Math.sin(cycle * PI * 2)) * 0.12, E.z);
    E.g.rotation.set(0, E.yaw, Math.sin(cycle * PI * 2) * 0.014);
    for (const leg of E.legs) {
        // trois quarts du temps au sol (la patte recule), un quart en l'air (elle revient en avant)
        const p = (cycle + leg.userData.phase) % 1, up = p < 0.28, t = up ? p / 0.28 : (p - 0.28) / 0.72;
        leg.rotation.x = up ? 0.17 - 0.34 * t : -0.17 + 0.34 * t;
        leg.position.y = leg.userData.rest.y + (up ? Math.sin(t * PI) * 0.55 : 0);
    }
}

export function getElephantPose() { return elephantState; }
/** L'éléphant est solide : renvoie la position repoussée hors de son gabarit. */
export function pushOutOfElephant(x, z, r) {
    const E = elephantState; if (!E) return null;
    const dx = x - E.x, dz = z - E.z; if (dx * dx + dz * dz > 225) return null;
    const c = Math.cos(E.yaw), s = Math.sin(E.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c, ex = 3.6 + r - Math.abs(lx), ez = 9 + r - Math.abs(lz - 0.4);
    if (ex <= 0 || ez <= 0) return null;
    const nx = ex < ez ? lx + Math.sign(lx || 1) * ex : lx, nz = ex < ez ? lz : lz + Math.sign(lz - 0.4 || 1) * ez;
    return { x: E.x + nx * c + nz * s, z: E.z - nx * s + nz * c };
}

/** Barrissement synthétisé : deux dents de scie qui montent puis retombent, avec un tremblement. */
function trumpet(level) {
    const ctx = window._gameAudioCtx; if (!ctx || ctx.state !== 'running' || level <= 0.005) return;
    const t = ctx.currentTime, out = ctx.createGain(), f = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.4; out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(level, t + 0.18); out.gain.setValueAtTime(level, t + 1.1); out.gain.exponentialRampToValueAtTime(0.001, t + 2.1);
    lfo.frequency.value = 17; depth.gain.value = 16; lfo.connect(depth); f.connect(out).connect(ctx.destination);
    for (const m of [1, 1.51]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(190 * m, t); o.frequency.exponentialRampToValueAtTime(440 * m, t + 0.45); o.frequency.exponentialRampToValueAtTime(260 * m, t + 2.0); depth.connect(o.frequency); o.connect(f); o.start(t); o.stop(t + 2.2); }
    lfo.start(t); lfo.stop(t + 2.2);
}

// --- Manège des Abysses : trois étages qui tournent -----------------------------------------------------------------------------
function buildCarousel(root, env) {
    const { x: X, z: Z, r: R } = CAROUSEL, y0 = env.ground(X, Z), k = new Kit(), N = 16, pt = (i, r, y) => [Math.cos(i / N * 6.28318) * r, y, Math.sin(i / N * 6.28318) * r], out = (i) => { const a = (i + 0.5) / N * 6.28318; return [Math.cos(a), 0, Math.sin(a)]; };
    k.drum(0, 0, R + 0.6, -1.2, 0.35, M.GREY, 32, M.FLOOR);
    for (let i = 0; i < N; i++) {
        const a = (i + 0.5) / N * 6.28318, ry = PI / 2 - a, rr = R * Math.cos(PI / N);
        k.open(Math.cos(a) * (R - 1.4), 0.4, Math.sin(a) * (R - 1.4), 3.0, 3.6, ry, i % 4 === 1 ? O.OAK : O.FOYER);
        for (const [y1, y2] of [[0.35, 4.4], [4.4, 9.2]]) { k.tube([pt(i, R, y1), pt(i + 1, R, y2)], 0.11, M.WOOD, 5); k.tube([pt(i + 1, R, y1), pt(i, R, y2)], 0.11, M.WOOD, 5); }
        k.tube([pt(i, R, 0.3), pt(i, R, 15.4)], 0.24, M.WOOD, 8);
        for (const y of [4.4, 9.2]) { k.quad(pt(i, R + 0.5, y), pt(i + 1, R + 0.5, y), pt(i + 1, R - 3.2, y), pt(i, R - 3.2, y), M.WOOD, 0, null, 0, 0, [0, 1, 0]); k.quad(pt(i, R + 0.5, y - 0.45), pt(i + 1, R + 0.5, y - 0.45), pt(i + 1, R + 0.5, y), pt(i, R + 0.5, y), M.RED, 0, null, 0, 0, out(i)); k.rail([[Math.cos(i / N * 6.28318) * (R + 0.4), Math.sin(i / N * 6.28318) * (R + 0.4)], [Math.cos((i + 1) / N * 6.28318) * (R + 0.4), Math.sin((i + 1) / N * 6.28318) * (R + 0.4)]], y, 1.15, C.IRON, false); }
        // couronnement festonné : panneaux peints, fronton et toit rouge
        const c = [M.BLUE, M.GOLD, M.RED, M.MARBLE][i % 4];
        k.quad(pt(i, R + 0.9, 15.4), pt(i + 1, R + 0.9, 15.4), pt(i + 1, R + 1.3, 17.4), pt(i, R + 1.3, 17.4), c, 0, null, 0, 0, out(i));
        k.tube([pt(i, R + 1.3, 17.4), [Math.cos(a) * (R + 1.5), 18.8, Math.sin(a) * (R + 1.5)], pt(i + 1, R + 1.3, 17.4)], 0.2, M.GOLD, 7);
        k.quad(pt(i, R + 1.3, 17.4), pt(i + 1, R + 1.3, 17.4), [Math.cos(a) * (R + 1.5), 18.8, Math.sin(a) * (R + 1.5)], [Math.cos(a) * (R + 1.5), 18.8, Math.sin(a) * (R + 1.5)], M.BLUE, 0, null, 0, 0, out(i));
        k.quad(pt(i, R + 1.1, 17.5), pt(i + 1, R + 1.1, 17.5), pt(i + 1, 1.9, 21.6), pt(i, 1.9, 21.6), M.RED, 0, null, 0, 0, [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]);
        k.ball(...pt(i, R + 1.3, 18.0), 0.3, 0.45, 0.3, M.GOLD, 8);
    }
    // lanternon, girouette et les deux cabines rouges des escaliers
    k.drum(0, 0, 1.9, 21.6, 23.4, M.MARBLE, 16); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28318; k.open(Math.cos(a) * 1.92, 21.8, Math.sin(a) * 1.92, 0.9, 1.3, PI / 2 - a, O.FOYER); } k.lathe(0, 0, [[2.3, 23.4], [1.4, 24.4], [0.1, 25.4]], M.LEAD, 16); k.tube([[0, 25.3, 0], [0, 27.6, 0]], 0.07, M.GOLD, 5); k.ball(0, 26.4, 0, 0.3, 0.3, 0.3, M.GOLD, 8);
    for (const a of [2.5, 5.6]) { const cx = Math.cos(a) * (R + 1.6), cz = Math.sin(a) * (R + 1.6); for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.tube([[cx + dx, 0, cz + dz], [cx + dx, 9.2, cz + dz]], 0.14, M.STEEL, 6); k.box(cx, 9.2, cz, 2.6, 3.2, 2.6, M.RED, PI / 2 - a); k.cone(cx, cz, 2.1, 12.4, 14.0, M.LEAD, 4, PI / 4 - a); k.open(cx + Math.cos(a) * 1.32, 9.7, cz + Math.sin(a) * 1.32, 1.5, 2.0, PI / 2 - a, O.FOYER); }
    const g = put(root, k, X, y0, Z, 'Manege');
    // étages mobiles : fonds marins, abysses, surface
    const rings = [[0.45, 8.0, 7, 'barque', 0.10], [4.45, 7.4, 6, 'poisson', -0.16], [9.25, 7.0, 6, 'hippocampe', 0.22]];
    for (const [y, rad, count, kind, speed] of rings) {
        const f = new Kit(); f.drum(0, 0, R - 3.4, 0, 0.22, M.WOOD, 28, M.FLOOR);
        for (let i = 0; i < count; i++) { const a = i / count * 6.28318, cx = Math.cos(a) * rad, cz = Math.sin(a) * rad; f.at(cx, 0, cz, -a); seaBeast(f, kind, i); }
        f.at(); const ring = new THREE.Group(); ring.position.y = y; ring.userData.dynamic = true; ring.add(f.mesh(`Manege_${kind}`)); g.add(ring); spins.push([ring, speed]);
    }
    const bulbs = []; for (let i = 0; i < N * 3; i++) { const a = i / (N * 3) * 6.28318; bulbs.push([Math.cos(a) * (R + 1.45), 17.35, Math.sin(a) * (R + 1.45)]); if (i % 2 === 0) for (const y of [4.0, 8.8]) bulbs.push([Math.cos(a) * (R + 0.55), y, Math.sin(a) * (R + 0.55)]); }
    glow(g, bulbs, '#ffd58a', 0.12);
    sign(g, 'LE MANÈGE DES ABYSSES', '', 9, 0, 3.6, R + 0.75, 0, '#3b0d0d', '#ffd58a');
    const P = []; for (let i = 0; i < 16; i++) P.push([Math.cos(i / 16 * 6.28318) * (R + 0.5), Math.sin(i / 16 * 6.28318) * (R + 0.5)]); collidePoly(env.push, X, Z, P, 1.5);
}

/** Créature de manège, posée à l'origine locale, tête vers +Z. */
function seaBeast(k, kind, i) {
    const tint = [M.RED, M.BLUE, M.GOLD, M.BRONZE, M.WOOD][i % 5];
    k.tube([[0, 0.2, 0], [0, 1.0, 0]], 0.08, M.GOLD, 5);
    if (kind === 'barque') { k.ball(0, 1.15, 0, 0.7, 0.5, 1.5, tint, 14); k.tube([[0, 1.3, 1.2], [0, 2.0, 1.75], [0, 2.3, 1.5]], 0.14, M.WOOD, 7); k.tube([[0, 1.4, -0.3], [0, 3.1, -0.3]], 0.05, M.STEEL, 4); k.quad([0, 1.9, -0.3], [0, 3.0, -0.3], [0, 2.3, -1.3], [0, 2.3, -1.3], M.SAIL, 0, null, 0, 0, [1, 0, 0]); }
    else if (kind === 'poisson') { k.ball(0, 1.6, 0, 0.55, 0.85, 1.35, tint, 16); k.quad([0, 1.6, -1.2], [0, 2.6, -2.2], [0, 1.6, -1.8], [0, 0.6, -2.2], M.RED, 0, null, 0, 0, [1, 0, 0]); k.quad([0, 2.4, 0.3], [0, 3.1, -0.4], [0, 2.3, -0.7], [0, 2.3, -0.7], M.GOLD, 0, null, 0, 0, [1, 0, 0]); for (const e of [-1, 1]) { k.ball(e * 0.48, 1.85, 0.85, 0.14, 0.18, 0.18, M.MARBLE, 8); k.ball(e * 0.58, 1.86, 0.92, 0.07, 0.08, 0.08, M.STEEL, 6); } }
    else { k.tube([[0, 1.0, -0.4], [0, 0.7, 0.1], [0, 1.2, 0.3], [0, 2.0, 0.0], [0, 2.6, 0.2]], (t) => 0.14 + 0.2 * Math.min(1, t * 1.4), tint, 9); k.ball(0, 2.75, 0.45, 0.24, 0.26, 0.42, tint, 10); k.tube([[0, 2.7, 0.8], [0, 2.5, 1.2]], 0.08, tint, 6); for (let q = 0; q < 4; q++) k.ball(0, 1.6 + q * 0.3, -0.35, 0.05, 0.14, 0.14, M.GOLD, 6); }
}

// --- La Fabrique à Sons : volume à facettes métalliques, salle Stéréoloop ; blockhaus et tour Tempo -----------------------------
function buildFactory(root, env) {
    const X = -495, Z = 804, y0 = env.ground(X, Z), k = new Kit(), P = FABRIQUE.map(([x, z]) => [x - X, z - Z]), n = P.length;
    const cx = P.reduce((s, p) => s + p[0], 0) / n, cz = P.reduce((s, p) => s + p[1], 0) / n;
    // trois anneaux à des échelles et hauteurs différentes, reliés en triangles : la peau pliée
    const ring = (scale, y, jig) => P.map(([x, z], i) => [cx + (x - cx) * (scale + jig * ((i * 37) % 5 - 2) * 0.02), y + jig * ((i * 53) % 7 - 3) * 0.55, cz + (z - cz) * (scale + jig * ((i * 29) % 5 - 2) * 0.02)]);
    const base = ring(0.97, 4.6, 0), mid = ring(1.07, 11.5, 1), top = ring(0.93, 19.6, 1);
    const tri = (a, b, c, kind) => { const m = [(a[0] + b[0] + c[0]) / 3 - cx, 0, (a[2] + b[2] + c[2]) / 3 - cz]; k.quad(a, b, c, c, kind, 0, null, 0, 0, m); };
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(base[i], base[j], mid[j], M.LEAD); tri(base[i], mid[j], mid[i], M.GREY); tri(mid[i], mid[j], top[i], M.STEEL); tri(mid[j], top[j], top[i], M.LEAD); k.tube([mid[i], top[i]], 0.05, M.STEEL, 4); k.tube([base[i], mid[j]], 0.05, M.STEEL, 4); }
    const T = THREE.ShapeUtils.triangulateShape(top.map(([x, , z]) => new THREE.Vector2(x, z)), []); for (const [a, b, c] of T) k.quad(top[a], top[b], top[c], top[c], M.GREY, 0, null, 0, 0, [0, 1, 0]);
    // rez-de-chaussée vitré en retrait, jaune et noir à l'entrée
    const low = P.map(([x, z]) => [cx + (x - cx) * 0.94, cz + (z - cz) * 0.94]);
    k.walls(low, -1, 4.6, M.STEEL); k.cap(base.map(([x, , z]) => [x, z]), 4.6, M.GREY, -1);
    const s2 = Math.sign(low.reduce((s, [x, z], i) => { const [a, b] = low[(i + 1) % n]; return s + x * b - a * z; }, 0));
    low.forEach((a, i) => { const b = low[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 4) return; const nx = (b[1] - a[1]) / L * s2, nz = -(b[0] - a[0]) / L * s2, ry = Math.atan2(nx, nz), c = Math.floor((L - 0.8) / 2.6); for (let q = 0; q < c; q++) { const t = (q + 0.5) / c; k.open(a[0] + (b[0] - a[0]) * t, 0.1, a[1] + (b[1] - a[1]) * t, 2.35, 3.9, ry, O.FOYER); } });
    const g = put(root, k, X, y0, Z, 'Fabrique');
    // façade d'entrée (ouest, vers les nefs) : logo en cubes, enseigne et lumières de concert
    const a = P[1], b = P[2], L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L; let nx = tz, nz = -tx; if (nx > 0) { nx = -nx; nz = -nz; }
    const ry = Math.atan2(nx, nz), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, at = (u, o) => [mx + tx * u + nx * o, mz + tz * u + nz * o];
    [['#d92d20', 0, 0], ['#f5b301', 1.1, 0.35], ['#15171c', -1.0, 0.75], ['#d92d20', 0.15, 1.3], ['#f5b301', -1.05, 2.0], ['#15171c', 1.15, 1.6], ['#15171c', 0.1, 2.5]].forEach(([col, u, v]) => {
        const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.45, metalness: 0.15 }); setupMaterialForCsm(m);
        const cube = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.95), m);
        // posé sur la peau inclinée, entre l'anneau bas et l'anneau saillant
        const y = 7.2 + v, f = (y - 4.6) / 6.9, w = 0.62 + u / L, on = (R2) => [R2[1][0] + (R2[2][0] - R2[1][0]) * w, R2[1][2] + (R2[2][2] - R2[1][2]) * w], p0 = on(base), p1 = on(mid);
        cube.position.set(p0[0] + (p1[0] - p0[0]) * f + nx * 0.55, y, p0[1] + (p1[1] - p0[1]) * f + nz * 0.55); cube.rotation.set(0.6, ry + 0.75, 0); cube.userData.dynamic = true; g.add(cube);
    });
    { const [x, z] = at(-3, 0.9); sign(g, 'STÉRÉOLOOP', 'La Fabrique à Sons · salle de concert', 13, x, 5.3, z, ry, '#101218', '#ffffff'); }
    const neon = []; for (let u = -L / 2; u <= L / 2; u += 0.55) { const [x, z] = at(u, 0.55); neon.push([x, 4.45, z]); }
    glow(g, neon.filter((_, i) => i % 2 === 0), '#ff2fa0', 0.11); glow(g, neon.filter((_, i) => i % 2 === 1), '#35c8ff', 0.11);
    collidePoly(env.push, X, Z, P, 1.5);

    // Blockhaus de béton coiffé d'une cage d'acier où s'empilent les studios colorés
    const BX = -467, BZ = 863, by = env.ground(BX, BZ), h = new Kit(), Q = BLOCKHAUS.map(([x, z]) => [x - BX, z - BZ]);
    h.walls(Q, -1, 13, M.GREY); h.cap(Q, 13, M.GREY); h.cornice(Q, 12.4, 0.7, 0.35, M.GREY);
    for (const [x, z] of Q) for (const y of [2.5, 6.5, 10]) h.box(x * 0.98, y, z * 0.98, 0.5, 0.5, 0.5, M.STEEL);
    for (let q = 0; q < 3; q++) h.open(-5 + q * 4.6, 0.1, -Math.abs(Q[0][1]) - 0.2, 2.2, 3.2, PI, O.OAK);
    const cage = Q.map(([x, z]) => [x * 0.9, z * 0.9]);
    for (let i = 0; i < 4; i++) { const p = cage[i], r = cage[(i + 1) % 4]; for (let q = 0; q <= 3; q++) { const x = p[0] + (r[0] - p[0]) * q / 3, z = p[1] + (r[1] - p[1]) * q / 3; h.tube([[x, 13, z], [x, 30.5, z]], 0.14, M.MARBLE, 5); if (q < 3) { const x2 = p[0] + (r[0] - p[0]) * (q + 1) / 3, z2 = p[1] + (r[1] - p[1]) * (q + 1) / 3; for (const [y1, y2] of [[13, 18.8], [18.8, 24.6], [24.6, 30.5]]) h.tube([[x, y1, z], [x2, y2, z2]], 0.07, M.MARBLE, 4); } } for (const y of [18.8, 24.6, 30.5]) h.tube([[p[0], y, p[1]], [r[0], y, r[1]]], 0.11, M.MARBLE, 5); }
    for (const [x, y, z, w, ht, d, kind] of [[-3.5, 13.2, -4, 8, 4.6, 7, M.RED], [3.8, 13.2, 3, 7, 4.6, 8, M.MARBLE], [1.5, 18.9, -3.5, 9, 4.4, 7, M.GOLD], [-4.5, 18.9, 4.5, 6, 4.4, 6, M.BLUE], [-1, 24.7, 0, 8, 4.6, 8, M.RED]]) { h.box(x, y, z, w, ht, d, kind); for (const [ox, oz, r] of [[0, d / 2, 0], [0, -d / 2, PI], [w / 2, 0, PI / 2], [-w / 2, 0, -PI / 2]]) h.open(x + ox, y + 1.0, z + oz, Math.min(w, d) * 0.6, 2.3, r, O.FOYER); }
    const t = put(root, h, BX, by, BZ, 'TourTempo');
    sign(t, 'TEMPO', 'studios de répétition', 9, 0, 11.2, Q[0][1] - 0.35, PI, '#d92d20', '#ffffff');
    collidePoly(env.push, BX, BZ, Q, 1.5);
}

// --- Sol du parc : fresque de jeux et anciens rails des cales ------------------------------------------------------------------
function buildGround(root, env) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#4a63a8'; g.fillRect(0, 0, 1024, 512);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (const [col, count, w] of [['#e9b949', 9, 46], ['#e78aa0', 7, 40], ['#f3eee2', 14, 16], ['#2e3f73', 8, 30]]) for (let i = 0; i < count; i++) { g.strokeStyle = col; g.lineWidth = w * (0.5 + r()); g.lineCap = 'round'; g.beginPath(); let x = r() * 1024, y = r() * 512; g.moveTo(x, y); for (let q = 0; q < 3; q++) g.bezierCurveTo(x + r() * 240 - 120, y + r() * 240 - 120, x + r() * 240 - 120, y + r() * 240 - 120, x += r() * 260 - 130, y += r() * 200 - 100); g.stroke(); }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const drape = (cx, cz, w, d, rot, material, lift, nu, nv) => {
        const geo = new THREE.PlaneGeometry(w, d, nu, nv); geo.rotateX(-PI / 2); geo.rotateY(rot);
        const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, env.ground(cx + p.getX(i), cz + p.getZ(i)) + lift);
        geo.computeVertexNormals(); const m = new THREE.Mesh(geo, material); m.position.set(cx, 0, cz); m.receiveShadow = true; m.userData.dynamic = true; root.add(m); return m;
    };
    const paint = new THREE.MeshStandardMaterial({ map, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); setupMaterialForCsm(paint);
    drape(-815, 738, 46, 22, 0.28, paint, 0.03, 24, 12);
    const rust = new THREE.MeshStandardMaterial({ color: '#6d5142', roughness: 0.55, metalness: 0.6 }); setupMaterialForCsm(rust);
    for (const [x, z, len, rot] of [[-690, 668, 170, 0.16], [-688, 676, 170, 0.16], [-655, 800, 110, 0.16], [-655, 807, 110, 0.16]]) for (const o of [-0.72, 0.72]) drape(x + Math.sin(rot) * o, z + Math.cos(rot) * o, len, 0.11, rot, rust, 0.045, Math.ceil(len / 6), 1);
}

export function buildIleDeNantes(root, env) {
    signs.length = 0; glows.length = 0; spins.length = 0;
    const halls = buildHalls(root, env);
    buildElephant(root, env);
    buildCarousel(root, env);
    buildFactory(root, env);
    buildGround(root, env);
    return halls;
}

let _lastNight = -1;
export function tickIleDeNantes(tSec, playerPos, isNight, isGolden) {
    const E = elephantState; if (!E) return;
    const now = performance.now() / 1000, dt = E.last ? Math.min(0.1, now - E.last) : 0; E.last = now;
    const d = playerPos ? Math.hypot(playerPos.x - E.x, playerPos.z - E.z) : 1e9;
    moveElephant(dt);
    if (d < 420) {
        E.trunk.rotation.x = Math.sin(now * 0.7) * 0.07 + (E.spray < 0 ? -0.5 : 0); E.trunk.rotation.z = Math.sin(now * 0.45) * 0.09;
        for (let i = 0; i < 2; i++) E.ears[i].rotation.y = (i ? 1 : -1) * Math.max(0, Math.sin(now * 1.3 + i * 0.3)) * 0.34;
        for (const [ring, speed] of spins) ring.rotation.y += speed * dt;
        // toutes les vingtaines de secondes, il lève la trompe, barrit et arrose
        E.spray -= dt;
        if (E.spray < -2.6) E.spray = 18 + Math.random() * 14;
        if (E.spray < 0 && d < 160) {
            if (E.call <= 0) { trumpet(Math.pow(Math.max(0, 1 - d / 150), 2) * 0.22 * (window.masterVolume ?? 1) * (window.sfxVolume ?? 0.5)); E.call = 8; }
            const fx = Math.sin(E.yaw), fz = Math.cos(E.yaw), x = E.x + fx * 11.2, z = E.z + fz * 11.2, y = E.g.position.y + 6.4;
            for (let i = 0; i < 5; i++) emit(E.root, x, y, z, { vx: fx * (5 + Math.random() * 4) + Math.random() * 2 - 1, vy: 2 + Math.random() * 2.5, vz: fz * (5 + Math.random() * 4) + Math.random() * 2 - 1, life: 0.9 + Math.random() * 0.5, size: 0.16, grow: 0.9, col: [0.75, 0.82, 0.9], a: 0.45, grav: 9, drag: 0.5 });
        }
        E.call -= dt;
    }
    const night = isNight ? 1 : (isGolden ? 0.5 : 0);
    if (night !== _lastNight) {
        _lastNight = night;
        for (const m of signs) m.emissiveIntensity = 0.12 + night * 1.5;
        for (const g of glows) g.m.color.copy(g.base).multiplyScalar(0.55 + night * 3.2);
    }
}
