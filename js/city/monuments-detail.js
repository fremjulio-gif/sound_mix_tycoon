import { BLOCKHAUS, CAROUSEL, FABRIQUE } from './ile-de-nantes.js';
import { THREE } from '../core/libs.js';
import { C, Kit, M, O, collidePoly, fallMaterial, grow, rect } from './monument-kit.js';
import { roadDrop } from './nantes-streets.js';

/**
 * Monuments d'après photographies et emprises IGN : château, cathédrale, théâtre, bourse, fontaine, nefs, éléphant, grue, tour.
 * Repère de chaque bâtiment : son centre, y = 0 au sol. env = { ground, push, light, water }.
 */
const PI = Math.PI, dirY = (x, z) => Math.atan2(x, z);
function place(root, k, x, y, z, name) { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.add(k.mesh(`${name}_corps`)); root.add(g); return g; }
const turn = (P, ry) => P.map(([x, z]) => [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)]);

// --- Château des Ducs -----------------------------------------------------------------------------------------------------
/** Vrai si (x, z), en coordonnées de la ville, tombe dans l'emprise du château : les immeubles IGN y sont retirés. */
export function insideCastle(x, z) { const P = CASTLE_OUT, u = x - 615.9, v = z + 361.7; if (TOWERS.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 5)) return true; let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > v) !== (P[j][1] > v) && u < (P[j][0] - P[i][0]) * (v - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }
const TOWERS = [[-24, -21, 8.0], [-33, -3, 7.2], [-42, 26, 9.0], [-14, 76.5, 9.0], [68, 28, 6.4]];
export const CASTLE = [[-27, -14], [-30, -9], [-34, 4], [-34.5, 20], [-33, 34], [-20, 58], [-20, 70], [-8, 70], [-3, 65.5], [42, 47], [69, 33], [80, -23], [63, -29], [20, -34], [-10, -27], [-19, -26]];
const CASTLE_OUT = grow(CASTLE, 7).concat([]);
export function buildCastle(root, env) {
    const X = 615.9, Z = -361.7, y0 = env.ground(X, Z), k = new Kit(), H = 15.2, bot = -4;
    k.walls(CASTLE, bot, H, M.GRANITE); const inn = grow(CASTLE, -3.2), par = grow(CASTLE, 0.75); k.walls([...inn].reverse(), bot, H + 0.4, M.GRANITE); CASTLE.forEach((a, i) => { const j = (i + 1) % CASTLE.length, b = CASTLE[j]; k.quad([a[0], H + 0.4, a[1]], [b[0], H + 0.4, b[1]], [inn[j][0], H + 0.4, inn[j][1]], [inn[i][0], H + 0.4, inn[i][1]], M.FLOOR, 0, null, 0, 0, [0, 1, 0]); });
    k.cap(par, H + 0.55, M.TUFF, -1); k.walls(par, H + 0.55, H + 2.9, M.TUFF); k.walls([...grow(par, -0.55)].reverse(), H + 0.4, H + 2.9, M.TUFF); par.forEach((a, i) => { const Q = grow(par, -0.55), j = (i + 1) % par.length; k.quad([a[0], H + 2.9, a[1]], [par[j][0], H + 2.9, par[j][1]], [Q[j][0], H + 2.9, Q[j][1]], [Q[i][0], H + 2.9, Q[i][1]], M.GREY, 0, null, 0, 0, [0, 1, 0]); });
    const corbel = (x, z, ry, y) => { k.box(x, y - 1.15, z, 0.34, 0.55, 0.42, M.GRANITE, ry); k.box(x + Math.sin(ry) * 0.18, y - 0.62, z + Math.cos(ry) * 0.18, 0.34, 0.64, 0.82, M.GRANITE, ry); };
    CASTLE.forEach((a, i) => { const b = CASTLE[(i + 1) % CASTLE.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / L, nz = -(b[0] - a[0]) / L, s = Math.sign(CASTLE.reduce((q, [x, z], m) => { const [u, v] = CASTLE[(m + 1) % CASTLE.length]; return q + x * v - u * z; }, 0)), ry = dirY(nx * s, nz * s), n = Math.floor(L / 0.95); for (let q = 0; q < n; q++) { const t = (q + 0.5) / n; corbel(a[0] + (b[0] - a[0]) * t + nx * s * 0.2, a[1] + (b[1] - a[1]) * t + nz * s * 0.2, ry, H + 0.55); } for (let q = 0; q < Math.floor(L / 9); q++) { const t = (q + 0.5) / Math.floor(L / 9), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; k.open(x + nx * s * 0.75, H + 1.35, z + nz * s * 0.75, 0.55, 0.75, ry, O.GRILLE); if (q % 2 === 0) k.open(x, 9.2 + (q % 3), z, 1.35, 1.9, ry, q % 4 ? O.GRILLE : O.CROSS); else k.open(x, 5.4, z, 0.8, 1.1, ry, O.GRILLE); } });
    for (const [x, z, r] of TOWERS) { k.lathe(x, z, [[r + 1.0, bot], [r + 0.85, 0.4], [r + 0.55, 0.9], [r + 0.12, 5], [r, 12], [r, H + 1.2]], M.GRANITE, 40); const n = Math.round(r * 6.283 / 0.95); for (let q = 0; q < n; q++) { const a = q / n * 6.28318; corbel(x + Math.cos(a) * (r + 0.2), z + Math.sin(a) * (r + 0.2), PI / 2 - a, H + 1.75); } k.lathe(x, z, [[r + 0.1, H + 1.7], [r + 0.8, H + 1.75], [r + 0.8, H + 4.5], [r + 0.25, H + 4.5], [r + 0.25, H + 1.7]], M.GRANITE, 40); k.lathe(x, z, [[0.01, H + 1.9], [r + 0.3, H + 1.9]], M.FLOOR, 24); for (let q = 0; q < 6; q++) { const a = q / 6 * 6.28318 + 0.4, ry = PI / 2 - a; k.open(x + Math.cos(a) * (r + 0.8), H + 2.9, z + Math.sin(a) * (r + 0.8), 0.7, 0.85, ry, O.GRILLE, M.OPEN, 0.06); if (q % 2) k.open(x + Math.cos(a) * r, 9.6, z + Math.sin(a) * r, 1.5, 2.1, ry, q === 3 ? O.CROSS : O.GRILLE, M.OPEN, 0.10); else k.box(x + Math.cos(a) * (r + 0.02), 10.2, z + Math.sin(a) * (r + 0.02), 1.7, 2.6, 0.22, M.TUFF, ry); } }
    // Grand Logis : murs de tuffeau, haut comble d'ardoise, lucarnes flamboyantes, souches de brique
    const wing = (cx, cz, len, wd, ax, az, h, top, dorm, base) => { const l = Math.hypot(ax, az); ax /= l; az /= l; const ry = Math.atan2(-az, ax); k.at(); const P = rect(cx, cz, len, wd, ry); k.walls(P, base, h, M.TUFF); k.cornice(P, h - 0.3, 0.5, 0.35); k.gable(cx, cz, len + 0.5, wd + 0.7, h + 0.2, top, ry, M.SLATE);
        for (const e of [-1, 1]) { const nx = -az * e, nz = ax * e, fy = dirY(nx, nz); for (let q = 0; q < dorm; q++) { const s = ((q + 0.5) / dorm - 0.5) * (len - 4), px = cx + ax * s + nx * wd / 2, pz = cz + az * s + nz * wd / 2; for (const wy of [base < 0 ? 3 : h - 9.5, h - 4.9]) k.open(px, wy, pz, 1.7, 2.9, fy, O.CROSS); k.at(px, 0, pz, fy); k.box(0, h - 0.2, -1.4, 3.0, 5.0, 3.1, M.TUFF); k.open(0, h + 0.9, 0.16, 1.6, 2.9, 0, O.CROSS); k.gable(0, -1.9, 4.2, 3.3, h + 4.8, h + 8.2, PI / 2, M.SLATE); k.quad([-1.75, h + 4.7, 0.2], [1.75, h + 4.7, 0.2], [0, h + 9.4, 0.2], [0, h + 9.4, 0.2], M.CUT, C.GABLE, [-1.75, 0, 1.75, 0, 0, 4.7, 0, 4.7], 3.5, 4.7, [0, 0, 1]); k.quad([-1.5, h + 4.7, 0.12], [1.5, h + 4.7, 0.12], [0, h + 8.8, 0.12], [0, h + 8.8, 0.12], M.TUFF, 0, null, 0, 0, [0, 0, 1]); for (const o of [-1.75, 1.75]) k.pinnacle(o, 0.05, h - 0.1, 8.0, 0.42); k.pinnacle(0, 0.15, h + 9.0, 2.2, 0.30); k.at(); } }
        for (const s of [-0.46, -0.12, 0.22, 0.46]) { const x = cx + ax * s * len, z = cz + az * s * len; k.box(x, h + 3, z, 1.0, top - h + 1.4, 2.4, M.BRICK, ry); k.box(x, top + 4.4 - 0.05, z, 1.25, 0.35, 2.65, M.TUFF, ry); } };
    wing(-22.6, 26.5, 43, 12.0, 0.12, 0.993, 21, 34.5, 5, -1); wing(64.5, -4, 46, 15.5, 14, -44, 15.5, 25, 5, -1); wing(4, 47, 34, 9, 0.93, -0.37, 14.2, 20.5, 4, -1);
    for (const [x, z, r, h, t] of [[-15.6, 6.5, 3.4, 29, 41], [-13.8, 13.6, 2.4, 27, 36.5]]) { k.drum(x, z, r, -1, h, M.TUFF, 8); for (let q = 0; q < 8; q++) { const a = (q + 0.5) / 8 * 6.28318; k.open(x + Math.cos(a) * r * 0.925, h - 4.6, z + Math.sin(a) * r * 0.925, r * 0.42, 3.4, PI / 2 - a, O.GOTHIC); } k.lathe(x, z, [[r, h], [r + 0.4, h + 0.3], [r + 0.4, h + 0.7]], M.TUFF, 8); k.cone(x, z, r + 0.45, h + 0.7, t, M.SLATE, 8, 0); k.tube([[x, t - 0.4, z], [x, t + 1.8, z]], 0.07, M.GOLD, 6); k.ball(x, t + 0.6, z, 0.22, 0.22, 0.22, M.GOLD, 8); }
    // Porterie entre les deux tours, pont de pierre
    const gn = [-0.894, -0.447], gy = dirY(...gn); k.at(-28.4 + gn[0] * 1.6, 0, -11.8 + gn[1] * 1.6, gy); k.box(0, bot, -2.5, 8.4, 24.5, 7, M.TUFF); k.gable(0, -2.5, 8.8, 7.6, 20.5, 27.5, 0, M.SLATE); k.arch(0, 0.9, 1.05, 3.9, 3.4, 0, 0.30, M.TUFF, true); k.open(0, 0.9, 1.02, 3.6, 6.6, 0, O.OAK); k.box(0, 9.6, 1.0, 5.2, 0.35, 0.6, M.TUFF); k.open(0, 10.4, 1.0, 2.0, 3.2, 0, O.CROSS); k.open(-2.6, 15.6, 1.0, 1.1, 2.0, 0, O.CROSS); k.open(2.6, 15.6, 1.0, 1.1, 2.0, 0, O.CROSS); for (const o of [-4.2, 4.2]) k.pinnacle(o, 0.9, 18.5, 5, 0.55); k.box(0, -1.4, 9.5, 5.4, 2.2, 17, M.GRANITE, 0, M.FLOOR); for (const o of [-2.6, 2.6]) k.box(o, 0.8, 9.5, 0.35, 0.95, 17, M.GRANITE); k.at();
    // Douves : bassin au ras du terrain, bordé de granit ; il s'arrête avant les chaussées
    const outer = grow(CASTLE, 11).map(([x, z], i) => { const [a, b] = CASTLE[i]; let t = 1; while (t > 0.25 && [0, 1.5, 3].some((q) => { const l = Math.hypot(x - a, z - b); return roadDrop(X + a + (x - a) * (t + q / l), Z + b + (z - b) * (t + q / l)) >= 0; })) t -= 0.08; return [a + (x - a) * t, b + (z - b) * t]; }), pos = [], ix = [], sub = 8, gy0 = (x, z) => env.ground(X + x, Z + z) - y0 + 0.035;
    CASTLE.forEach((a, i) => { const j = (i + 1) % CASTLE.length, b = CASTLE[j], c = outer[j], d = outer[i], o = pos.length / 3; for (let q = 0; q <= sub; q++) { const t = q / sub; for (const [m, n] of [[a, b], [d, c]]) { const x = m[0] + (n[0] - m[0]) * t, z = m[1] + (n[1] - m[1]) * t; pos.push(x, gy0(x, z), z); } if (q) { const e = o + q * 2; ix.push(e - 2, e - 1, e, e - 1, e + 1, e); } if (q < sub) { const x0 = d[0] + (c[0] - d[0]) * t, z0 = d[1] + (c[1] - d[1]) * t, x1 = d[0] + (c[0] - d[0]) * (t + 1 / sub), z1 = d[1] + (c[1] - d[1]) * (t + 1 / sub), l = Math.hypot(x1 - x0, z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; k.box(mx, gy0(mx, mz) - 0.6, mz, l + 0.1, 0.86, 0.55, M.GREY, Math.atan2(-(z1 - z0), x1 - x0)); } } });
    const g = place(root, k, X, y0, Z, 'Chateau'); if (env.water) { const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); for (let i = 0; i < ix.length; i += 3) { const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3]; if ((pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } w.setIndex(ix); w.computeVertexNormals(); const m = new THREE.Mesh(w, env.water); m.name = 'Douves'; m.receiveShadow = true; g.add(m); }
    collidePoly(env.push, X, Z, grow(CASTLE, 1)); for (const [x, z, r] of TOWERS) collidePoly(env.push, X, Z, Array.from({ length: 12 }, (_, i) => [x + Math.cos(i / 12 * 6.283) * (r + 1), z + Math.sin(i / 12 * 6.283) * (r + 1)])); return { x: X, z: Z };
}

// --- Cathédrale -----------------------------------------------------------------------------------------------------------
export function buildCathedral(root, env) {
    const X = 576.5, Z = -597.6, y0 = env.ground(X, Z), k = new Kit(), A = 0.1475, F = [-41, 1], b = -3; k.at(F[0], 0, F[1], A); const W = -PI / 2;
    // Nef, bas-côtés, transept, chevet
    k.box(38, b, 0, 74, 17 - b, 31, M.TUFF); for (const e of [-1, 1]) { k.quad([1, 17, 15.6 * e], [75, 17, 15.6 * e], [75, 21, 7.4 * e], [1, 21, 7.4 * e], M.SLATE, 0, null, 0, 0, [0, 1, 0]); }
    k.box(44, b, 0, 84, 31 - b, 14.4, M.TUFF); k.cornice(rect(44, 0, 84, 14.4), 30.6, 0.6, 0.45); k.gable(44, 0, 84.6, 15.6, 31.2, 42, 0, M.SLATE, M.SLATE, 5); k.rail(rect(44, 0, 84.6, 15.4), 31.2, 1.4, C.TRACERY);
    k.box(46, b, 0, 13.5, 31 - b, 46, M.TUFF); k.gable(46, 0, 46.6, 14.2, 31.2, 42, PI / 2, M.SLATE, M.TUFF); for (const e of [-1, 1]) { const ry = e > 0 ? 0 : PI; k.open(46, 12, 23 * e, 7.2, 15, ry, O.GOTHIC); k.arch(46, 12, 23 * e, 7.6, 8.6, ry, 0.24, M.TUFF, true, 0.05); for (const o of [-6.6, 6.6]) { k.box(46 + o, b, 23 * e, 1.8, 34 - b, 1.8, M.TUFF); k.pinnacle(46 + o, 23 * e, 34, 7, 1.0); } }
    k.lathe(86, 0, [[7.6, b], [7.6, 31], [8.1, 31.3], [8.1, 32]], M.TUFF, 10, 0, -PI / 2, PI / 2); k.lathe(86, 0, [[8.2, 32], [0.05, 41.5]], M.SLATE, 10, 0, -PI / 2, PI / 2); k.lathe(80, 0, [[17, b], [17, 15], [17.4, 15.3]], M.TUFF, 14, 0, -PI / 2, PI / 2); k.lathe(80, 0, [[17.4, 15.3], [7.8, 20.5]], M.SLATE, 14, 0, -PI / 2, PI / 2); for (let q = 0; q < 7; q++) { const a = -PI / 2 + (q + 0.5) / 7 * PI; k.open(80 + Math.cos(a) * 16.8, 3, Math.sin(a) * 16.8, 3.0, 9.6, PI / 2 - a, O.GOTHIC, M.OPEN, 0.2); k.open(86 + Math.cos(a) * 7.45, 21, Math.sin(a) * 7.45, 1.7, 8, PI / 2 - a, O.GOTHIC, M.OPEN, 0.15); }
    for (let x = 13; x <= 76; x += 8.4) { if (x > 37 && x < 55) continue; for (const e of [-1, 1]) { const ry = e > 0 ? 0 : PI; k.box(x, b, 17.0 * e, 1.5, 22 - b, 3.0, M.TUFF); k.pinnacle(x, 17.4 * e, 22, 6.2, 1.15); k.quad([x - 0.35, 20.8, 15.6 * e], [x + 0.35, 20.8, 15.6 * e], [x + 0.35, 27.4, 7.2 * e], [x - 0.35, 27.4, 7.2 * e], M.TUFF, 0, null, 0, 0, [0, 1, 0]); k.tube([[x, 19.8, 15.6 * e], [x, 23.4, 13.2 * e], [x, 25.8, 10.2 * e], [x, 26.6, 7.2 * e]], 0.36, M.TUFF, 6); k.open(x + 4.2, 3.4, 15.5 * e, 3.4, 10.4, ry, O.GOTHIC); k.arch(x + 4.2, 3.4, 15.5 * e, 3.7, 7.4, ry, 0.15, M.TUFF, true, 0.05, 5); k.open(x + 4.2, 20.6, 7.2 * e, 3.6, 8.8, ry, O.GOTHIC); } }
    // Façade : deux tours, contreforts étagés, trois portails, grande verrière
    for (const e of [-1, 1]) { const z = 10.35 * e; k.box(5.1, b, z, 10.4, 52 - b, 10.4, M.TUFF, 0, M.LEAD, 1); for (const y of [12.6, 20.2, 36.6, 51.4]) k.cornice(rect(5.1, z, 10.5, 10.5), y, 0.62, 0.42); k.rail(rect(5.1, z, 11.0, 11.0), 52.0, 1.7, C.TRACERY);
        for (const [ox, oz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { const px = 5.1 + ox * 5.0, pz = z + oz * 5.0; for (const [y, h, s] of [[b, 12.6 - b, 2.5], [12.6, 7.8, 2.2], [20.4, 16.4, 1.9], [36.8, 15.2, 1.6]]) k.box(px, y, pz, s, h, s, M.TUFF, 0, M.TUFF, 1); k.box(px, 52, pz, 1.5, 3.2, 1.5, M.TUFF); k.pinnacle(px, pz, 55, 8.2, 1.35); for (const [cx, cz] of [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]]) k.cone(px + cx, pz + cz, 0.30, 55.0, 57.6, M.TUFF); if (ox < 0) for (const y of [14.6, 22.4, 38.8]) { k.pinnacle(px - 1.3, pz, y + 3.0, 3.4, 0.62); k.statue(px - 1.32, y + 0.2, pz, 2.1, M.TUFF, W); k.box(px - 1.3, y - 0.25, pz, 0.9, 0.42, 0.9, M.TUFF); } }
        for (const [ry, sx, sz] of [[W, -1, 0], [PI / 2, 1, 0], [e > 0 ? 0 : PI, 0, e], [e > 0 ? PI : 0, 0, -e]]) { const px = 5.1 + sx * 5.2, pz = z + sz * 5.2; k.open(px, 38.6, pz, 3.3, 11.2, ry, O.LOUVRE); for (const [w, o] of [[3.7, 0.05], [4.3, 0.22]]) k.arch(px, 38.6, pz, w, 8.0 + (w - 3.7) * 0.2, ry, 0.20, M.TUFF, true, o); if (sx < 0 || sz === e) { k.open(px, 24.4, pz, 1.7, 5.6, ry, O.GOTHIC); k.arch(px, 24.4, pz, 2.0, 4.0, ry, 0.15, M.TUFF, true, 0.05, 5); } } }
    k.box(4.4, b, 0, 8.6, 38 - b, 10.8, M.TUFF); k.open(0.1, 21.6, 0, 7.6, 14.2, W, O.GOTHIC); for (const [w, o] of [[8.0, 0.05], [8.7, 0.28], [9.4, 0.5]]) k.arch(0.1, 21.6, 0, w, 7.3 + (w - 8) * 0.1, W, 0.24, M.TUFF, true, o); k.cornice([[-0.1, -5.2], [8, -5.2], [8, 5.2], [-0.1, 5.2]], 37.4, 0.7, 0.45); k.quad([-0.1, 38, -4.9], [-0.1, 38, 4.9], [-0.1, 47.2, 0], [-0.1, 47.2, 0], M.CUT, C.GABLE, [-4.9, 0, 4.9, 0, 0, 9.2, 0, 9.2], 9.8, 9.2, [-1, 0, 0]); k.quad([0.25, 38, -4.6], [0.25, 38, 4.6], [0.25, 46.6, 0], [0.25, 46.6, 0], M.TUFF, 0, null, 0, 0, [-1, 0, 0]); for (const s of [-1, 1]) k.tube([[-0.1, 38, 5 * s], [-0.1, 47.3, 0]], 0.26, M.TUFF, 6); k.pinnacle(-0.1, 0, 47, 3.4, 0.5);
    for (const s of [-1, 1]) k.rail([[-1.0, 5.3 * s], [-1.0, 15.6 * s]], 20.4, 1.35, C.TRACERY, false); k.rail([[-1.0, -5.3], [-1.0, 5.3]], 19.9, 1.45, C.TRACERY, false);
    for (const [z, w, sp] of [[0, 7.4, 6.6], [-10.35, 3.9, 5.4], [10.35, 3.9, 5.4]]) { const n = z ? 5 : 8, h = sp + w * 0.86; for (let q = 0; q < n; q++) { const t = q / (n - 1), ww = w + 2.4 * (z ? 0.62 : 1) * t; k.arch(-0.15 - t * 1.75, 0.2, z, ww, sp + 0.1 * q, W, 0.155 + 0.02 * (q % 2), M.TUFF, true, 0, 6); } const wd = w + 2.4 * (z ? 0.62 : 1) + 0.5; for (const s of [-1, 1]) for (let q = 0; q < 3; q++) k.statue(-0.55 - q * 0.52, 2.6, z + s * (w / 2 + 0.22 + q * (z ? 0.24 : 0.38)), 1.7, M.TUFF, W); k.open(-0.05, 0.2, z, w, h, W, O.GOTHIC, M.TUFF, 0.02); k.quad([-0.12, 0.2, z - w / 2], [-0.12, 0.2, z + w / 2], [-0.12, sp * 0.82, z + w / 2], [-0.12, sp * 0.82, z - w / 2], M.OPEN, O.RED, [-w / 2, 0, w / 2, 0, w / 2, sp * 0.82, -w / 2, sp * 0.82], w, sp * 0.82, [-1, 0, 0]); k.box(-0.25, 0.2, z, 0.34, sp * 0.82, z ? 0.26 : 0.5, M.TUFF); k.statue(-0.42, sp * 0.30, z, 1.9, M.TUFF, W); for (let q = -2; q <= 2; q++) k.statue(-0.2, sp * 0.86, z + q * w * 0.15, w * 0.16 * (1.3 - Math.abs(q) * 0.2), M.TUFF, W); const gh = z ? 6.6 : 9.4, gb = sp + wd * 0.42; k.quad([-2.0, gb, z - wd * 0.56], [-2.0, gb, z + wd * 0.56], [-2.0, gb + gh, z], [-2.0, gb + gh, z], M.CUT, C.GABLE, [-wd * 0.56, 0, wd * 0.56, 0, 0, gh, 0, gh], wd, gh, [-1, 0, 0]); for (const s of [-1, 1]) { k.tube([[-2.0, gb, z + s * wd * 0.57], [-2.0, gb + gh + 0.1, z]], 0.17, M.TUFF, 6); for (let q = 1; q < 7; q++) k.ball(-2.0, gb + gh * q / 7 + 0.2, z + s * wd * 0.57 * (1 - q / 7), 0.16, 0.2, 0.16, M.TUFF, 5); k.pinnacle(-1.9, z + s * wd * 0.60, sp * 0.2, gb + 2.6 - sp * 0.2, 0.62); } k.pinnacle(-2.0, z, gb + gh, 1.8, 0.34); }
    for (let q = 0; q < 5; q++) k.box(-2.0 - q * 0.38, b, 0, 5.0, 0.95 - q * 0.17 - b, 33.5, M.GREY, 0, M.FLOOR); k.at(); place(root, k, X, y0, Z, 'Cathedrale');
    const P = turn([[-2, -16.5], [46, -17], [46, -24], [54, -24], [54, -17], [82, -17], [96, -8], [96, 8], [82, 17], [54, 17], [54, 24], [46, 24], [46, 17], [-2, 16.5]], A).map(([x, z]) => [x + F[0], z + F[1]]); collidePoly(env.push, X, Z, P); return { x: X, z: Z };
}

// --- Théâtre --------------------------------------------------------------------------------------------------------------
export function buildTheatre(root, env) {
    const X = -355, Z = -126, y0 = env.ground(X, Z + 24), k = new Kit(), A = -0.089, b = -4; k.at(0.5, 0, 0, A); const body = rect(0, -14, 32.6, 56), f = 2.35;
    k.prism(body, b, 15.4, M.TUFF, M.LEAD); k.cornice(body, 13.3, 0.95, 0.75, M.TUFF, 0.62); k.walls(grow(body, -0.6), 14.2, 16.4, M.TUFF); k.cap(grow(body, -0.6), 16.4, M.LEAD); k.gable(0, -14, 50, 27, 16.4, 21.6, PI / 2, M.SLATE, M.SLATE, 10);
    for (let q = 0; q < 11; q++) for (const e of [-1, 1]) { const z = -39.5 + q * 5.1, ry = e * PI / 2; k.open(16.3 * e, 1.4, z, 2.1, 4.4, ry, O.ROUND); k.arch(16.3 * e, 1.4, z, 2.4, 3.3, ry, 0.12, M.TUFF, false, 0.04, 5); k.open(16.3 * e, 7.8, z, 1.7, 3.2, ry, O.SASH); k.box(16.35 * e, 10.9, z, 0.4, 0.26, 2.4, M.TUFF); k.box(16.35 * e, b, z + 2.55, 0.34, 13.3 - b, 0.85, M.TUFF); }
    // Portique corinthien sur perron
    for (let q = 0; q < 14; q++) k.box(0, b, 20.9 + (13 - q) * 0.27, 25.2 - 0 * q, (q + 1) * f / 14 - b, 9.6 - 0, M.GREY, 0, M.FLOOR); k.box(0, b, 17.6, 25.4, f - b, 9, M.TUFF, 0, M.FLOOR);
    for (let q = 0; q < 8; q++) k.column(-10.85 + q * 3.1, 20.6, f, 12.9, 0.54, 2); for (const x of [-10.85, 10.85]) k.column(x, 15.6, f, 12.9, 0.50, 2);
    for (let q = 0; q < 5; q++) k.open(-6.2 + q * 3.1, f, 14.0, 2.72, 10.2, 0, O.FOYER, M.OPEN, 0.06); for (const x of [-10.2, 10.2]) { k.open(x, f + 0.1, 14.0, 2.0, 3.6, 0, O.OAK, M.OPEN, 0.06); k.box(x, f + 5.2, 14.05, 2.6, 4.6, 0.16, M.TUFF); }
    const ent = [[-12.3, 13.6], [12.3, 13.6], [12.3, 21.5], [-12.3, 21.5]]; k.cap(ent, 12.9, M.TUFF, -1); k.walls(ent, 12.9, 14.9, M.TUFF); k.cornice(ent, 14.9, 1.15, 0.95, M.TUFF, 0.52); const at = grow(ent, -0.55); k.walls(at, 16.0, 19.0, M.TUFF); k.cornice(at, 18.7, 0.5, 0.35); k.cap(at, 19.1, M.LEAD); for (let q = 0; q < 8; q++) { const x = -10.85 + q * 3.1; k.box(x, 16.05, 21.0, 1.1, 3.4, 0.7, M.TUFF); k.statue(x, 19.4, 20.7, 2.35, M.TUFF, 0, q % 3 === 1 ? 1 : 0); }
    for (const e of [-1, 1]) { k.open(14.3 * e, 1.6, 14.0, 1.6, 3.0, 0, O.SASH); k.box(14.3 * e, 7.4, 14.05, 1.9, 2.4, 0.16, M.TUFF); k.box(12.9 * e, 0, 27.2, 1.5, 1.7, 1.5, M.GREY); k.tube([[12.9 * e, 1.7, 27.2], [12.9 * e, 5.6, 27.2]], 0.085, M.STEEL, 8); k.ball(12.9 * e, 5.95, 27.2, 0.33, 0.36, 0.33, M.SAIL, 12); }
    k.at(); place(root, k, X, y0, Z, 'Theatre'); collidePoly(env.push, X, Z, turn([[-16.4, -42], [16.4, -42], [16.4, 14.2], [12.5, 14.2], [12.5, 24], [-12.5, 24], [-12.5, 14.2], [-16.4, 14.2]], A).map(([x, z]) => [x + 0.5, z])); return { x: X, z: Z };
}

// --- Palais de la Bourse ------------------------------------------------------------------------------------------------------
export function buildBourse(root, env) {
    const X = -76.9, Z = -29.5, y0 = env.ground(X, Z), k = new Kit(), A = 0.893, b = -3; k.at(-2.25, 0, 2.25, A); const L = 26.3, D = 15.5, H = 12.1, P = rect(0, 0, L * 2, D * 2), cella = rect(0, 0, L * 2 - 7.4, D * 2 - 1);
    k.box(0, b, 0, L * 2 + 0.8, 0.8 - b, D * 2 + 0.8, M.GREY, 0, M.FLOOR); k.walls(cella, 0.8, H, M.TUFF); k.cap(P, H, M.TUFF, -1); k.walls(P, H, H + 1.9, M.TUFF); k.cornice(P, H + 1.9, 1.0, 0.85, M.TUFF, 0.6); const at = grow(P, -0.7); k.walls(at, H + 2.8, H + 4.3, M.TUFF); k.cap(at, H + 4.3, M.LEAD); k.cornice(at, H + 4.0, 0.35, 0.22); k.gable(0, 0, L * 2 - 4, D * 2 - 4, H + 4.3, H + 9.6, 0, M.SLATE, M.SLATE, 9);
    for (const e of [-1, 1]) { const ry = e * PI / 2, wx = (L - 3.7) * e; for (let q = 0; q < 10; q++) { const z = -14.4 + q * 3.2; k.column(e * (L - 0.95), z, 0.8, H, 0.56, 1, ry); if (e < 0) k.statue(e * (L - 1.0), H + 4.4, z, 2.2, M.TUFF, ry); if (q < 9) { const c = z + 1.6; k.open(wx, 7.6, c, 1.55, 2.9, ry, O.SASH); if (q % 4 === 0) k.open(wx, 0.8, c, 2.0, 4.6, ry, O.OAK); else k.open(wx, 1.6, c, 1.7, 3.6, ry, O.SASH); if (q % 2) k.gable(wx + 0.18 * e, c, 2.5, 0.5, 5.5, 6.2, ry, M.TUFF); else k.box(wx + 0.15 * e, 5.45, c, 0.5, 0.28, 2.4, M.TUFF); } } }
    for (const e of [-1, 1]) { const ry = e > 0 ? 0 : PI, z = (D - 0.5) * e; for (let q = 0; q < 12; q++) { const x = -20.6 + q * 3.75; k.open(x, 1.6, z, 1.7, 3.6, ry, O.SASH); k.open(x, 7.6, z, 1.55, 2.9, ry, O.SASH); k.box(x, 5.4, z + 0.12 * e, 2.4, 0.28, 0.5, M.TUFF); k.box(x + 1.87, 0.8, z + 0.05 * e, 0.8, H - 0.8, 0.42, M.TUFF); } }
    k.at(); place(root, k, X, y0, Z, 'Bourse'); collidePoly(env.push, X, Z, turn(rect(0, 0, L * 2 + 0.8, D * 2 + 0.8), A).map(([x, z]) => [x - 2.25, z + 2.25])); return { x: X, z: Z };
}

// --- Fontaine de la place Royale -------------------------------------------------------------------------------------------------
export function buildFountain(root, env) {
    const X = -54, Z = -201, y0 = env.ground(X, Z), k = new Kit(); k.drum(0, 0, 9.0, -0.6, 0.16, M.GREY, 48, M.FLOOR); k.drum(0, 0, 8.5, 0.1, 0.32, M.GREY, 48, M.FLOOR);
    k.lathe(0, 0, [[7.95, 0.3], [7.95, 0.85], [8.1, 0.95], [8.1, 1.08], [7.5, 1.08], [7.45, 0.5]], M.GREY, 56); k.lathe(0, 0, [[5.35, 0.4], [5.30, 1.9], [5.5, 2.0], [5.5, 2.16], [5.0, 2.16], [4.95, 1.7]], M.GREY, 56); k.drum(0, 0, 3.0, 1.6, 2.6, M.GREY, 12);
    for (let q = 0; q < 4; q++) { const a = q * PI / 2 + PI / 4, c = Math.cos(a), s = Math.sin(a); k.box(c * 3.2, 1.6, s * 3.2, 2.3, 1.7, 1.5, M.GREY, -a + PI / 2); k.statue(c * 3.35, 3.3, s * 3.35, 2.9, M.BRONZE, PI / 2 - a, 3); k.box(Math.cos(a + PI / 4) * 2.2, 1.6, Math.sin(a + PI / 4) * 2.2, 1.6, 2.9, 1.6, M.GREY, -a); k.statue(Math.cos(a + PI / 4) * 2.35, 4.5, Math.sin(a + PI / 4) * 2.35, 1.5, M.BRONZE, PI / 4 - a, 1); }
    k.box(0, 1.6, 4.1, 1.7, 0.9, 1.3, M.GREY); k.statue(0, 2.45, 3.9, 3.4, M.BRONZE, 0, 2); k.lathe(0, 0, [[1.9, 2.4], [1.5, 3.2], [1.15, 4.4], [1.35, 5.0], [2.5, 5.35], [3.35, 5.75], [3.5, 5.95], [3.45, 6.05], [2.9, 5.95], [0.9, 5.85]], M.GREY, 40); k.lathe(0, 0, [[1.15, 5.8], [1.0, 6.3], [0.85, 6.9], [1.05, 7.1], [1.05, 7.35], [0.7, 7.45], [0.65, 8.0], [0.9, 8.15], [0.9, 8.3], [0.01, 8.3]], M.GREY, 24); for (let q = 0; q < 8; q++) { const a = q / 8 * 6.28318; k.ball(Math.cos(a) * 0.95, 6.75, Math.sin(a) * 0.95, 0.18, 0.24, 0.18, M.BRONZE, 7); }
    k.statue(0, 8.3, 0, 3.3, M.MARBLE, 0, 1); const g = place(root, k, X, y0, Z, 'Fontaine');
    if (env.water) for (const [r, y] of [[7.5, 0.92], [5.02, 2.05], [3.2, 5.98]]) { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40).rotateX(-PI / 2), env.water); m.position.y = y; m.receiveShadow = true; g.add(m); }
    const pos = [], uv = [], ix = [], sheet = (r0, y0_, r1, y1, a0, a1, n) => { for (let q = 0; q <= n; q++) for (let v = 0; v <= 6; v++) { const t = v / 6, a = a0 + (a1 - a0) * q / n, r = r0 + (r1 - r0) * Math.sqrt(t), o = pos.length / 3; pos.push(Math.cos(a) * r, y0_ + (y1 - y0_) * t, Math.sin(a) * r); uv.push(a * r0, -t * Math.abs(y1 - y0_)); if (q < n && v < 6) ix.push(o, o + 1, o + 8, o, o + 8, o + 7); } }; sheet(3.5, 5.98, 3.85, 2.1, 0, 6.28318, 60); sheet(5.5, 2.12, 5.75, 0.94, 0, 6.28318, 72); for (let q = 0; q < 8; q++) sheet(1.2, 6.8, 3.0, 6.0, q / 8 * 6.283 - 0.05, q / 8 * 6.283 + 0.05, 2);
    const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); w.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); w.setIndex(ix); const f = new THREE.Mesh(w, fallMaterial()); f.name = 'Fontaine_eau'; g.add(f); env.push(X, Z, 8.4, 8.4, env.ground(X, Z) + 1.4); return { x: X, z: Z };
}

// --- Grue Titan ------------------------------------------------------------------------------------------------------------------------
export function buildCrane(root, env) {
    const X = -857.6, Z = 866, y0 = env.ground(X, Z), k = new Kit(); k.at(0, 0, 0, -0.35); const Y = M.YELLOW;
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { k.box(x * 5.6, -0.6, z * 5.6, 3.0, 1.2, 3.0, M.GREY); const a = [x * 5.6, 0.6, z * 5.6], m = [x * 4.7, 6.4, z * 4.7], t = [x * 1.7, 13.4, z * 1.7]; const sec = (p, s) => [[p[0] - s, p[1], p[2] - s], [p[0] + s, p[1], p[2] - s], [p[0] + s, p[1], p[2] + s], [p[0] - s, p[1], p[2] + s]]; for (const [A, B, s0, s1] of [[a, m, 1.15, 1.45], [m, t, 1.45, 1.35]]) { const P = sec(A, s0), Q = sec(B, s1); for (let q = 0; q < 4; q++) { const j = (q + 1) % 4; k.quad(P[q], P[j], Q[j], Q[q], Y, 0, null, 0, 0, [(P[q][0] + P[j][0]) / 2 - A[0], 0, (P[q][2] + P[j][2]) / 2 - A[2]]); } } }
    for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) { const mx = (ax + bx) * 2.1, mz = (az + bz) * 2.1, ry = ax === bx ? 0 : PI / 2; k.box(mx, 9.4, mz, 1.4, 4.0, 5.4, Y, ry); }
    k.drum(0, 0, 3.4, 13.0, 14.4, Y, 20); k.lathe(0, 0, [[2.05, 14.4], [2.05, 21.4], [3.3, 22.2], [3.3, 22.7]], Y, 28); k.rail(Array.from({ length: 16 }, (_, i) => [Math.cos(i / 16 * 6.283) * 3.7, Math.sin(i / 16 * 6.283) * 3.7]), 22.6, 1.05, C.IRON); k.drum(0, 0, 3.8, 22.45, 22.62, Y, 24);
    const oct = (w, d, c) => [[-w + c, -d], [w - c, -d], [w, -d + c], [w, d - c], [w - c, d], [-w + c, d], [-w, d - c], [-w, -d + c]]; k.walls(oct(2.1, 2.1, 0.7), 22.6, 36.6, Y, 0, oct(3.1, 2.7, 0.8)); k.cap(oct(3.1, 2.7, 0.8), 36.6, Y); for (const e of [-1, 1]) { k.open(0, 25.0, 2.42 * e, 1.5, 7.4, e > 0 ? 0 : PI, O.LOUVRE, M.OPEN, 0.10); k.arch(0, 25.0, 2.42 * e, 1.8, 5.6, e > 0 ? 0 : PI, 0.13, Y, true, 0.12, 5); } k.box(-3.6, 31.6, 0, 4.6, 5.0, 5.0, Y); for (const [x, z, w, ry] of [[-5.9, 0, 4.4, -PI / 2], [-3.6, 2.5, 4.0, 0], [-3.6, -2.5, 4.0, PI]]) k.open(x, 33.6, z, w, 1.5, ry, O.FOYER); k.rail(rect(-3.6, 0, 6.0, 6.4), 31.6, 1.05, C.IRON); k.box(-3.6, 31.4, 0, 6.0, 0.2, 6.4, Y);
    // Flèche en treillis : volée de 36 m, contre-flèche de 22 m
    const top = (x) => (x >= 0 ? 43.2 - 3.1 * Math.min(1, x / 36) : 43.2 - 3.4 * Math.min(1, -x / 22)), low = (x) => 37.2 + (x > 0 ? 1.7 * (x / 36) : 1.4 * (-x / 22)), wd = (x) => 2.5 - (x > 0 ? 1.3 * x / 36 : 0.6 * -x / 22), st = []; for (let x = -22; x <= 36.01; x += 58 / 20) st.push(x); for (const s of [-1, 1]) { k.tube(st.map((x) => [x, low(x), s * wd(x)]), 0.17, Y, 6); k.tube(st.map((x) => [x, top(x), s * wd(x)]), 0.17, Y, 6); st.forEach((x, i) => { k.tube([[x, low(x), s * wd(x)], [x, top(x), s * wd(x)]], 0.085, Y, 5); if (i) { const p = st[i - 1], f = i % 2; k.tube([[p, f ? low(p) : top(p), s * wd(p)], [x, f ? top(x) : low(x), s * wd(x)]], 0.085, Y, 5); } }); } st.forEach((x, i) => { for (const y of [low(x), top(x)]) k.tube([[x, y, -wd(x)], [x, y, wd(x)]], 0.075, Y, 5); if (i) { const p = st[i - 1]; k.tube([[p, low(p), -wd(p)], [x, low(x), wd(x)]], 0.06, Y, 4); k.tube([[p, top(p), wd(p)], [x, top(x), -wd(x)]], 0.06, Y, 4); } }); k.box(-20.2, 36.4, 0, 4.6, 4.2, 4.4, Y); k.box(0, 36.6, 0, 6.0, 1.0, 5.4, Y); k.box(0, 43.0, 0, 3.2, 0.5, 4.6, Y);
    k.box(29, 37.0, 0, 2.6, 1.0, 2.6, Y); for (const s of [-0.5, 0.5]) k.tube([[29 + s, 37, 0], [29 + s, 22, 0]], 0.035, M.STEEL, 5); k.box(29, 20.6, 0, 1.6, 1.5, 0.8, M.STEEL); k.tube([[29, 20.6, 0], [29, 19.8, 0], [29.5, 19.2, 0], [29.1, 18.7, 0], [28.6, 19.1, 0]], 0.13, M.STEEL, 7);
    k.at(); const g = place(root, k, X, y0, Z, 'Grue'); const b = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshBasicMaterial({ color: '#ef4444' })); b.position.set(0, 44.2, 0); g.add(b); env.light(b); for (const [x, z] of turn([[-5.6, -5.6], [5.6, -5.6], [5.6, 5.6], [-5.6, 5.6]], -0.35)) env.push(X + x, Z + z, 1.7, 1.7); return { x: X, z: Z };
}

// --- Tour des biscuits ------------------------------------------------------------------------------------------------------------------------
export function buildBiscuitTower(root, env) {
    const X = 899.2, Z = -278.6, y0 = env.ground(X, Z), k = new Kit(), b = -2, cut = (w, c) => [[-w + c, -w], [w - c, -w], [w, -w + c], [w, w - c], [w - c, w], [-w + c, w], [-w, w - c], [-w, -w + c]];
    k.prism(cut(5.0, 1.5), b, 2.2, M.GREY); k.walls(cut(4.7, 1.4), 2.2, 13.2, M.TUFF); for (const y of [7.2, 12.9]) k.cornice(cut(4.7, 1.4), y, 0.6, 0.45, M.TUFF, y > 9 ? 0.5 : 0); k.walls(cut(4.5, 1.35), 13.5, 18.0, M.TUFF); k.cornice(cut(4.5, 1.35), 17.7, 0.9, 0.8, M.TUFF, 0.5);
    for (let q = 0; q < 4; q++) { const a = q * PI / 2, s = Math.sin(a), c = Math.cos(a), at = (d) => [s * d, c * d]; let [x, z] = at(4.72); if (q === 0) { k.open(x, 0.3, z, 2.4, 4.6, a, O.OAK, M.OPEN, 0.32); } else k.open(x, 2.6, z, 2.6, 3.9, a, O.ROUND); k.arch(x, 8.4, z, 3.0, 2.6, a, 0.17, M.OCHRE, false, 0.05); k.open(x, 8.4, z, 2.8, 4.1, a, O.ROUND); [x, z] = at(4.52); k.quad([x - c * 2.9, 13.9, z + s * 2.9], [x + c * 2.9, 13.9, z - s * 2.9], [x + c * 2.9, 17.4, z - s * 2.9], [x - c * 2.9, 17.4, z + s * 2.9].map((v) => v), M.OCHRE, 1, [-2.9, 0, 2.9, 0, 2.9, 3.5, -2.9, 3.5], 0, 0, [s, 0, c]); const e = a + PI / 4, ex = Math.sin(e), ez = Math.cos(e); k.quad([ex * 5.62 - ez * 0.85, 2.9, ez * 5.62 + ex * 0.85], [ex * 5.62 + ez * 0.85, 2.9, ez * 5.62 - ex * 0.85], [ex * 5.62 + ez * 0.85, 12.2, ez * 5.62 - ex * 0.85], [ex * 5.62 - ez * 0.85, 12.2, ez * 5.62 + ex * 0.85], q % 2 ? M.OCHRE : M.BLUE, 1, [-0.85, 0, 0.85, 0, 0.85, 9.3, -0.85, 9.3], 0, 0, [ex, 0, ez]); k.statue(ex * 5.3, 18.6, ez * 5.3, 2.6, M.OCHRE, e, 1); }
    // Grande lanterne bombée à quatre baies, puis petit campanile, coupole bleue et aiguille
    const D = [[4.3, 18.6], [4.35, 19.2], [4.15, 21.5], [3.65, 24.0], [2.75, 26.4], [1.95, 27.8], [1.75, 28.4]]; k.lathe(0, 0, D, M.TUFF, 32); for (let q = 0; q < 8; q++) { const a = q / 8 * 6.28318 + PI / 8; k.tube(D.map(([r, y]) => [Math.cos(a) * (r + 0.12), y, Math.sin(a) * (r + 0.12)]), 0.23, M.OCHRE, 7); k.ball(Math.cos(a) * 2.2, 28.0, Math.sin(a) * 2.2, 0.3, 0.38, 0.3, M.GOLD, 8); }
    for (let q = 0; q < 4; q++) { const a = q * PI / 2 , n = 8, bay = (t, v) => { const y = 19.5 + v * (4.6 + 1.2 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))), r = D.reduce((R, [r0, yy], i) => (i && y <= yy && y >= D[i - 1][1] ? D[i - 1][0] + (r0 - D[i - 1][0]) * (y - D[i - 1][1]) / (yy - D[i - 1][1]) : R), 4.3) + 0.10, an = a + (t - 0.5) * 0.62; return [Math.cos(an) * r, y, Math.sin(an) * r]; }; for (let i = 0; i < n; i++) for (let j = 0; j < 5; j++) { const P = [bay(i / n, j / 5), bay((i + 1) / n, j / 5), bay((i + 1) / n, (j + 1) / 5), bay(i / n, (j + 1) / 5)]; k.quad(...P, M.OPEN, O.FOYER, [i * 0.34 - 1.36, j * 1.1, i * 0.34 - 1.02, j * 1.1, i * 0.34 - 1.02, j * 1.1 + 1.1, i * 0.34 - 1.36, j * 1.1 + 1.1], 2.8, 6.4, [Math.cos(a), 0.2, Math.sin(a)]); } const rim = []; for (let i = 0; i <= 16; i++) rim.push(bay(i / 16, 1)); k.tube([bay(0, 0), ...rim, bay(1, 0)], 0.17, M.GOLD, 7); k.rail([bay(0, 0), bay(1, 0)].map(([x, , z]) => [x * 1.04, z * 1.04]), 19.5, 1.0, C.IRON, false); }
    k.lathe(0, 0, [[1.75, 28.4], [2.3, 28.7], [2.3, 29.0], [1.5, 29.1]], M.OCHRE, 20); for (let q = 0; q < 8; q++) { const a = q / 8 * 6.28318; k.tube([[Math.cos(a) * 1.4, 29.0, Math.sin(a) * 1.4], [Math.cos(a) * 1.4, 31.6, Math.sin(a) * 1.4]], 0.15, M.TUFF, 8); } k.drum(0, 0, 1.05, 29.0, 31.6, M.STEEL, 14); k.lathe(0, 0, [[1.55, 31.6], [1.85, 31.8], [1.85, 32.0], [1.55, 32.1]], M.TUFF, 20); k.lathe(0, 0, [[1.55, 32.1], [1.5, 32.7], [1.15, 33.4], [0.55, 33.9], [0.35, 34.1]], M.BLUE, 24); k.drum(0, 0, 0.35, 34.0, 34.5, M.GOLD, 12); k.box(0, 34.5, 0, 1.3, 1.3, 1.3, M.RED, 0.4); for (let q = 0; q < 4; q++) { const a = 0.4 + q * PI / 2; k.tube([[Math.sin(a) * 0.66, 35.15, Math.cos(a) * 0.66], [Math.sin(a) * 0.72, 35.15, Math.cos(a) * 0.72]], 0.42, M.GOLD, 16); } k.cone(0, 0, 0.95, 35.8, 36.8, M.RED, 4, 0.385); k.tube([[0, 36.6, 0], [0, 41.4, 0]], (t) => 0.09 - 0.07 * t, M.STEEL, 6);
    // Ancienne manufacture attenante, en pierre et ardoise
    k.box(19, b, 3, 28, 9.4 - b, 13, M.TUFF); k.cornice(rect(19, 3, 28, 13), 9.1, 0.5, 0.35); k.gable(19, 3, 28.8, 14, 9.6, 14.6, 0, M.SLATE); for (let q = 0; q < 8; q++) { const x = 7 + q * 3.45; for (const [z, ry] of [[9.5, 0], [-3.5, PI]]) { k.open(x, 1.2, z, 1.6, 2.7, ry, O.SASH); k.open(x, 5.4, z, 1.5, 2.5, ry, O.SASH); k.box(x, 4.1, z, 2.1, 0.22, 0.34, M.TUFF); } } for (const x of [12, 25]) { k.box(x, 11, 3, 1.4, 5.2, 0.9, M.BRICK); }
    place(root, k, X, y0, Z, 'TourBiscuits'); env.push(X, Z, 5.3, 5.3); env.push(X + 19, Z + 3, 14.2, 6.7); return { x: X, z: Z };
}

// --- Basilique Saint-Nicolas (néogothique, flèche de 85 m), sur son emprise IGN -----------------------------------------------
export function buildSaintNicolas(root, env) {
    const X = -5.5, Z = -320, y0 = env.ground(X, -282), k = new Kit(), b = -4;
    // repère : +Z vers la tour (sud), -Z vers l'abside ; nef x ±5.6
    const nave = 5.6, aisle = 15.6, eave = 21.5, wall = 13;
    k.box(0, b, 4.5, nave * 2, eave - b, 54, M.TUFF); k.gable(0, 4.5, 54.6, nave * 2 + 1, eave, eave + 9, PI / 2, M.SLATE);
    k.cornice(rect(0, 4.5, nave * 2, 54), eave - 0.4, 0.55, 0.4); k.rail(rect(0, 4.5, nave * 2 + 0.8, 54.8), eave + 0.15, 1.2, C.TRACERY);
    for (const e of [-1, 1]) {
        k.box(e * (nave + aisle) / 2, b, 16.5, aisle - nave, wall - b, 29, M.TUFF);
        k.quad([e * aisle, wall, 2], [e * aisle, wall, 31], [e * nave, wall + 4.6, 31], [e * nave, wall + 4.6, 2], M.SLATE, 0, null, 0, 0, [0, 1, 0]);
        k.cornice(rect(e * (nave + aisle) / 2, 16.5, aisle - nave, 29), wall - 0.35, 0.45, 0.32);
        for (let z = 4.5; z <= 30; z += 5.4) {
            const px = e * (aisle + 0.7); k.box(px, b, z, 1.4, 12 - b, 1.3, M.TUFF); k.pinnacle(e * (aisle + 0.5), z, 12, 5.4, 0.9);
            k.tube([[e * aisle, 13.6, z], [e * (nave + 2.5), 17.6, z], [e * nave, 19.6, z]], 0.3, M.TUFF, 6); k.pinnacle(e * (nave + 0.2), z, eave, 3.4, 0.55);
            if (z < 28) { k.open(e * aisle, 3.0, z + 2.7, 2.5, 8.2, e * PI / 2, O.GOTHIC); k.arch(e * aisle, 3.0, z + 2.7, 2.8, 5.8, e * PI / 2, 0.14, M.TUFF, true, 0.04, 5); k.open(e * nave, 14.8, z + 2.7, 2.7, 6.0, e * PI / 2, O.GOTHIC); }
        }
        // bras du transept et leurs pignons
        k.box(e * 11, b, -8, 11.5, 20 - b, 11, M.TUFF); k.gable(e * 11, -8, 12, 11.8, 20, 28, 0, M.SLATE);
        k.open(e * 16.75, 6.5, -8, 6.2, 12.5, e * PI / 2, O.GOTHIC); k.arch(e * 16.75, 6.5, -8, 6.7, 7.2, e * PI / 2, 0.22, M.TUFF, true, 0.05); for (const dz of [-6, 6]) { k.box(e * 16.6, b, -8 + dz, 1.6, 22 - b, 1.6, M.TUFF); k.pinnacle(e * 16.6, -8 + dz, 22, 6.5, 1.0); }
        k.open(e * 16.75, 22.0, -8, 2.2, 2.2, e * PI / 2, O.GOTHIC);
    }
    // chœur et abside à chapelles rayonnantes (au nord)
    k.box(0, b, -29, nave * 2, eave - b, 13.5, M.TUFF); k.gable(0, -29, 13.8, nave * 2 + 1, eave, eave + 9, PI / 2, M.SLATE);
    k.lathe(0, -35.6, [[nave, b], [nave, eave]], M.TUFF, 9, 0, PI, 2 * PI); k.lathe(0, -35.6, [[nave + 0.5, eave], [0.05, eave + 9]], M.SLATE, 9, 0, PI, 2 * PI);
    k.lathe(0, -30, [[15.4, b], [15.4, 10.5], [15.8, 10.8]], M.TUFF, 12, 0, PI, 2 * PI); k.lathe(0, -30, [[15.8, 10.8], [nave + 0.8, 15]], M.SLATE, 12, 0, PI, 2 * PI);
    for (let q = 0; q < 7; q++) { const a = PI + (q + 0.5) / 7 * PI, c = Math.cos(a), s = Math.sin(a); k.open(c * 15.2, 2.4, -30 + s * 15.2, 2.4, 6.8, PI / 2 - a, O.GOTHIC, M.OPEN, 0.3); k.box(Math.cos(a + PI / 14) * 16, b, -30 + Math.sin(a + PI / 14) * 16, 1.1, 11 - b, 1.1, M.TUFF, -a); k.pinnacle(Math.cos(a + PI / 14) * 16, -30 + Math.sin(a + PI / 14) * 16, 11, 4.4, 0.75); k.open(c * 5.45, 13.6, -35.6 + s * 5.45, 1.6, 6.2, PI / 2 - a, O.GOTHIC, M.OPEN, 0.18); }
    // tour-porche et flèche à crochets : 85 m
    const tz = 32.5, W = 5.6;
    k.box(0, b, tz, W * 2, 47 - b, W * 2, M.TUFF);
    for (const y of [15, 27, 46.4]) k.cornice(rect(0, tz, W * 2, W * 2), y, 0.6, 0.5);
    for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { for (const [y, h, s] of [[b, 15 - b, 2.4], [15, 12, 2.0], [27, 20, 1.6]]) k.box(ox * W, y, tz + oz * W, s, h, s, M.TUFF); k.pinnacle(ox * W, tz + oz * W, 47, 15, 1.9); }
    for (const [ry, ox, oz] of [[0, 0, 1], [PI, 0, -1], [PI / 2, 1, 0], [-PI / 2, -1, 0]]) { for (const d of [-2.2, 2.2]) { const x = ox * W + (oz ? d : 0), z = tz + oz * W + (ox ? d : 0); k.open(x, 30, z, 2.7, 13.5, ry, O.LOUVRE); k.arch(x, 30, z, 3.0, 10.5, ry, 0.18, M.TUFF, true, 0.06, 5); } k.open(ox * W, 17, tz + oz * W, 3.6, 8, ry, O.GOTHIC); }
    k.quad([-4.6, 47, tz + W + 0.1], [4.6, 47, tz + W + 0.1], [0, 56, tz + W + 0.1], [0, 56, tz + W + 0.1], M.CUT, C.GABLE, [-4.6, 0, 4.6, 0, 0, 9, 0, 9], 9.2, 9, [0, 0, 1]);
    k.open(0, 0.2, tz + W, 5.0, 8.6, 0, O.GOTHIC, M.TUFF); k.quad([-2.3, 0.2, tz + W + 0.12], [2.3, 0.2, tz + W + 0.12], [2.3, 5.4, tz + W + 0.12], [-2.3, 5.4, tz + W + 0.12], M.OPEN, O.RED, [-2.3, 0, 2.3, 0, 2.3, 5.2, -2.3, 5.2], 4.6, 5.2, [0, 0, 1]);
    for (let q = 0; q < 6; q++) k.arch(0, 0.2, tz + W + 0.25 + q * 0.33, 5.4 + q * 0.62, 5.4 + q * 0.1, 0, 0.17, M.TUFF, true, 0, 6);
    for (const s of [-1, 1]) for (let q = 0; q < 3; q++) k.statue(s * (2.75 + q * 0.34), 2.2, tz + W + 0.45 + q * 0.5, 1.8, M.TUFF, 0);
    const spire = [[W * 0.95, 47], [W * 0.88, 50], [0.35, 82.5]]; k.lathe(0, tz, spire, M.TUFF, 8);
    for (let q = 0; q < 8; q++) { const a = q / 8 * 6.28318; k.tube([[Math.cos(a) * W * 0.9, 50, tz + Math.sin(a) * W * 0.9], [Math.cos(a) * 0.4, 82.4, tz + Math.sin(a) * 0.4]], 0.17, M.TUFF, 5); for (let s = 1; s < 11; s++) { const t = s / 11, r = W * 0.9 * (1 - t) + 0.4 * t; k.ball(Math.cos(a) * (r + 0.18), 50 + t * 32.4, tz + Math.sin(a) * (r + 0.18), 0.22 - t * 0.08, 0.3, 0.22 - t * 0.08, M.TUFF, 5); } k.open(Math.cos(a + PI / 8) * 3.9, 56, tz + Math.sin(a + PI / 8) * 3.9, 0.9, 3.4, PI / 2 - a - PI / 8, O.LOUVRE, M.OPEN, 0.12); }
    k.ball(0, 83, tz, 0.5, 0.6, 0.5, M.GOLD, 10); k.tube([[0, 83.2, tz], [0, 86, tz]], 0.09, M.GOLD, 6); k.tube([[-0.7, 85.2, tz], [0.7, 85.2, tz]], 0.08, M.GOLD, 6);
    place(root, k, X, y0, Z, 'SaintNicolas'); collidePoly(env.push, X, Z, [[-17, -46], [17, -46], [17, 39], [-17, 39]]); return { x: X, z: Z };
}

// --- Passage Pommeraye : immeuble d'angle, portails sculptés aux deux issues et grande verrière -------------------------------------
const POMMERAYE = [[-207, -127], [-207, -100], [-201, -99], [-193, -110], [-182, -100], [-159, -91], [-152, -82], [-141, -81], [-132, -81], [-116, -73], [-111, -88], [-129, -93], [-146, -109], [-147, -113], [-141, -108], [-142, -124], [-156, -127], [-162, -113], [-204, -132]];
export function buildPommeraye(root, env) {
    const X = -157, Z = -105, y0 = env.ground(X, -75), k = new Kit(), P = POMMERAYE.map(([x, z]) => [x - X, z - Z]), H = 17.4, b = -4;
    k.walls(P, b, H, M.TUFF); k.cornice(P, H - 0.35, 0.65, 0.5, M.TUFF, 0.7); k.cornice(P, 4.9, 0.4, 0.3);
    const signed = P.reduce((s, [x, z], i) => { const [a, c] = P[(i + 1) % P.length]; return s + x * c - a * z; }, 0);
    P.forEach((p, i) => {
        const q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 3.4) return;
        const s = Math.sign(signed), nx = (q[1] - p[1]) / L * s, nz = -(q[0] - p[0]) / L * s, ry = dirY(nx, nz), n = Math.floor((L - 1) / 2.7);
        for (let c = 0; c < n; c++) { const t = (c + 0.5) / n, x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t;
            k.open(x, 0.3, z, 2.1, 4.0, ry, O.FOYER); for (let f = 0; f < 3; f++) { const y = 5.9 + f * 3.8; k.open(x, y, z, 1.25, 2.6, ry, O.SASH); k.box(x + nx * 0.18, y + 2.65, z + nz * 0.18, 1.7, 0.22, 0.34, M.TUFF, ry); } }
    });
    // les deux issues monumentales : trois arches, statues, fronton à horloge
    for (const [a, c] of [[[-207, -127], [-207, -100]], [[-116, -73], [-111, -88]]]) {
        const ax = a[0] - X, az = a[1] - Z, cx = c[0] - X, cz = c[1] - Z, L = Math.hypot(cx - ax, cz - az), mx = (ax + cx) / 2, mz = (az + cz) / 2; let nx = (cz - az) / L, nz = -(cx - ax) / L;
        const inside = (x, z) => { let k2 = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) k2 = !k2; return k2; };
        if (inside(mx + nx, mz + nz)) { nx = -nx; nz = -nz; }
        const ry = dirY(nx, nz), tx = Math.cos(ry), tz = -Math.sin(ry), at = (u, o) => [mx + tx * u + nx * o, mz + tz * u + nz * o];
        let [x, z] = at(0, 0.35); k.box(x, b, z, 11.4, 15.6 - b, 0.5, M.TUFF, ry);
        for (const u of [-3.7, 0, 3.7]) { const w = u ? 2.6 : 3.4, sp = u ? 4.4 : 5.4; [x, z] = at(u, 0.62); k.open(x, 0.1, z, w, sp + w / 2, ry, O.ROUND, M.TUFF, 0.01); k.open(x, 0.1, z, w - 0.5, sp, ry, O.FOYER, M.OPEN, 0.05); k.arch(x, 0.1, z, w + 0.2, sp, ry, 0.22, M.TUFF, false, 0.06, 6); k.open(x, 8.4, z, w - 0.6, 3.9, ry, O.ROUND, M.OPEN, 0.05); k.arch(x, 8.4, z, w - 0.35, 2.9, ry, 0.15, M.TUFF, false, 0.08, 5); }
        for (const u of [-5.4, -1.85, 1.85, 5.4]) { [x, z] = at(u, 0.85); k.column(x, z, 0.1, 7.2, 0.24, 2, ry); k.box(x, 7.2, z, 0.75, 0.5, 0.7, M.TUFF, ry); k.statue(x, 7.7, z, 2.1, M.MARBLE, ry, u > 0 ? 1 : 0); k.column(x, z, 10.2, 13.6, 0.17, 1, ry); }
        [x, z] = at(0, 0.7); k.box(x, 13.6, z, 11.8, 0.7, 0.9, M.TUFF, ry); k.box(x, 7.0, z, 11.6, 0.3, 0.8, M.TUFF, ry);
        const g = (u, y, o) => { const [gx, gz] = at(u, o); return [gx, y, gz]; }; k.quad(g(-4.2, 14.3, 0.65), g(4.2, 14.3, 0.65), g(0, 17.9, 0.65), g(0, 17.9, 0.65), M.TUFF, 0, null, 0, 0, [nx, 0, nz]);
        k.tube([g(-4.4, 14.3, 0.75), g(0, 18.1, 0.75), g(4.4, 14.3, 0.75)], 0.2, M.TUFF, 6); [x, z] = at(0, 0.72); k.tube([[x, 15.6, z], [x + nx * 0.16, 15.6, z + nz * 0.16]], 0.75, M.MARBLE, 20); k.tube([[x + nx * 0.18, 15.6, z + nz * 0.18], [x + nx * 0.2, 16.05, z + nz * 0.2]], 0.035, M.STEEL, 5); k.statue(x, 18.2, z, 1.9, M.MARBLE, ry, 1);
    }
    // grande verrière à deux pans au-dessus de la galerie
    const ax = 0.89, az = 0.456; for (const [cx, cz, len, wid, y] of [[-163, -105, 24, 7.6, H + 2.2], [-135, -91, 30, 4.6, H + 1.0]]) {
        const u = (s, t, h) => [cx - X + ax * s - az * t, h, cz - Z + az * s + ax * t];
        for (const e of [-1, 1]) { k.quad(u(-len / 2, e * wid / 2, y), u(len / 2, e * wid / 2, y), u(len / 2, 0, y + wid * 0.3), u(-len / 2, 0, y + wid * 0.3), M.OPEN, O.FOYER, [-len / 2, 0, len / 2, 0, len / 2, 3.2, -len / 2, 3.2], len, 3.2, [-az * e, 1, ax * e]); }
        for (const e of [-len / 2, len / 2]) k.quad(u(e, -wid / 2, y), u(e, wid / 2, y), u(e, 0, y + wid * 0.3), u(e, 0, y + wid * 0.3), M.OPEN, O.FOYER, [-wid / 2, 0, wid / 2, 0, 0, 2.4, 0, 2.4], wid, 2.4, [ax * Math.sign(e), 0, az * Math.sign(e)]);
        k.tube([u(-len / 2, 0, y + wid * 0.3 + 0.05), u(len / 2, 0, y + wid * 0.3 + 0.05)], 0.11, M.LEAD, 6);
    }
    place(root, k, X, y0, Z, 'Pommeraye'); collidePoly(env.push, X, Z, P); return { x: X, z: Z };
}

// --- Gare : mezzanine de Rudy Ricciotti au-dessus des voies, piliers arborescents et toiture blanche ----------------------------------
export function buildStation(root, env) {
    const A = [1138, -481], B = [1171, -325], X = (A[0] + B[0]) / 2, Z = (A[1] + B[1]) / 2, y0 = env.ground(X, Z), k = new Kit(), L = Math.hypot(B[0] - A[0], B[1] - A[1]), ry = dirY(B[0] - A[0], B[1] - A[1]), W = 24;
    k.at(0, 0, 0, ry); const floor = 7.4;
    k.box(0, floor - 0.9, 0, W - 3, 0.9, L - 4, M.MARBLE, 0, M.FLOOR);
    for (const e of [-1, 1]) { const x = e * (W / 2 - 1.6); for (let z = -L / 2 + 2; z < L / 2 - 5; z += 6) { k.open(x, floor, z + 3, 5.7, 4.1, e * PI / 2, O.FOYER); k.tube([[x, floor, z], [x, floor + 4.3, z]], 0.11, M.STEEL, 6); } k.rail([[e * (W / 2 - 1.4), -L / 2 + 2], [e * (W / 2 - 1.4), L / 2 - 2]], floor, 1.1, C.IRON, false); }
    // toiture en coussins blancs, bord festonné
    for (let z = -L / 2; z < L / 2 - 0.1; z += 8) { const zc = z + 4; for (const e of [-1, 1]) k.quad([e * (W / 2 + 1), floor + 4.5, z + 0.15], [e * (W / 2 + 1), floor + 4.5, z + 7.85], [0, floor + 6.6, z + 7.85], [0, floor + 6.6, z + 0.15], M.SAIL, 0, null, 0, 0, [0, 1, 0]); k.lathe(0, zc, [[2.6, floor + 6.45], [1.8, floor + 7.05], [0.05, floor + 7.3]], M.MARBLE, 14, 0, 0, 6.29, 3.4, 1.4); k.tube([[-W / 2 - 1, floor + 4.5, z], [0, floor + 6.65, z], [W / 2 + 1, floor + 4.5, z]], 0.16, M.MARBLE, 6); }
    for (const e of [-1, 1]) k.box(e * (W / 2 + 0.8), floor + 4.25, 0, 0.8, 0.32, L, M.MARBLE);
    // piliers « arbres » : un tronc qui se ramifie sous la dalle
    for (let z = -L / 2 + 10; z <= L / 2 - 10; z += 17) for (const e of [-1, 1]) { const x = e * 6.6; k.tube([[x, -0.4, z], [x, 2.6, z]], (t) => 0.62 - 0.2 * t, M.MARBLE, 10); for (const [dx, dz] of [[-3.2, -4.6], [3.2, -4.6], [-3.2, 4.6], [3.2, 4.6]]) k.tube([[x, 2.3, z], [x + dx * 0.45, 4.2, z + dz * 0.45], [x + dx, floor - 0.85, z + dz]], (t) => 0.34 - 0.18 * t, M.MARBLE, 7); }
    // escaliers d'accès aux deux bouts
    for (const e of [-1, 1]) for (let q = 0; q < 22; q++) k.box(0, -0.5, e * (L / 2 - 2 + (22 - q) * 0.34), 7, 0.5 + (q + 1) * floor / 22, 0.34, M.GREY, 0, M.FLOOR);
    // voies ferrées et ballast sous la mezzanine
    k.at(); const g = place(root, k, X, y0, Z, 'Gare');
    const v = new Kit(), ux = 0.962, uz = -0.272;
    for (let n = -4; n <= 4; n++) {
        const off = n * 9.5, pts = [];
        for (let s = -135; s <= 215; s += 14) { const x = X + ux * s - uz * off, z = Z + uz * s + ux * off; if (x < 1395) pts.push([x - X, env.ground(x, z) - y0, z - Z]); }
        for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], c = pts[i], p = (q, o, h) => [q[0] - uz * o, q[1] + h, q[2] + ux * o];
            v.quad(p(a, -2.4, 0.06), p(c, -2.4, 0.06), p(c, 2.4, 0.06), p(a, 2.4, 0.06), M.GREY, 0, null, 0, 0, [0, 1, 0]);
            for (let t = 0; t < 1; t += 0.05) { const m = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t]; v.quad(p(m, -1.3, 0.1), [p(m, -1.3, 0.1)[0] + ux * 0.26, p(m, -1.3, 0.1)[1], p(m, -1.3, 0.1)[2] + uz * 0.26], [p(m, 1.3, 0.1)[0] + ux * 0.26, p(m, 1.3, 0.1)[1], p(m, 1.3, 0.1)[2] + uz * 0.26], p(m, 1.3, 0.1), M.BRICK, 0, null, 0, 0, [0, 1, 0]); }
            for (const o of [-0.75, 0.75]) v.tube([p(a, o, 0.2), p(c, o, 0.2)], 0.055, M.STEEL, 4); }
    }
    place(root, v, X, y0, Z, 'Voies_SNCF');
    for (let z = -L / 2 + 10; z <= L / 2 - 10; z += 17) for (const e of [-1, 1]) { const c = Math.cos(ry), s = Math.sin(ry); env.push(X + e * 6.6 * c + z * s, Z - e * 6.6 * s + z * c, 0.8, 0.8); }
    return { x: X, z: Z };
}

/** Emprises entièrement remplacées (tuiles, façades) en plus du château. */
export function insideLandmark(x, z) { return (x > -23 && x < 13 && z > -369 && z < -281) || insidePoly(POMMERAYE, x, z) || insidePoly(FABRIQUE, x, z) || insidePoly(BLOCKHAUS, x, z) || Math.hypot(x - CAROUSEL.x, z - CAROUSEL.z) < CAROUSEL.r + 1.5 || insideCastle(x, z); }
// emprise élargie de 1,5 m pour attraper les murs posés sur son contour
function insidePoly(P, x, z) {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [ax, az] = P[i], [bx, bz] = P[j], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 1.5) return true;
        if ((az > z) !== (bz > z) && x < dx * (z - az) / dz + ax) inside = !inside;
    }
    return inside;
}
