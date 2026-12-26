import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Tour 44, d'après la tour d'avant travaux : trame brun sombre de 12 travées par face, meneaux bleu nuit, angles rentrants
 * bardés de crème, étage technique et bardage brun en retrait, double réservoir blanc, paraboles et antennes.
 * Emprises au sol réelles (OpenStreetMap et IGN BD TOPO), socle sur la pente de la place. Aucune enseigne.
 */
const CX = -26.83, CZ = -554.77, ANG = 2.4385; // centre et orientation du fût
const SHAFT = [[-10.95, 13.5], [11.1, 13.5], [11.1, 10.95], [13.95, 10.95], [13.95, -10.95], [11.1, -10.95], [11.1, -13.6], [-10.95, -13.6], [-10.95, -10.95], [-13.95, -10.95], [-13.95, 10.95], [-10.95, 10.95]];
const BASE = [[4.83, -22.03], [-25.47, 3.57], [-22.67, 7.17], [-23.47, 8.27], [-2.57, 36.77], [23.93, 13.47], [34.83, 4.07], [36.23, 2.37], [36.93, -0.13], [39.33, -2.63], [36.73, -10.63]];
const FLOOR = 3.48, FLOORS = 31, _night = { value: 0 };
export const TOWER_CENTER = { x: CX, z: CZ };

const toWorld = ([x, z]) => [x * Math.cos(ANG) - z * Math.sin(ANG), x * Math.sin(ANG) + z * Math.cos(ANG)];
const signed = (P) => P.reduce((s, [x, z], i) => { const [a, b] = P[(i + 1) % P.length]; return s + x * b - a * z; }, 0);

/** Accumule murs et dalles ; uv en mètres (abscisse centrée sur la face, hauteur), aK = [famille, largeur de la face]. */
class Build {
    constructor() { this.p = []; this.n = []; this.u = []; this.k = []; this.i = []; }
    quad(a, b, c, d, n, uv, kind, w) { const o = this.p.length / 3; this.p.push(...a, ...b, ...c, ...d); for (let q = 0; q < 4; q++) { this.n.push(...n); this.k.push(kind, w); } this.u.push(...uv); const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], x = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; if (x[0] * n[0] + x[1] * n[1] + x[2] * n[2] > 0) this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); else this.i.push(o, o + 2, o + 1, o, o + 3, o + 2); }
    walls(P, y0, y1, kind, v0 = 0) { const s = Math.sign(signed(P)); P.forEach((a, i) => { const b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) return; const n = [(b[1] - a[1]) / L * s, 0, -(b[0] - a[0]) / L * s], k = typeof kind === 'function' ? kind(L, i) : kind; this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], n, [-L / 2, v0, L / 2, v0, L / 2, v0 + y1 - y0, -L / 2, v0 + y1 - y0], k, L); }); }
    cap(P, y, kind, up = 1) { const o = this.p.length / 3, T = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), []); for (const [x, z] of P) { this.p.push(x, y, z); this.n.push(0, up, 0); this.u.push(x, z); this.k.push(kind, 0); } for (const [a, b, c] of T) { const A = P[a], B = P[b], C = P[c], ny = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]); if (ny * up > 0) this.i.push(o + a, o + b, o + c); else this.i.push(o + a, o + c, o + b); } }
    prism(P, y0, y1, kind, top = kind) { this.walls(P, y0, y1, kind); this.cap(P, y1, top); }
    box(x0, x1, y0, y1, z0, z1, kind) { const P = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(toWorld); this.prism(P, y0, y1, kind); this.cap(P, y0, kind, -1); }
    geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(this.k, 2)); g.setIndex(this.i); return g; }
}

// Familles : 0 mur-rideau, 1 crème nervuré, 2 brun nervuré, 3 blanc nervuré, 4 vitrage en bandeau, 5 socle, 6 béton clair, 7 toiture, 8 métal sombre
function material() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 });
    m.onBeforeCompile = (s) => {
        s.uniforms.uNight = _night;
        s.vertexShader = 'attribute vec2 aK; varying vec2 vT; flat varying vec2 vK; varying vec3 vPw;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vT = uv; vK = aK; vPw = position;');
        s.fragmentShader = `varying vec2 vT; flat varying vec2 vK; varying vec3 vPw; uniform float uNight; float gRo; float gMe; vec3 gEm;
            float th(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
            float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(th(i), th(i+vec2(1,0)), f.x), mix(th(i+vec2(0,1)), th(i+vec2(1,1)), f.x), f.y); }
            float bd(float x, float h){ float w = max(fwidth(x), 1e-4); return 1.0 - smoothstep(h - w, h + w, abs(x)); }
            vec3 rib(vec3 c, float x, float p){ float w = clamp(1.4 - fwidth(x) / p * 2.2, 0.0, 1.0), f = abs(fract(x / p) - 0.5) * 2.0; return c * mix(0.93, 0.70 + 0.42 * smoothstep(0.20, 0.55, f), w); }
            ` + s.fragmentShader.replace('#include <color_fragment>', `
            { vec2 t = vT; float K = vK.x, W = vK.y; vec3 c = vec3(0.4); gRo = 0.6; gMe = 0.05; gEm = vec3(0.0); float dirt = tn(vec2(t.x * 0.5, t.y * 0.06)) * 0.6 + tn(t * 0.35) * 0.4;
              if (K < 0.5) {
                  float n = 12.0, bw = W / n, bx = (t.x + W * 0.5) / bw, id = floor(bx), x = (fract(bx) - 0.5) * bw, fl = floor(t.y / ${FLOOR.toFixed(2)}), y = t.y - fl * ${FLOOR.toFixed(2)};
                  vec2 cell = vec2(id + floor(vPw.x * 0.02) * 7.0, fl) + floor(W * 3.0); float h = th(cell * 1.7 + 3.1), h2 = th(cell * 2.3 + 9.7);
                  c = vec3(0.074, 0.056, 0.049) * mix(0.82, 1.18, dirt) * (0.95 + 0.1 * h);                         // allège brune
                  float win = bd(y - 2.42, 0.83) * bd(x, bw * 0.5 - 0.20), frame = max(bd(abs(y - 2.42) - 0.86, 0.035), max(bd(x, 0.028), bd(abs(x) - bw * 0.5 + 0.17, 0.035))) * bd(y - 2.42, 0.90);
                  vec3 glass = mix(vec3(0.030, 0.038, 0.046), vec3(0.075, 0.088, 0.100), h2 * 0.6);
                  float drop = h < 0.13 ? 1.0 : (h < 0.40 ? 0.18 + h2 * 0.45 : 0.0), blind = step(3.25 - y, drop * 1.66); glass = mix(glass, vec3(0.40, 0.39, 0.35) * (0.8 + 0.3 * h2), blind * 0.86);
                  c = mix(c, glass, win); gRo = mix(0.72, mix(0.10, 0.40, blind), win); c = mix(c, vec3(0.105, 0.072, 0.045), frame * 0.8);
                  float lit = step(0.62, th(cell + 21.0)) ; vec3 lamp = mix(vec3(1.0, 0.82, 0.55), vec3(0.80, 0.92, 1.0), step(0.55, h2)); gEm = lamp * win * lit * uNight * (0.42 + 0.5 * h) * mix(1.0, 0.55, blind) * mix(0.75, 1.15, smoothstep(1.6, 3.2, y));
                  c *= 1.0 - 0.35 * bd(y - 0.02, 0.03);
              } else if (K < 1.5) { c = rib(vec3(0.62, 0.555, 0.415), t.y, 0.42) * mix(0.84, 1.06, dirt); gRo = 0.62; }
              else if (K < 2.5) { c = rib(vec3(0.098, 0.043, 0.026), t.x, 0.62) * mix(0.75, 1.15, dirt); gRo = 0.5; }
              else if (K < 3.5) { c = rib(vec3(0.66, 0.655, 0.62), t.x, 0.55) * mix(0.82, 1.05, dirt); c *= 1.0 - 0.18 * bd(fract(t.y / 2.9) * 2.9, 0.03); gRo = 0.5; }
              else if (K < 4.5) { float x = abs(fract(t.x / 1.85) - 0.5) * 1.85, mu = bd(x, 0.045); c = mix(vec3(0.030, 0.042, 0.055), vec3(0.015, 0.018, 0.024), mu); gRo = mix(0.07, 0.5, mu); gEm = vec3(1.0, 0.84, 0.6) * (1.0 - mu) * uNight * 0.30 * step(0.35, th(vec2(floor(t.x / 1.85), W))); }
              else if (K < 5.5) { // socle : quatre niveaux comptés depuis la terrasse
                  float d = -t.y, lv = floor(d / 4.3), y = d - lv * 4.3, bay = 3.1, x = (fract(t.x / bay) - 0.5) * bay, h = th(vec2(floor(t.x / bay) + W, lv));
                  c = vec3(0.40, 0.385, 0.35) * mix(0.70, 1.08, dirt); c *= 1.0 - 0.22 * bd(fract(t.x / bay) * bay, 0.012); gRo = 0.8;
                  float open = lv < 0.5 ? bd(y - 2.55, 1.05) : (lv < 3.5 ? bd(y - 2.35, 1.45) : 0.0), g = open * bd(x, bay * 0.5 - 0.19); float mu = max(bd(x, 0.03), bd(y - 1.75, 0.035));
                  vec3 gl = mix(vec3(0.028, 0.036, 0.042), vec3(0.09, 0.085, 0.075), h * 0.5); c = mix(c, vec3(0.03, 0.03, 0.034), open * 0.9); c = mix(c, mix(gl, vec3(0.04, 0.035, 0.03), mu), g); gRo = mix(gRo, 0.08, g * (1.0 - mu));
                  gEm = mix(vec3(1.0, 0.80, 0.52), vec3(0.9, 0.95, 1.0), step(0.7, h)) * g * (1.0 - mu) * step(0.30, h) * (0.02 + 0.55 * uNight) * mix(1.2, 0.5, smoothstep(1.0, 3.8, y));
              } else if (K < 6.5) { c = vec3(0.50, 0.485, 0.445) * mix(0.72, 1.06, dirt); gRo = 0.8; }
              else if (K < 7.5) { vec2 q = abs(fract(t / 1.0) - 0.5); c = vec3(0.27, 0.262, 0.245) * mix(0.8, 1.12, tn(t * 0.7)) * (1.0 - 0.2 * max(bd(0.5 - q.x, 0.02), bd(0.5 - q.y, 0.02))); gRo = 0.9; }
              else { c = vec3(0.018, 0.022, 0.030); gRo = 0.45; gMe = 0.4; }
              diffuseColor.rgb = c; }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRo;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMe;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEm;');
    };
    m.customProgramCacheKey = () => 'tour-bretagne'; setupMaterialForCsm(m); return m;
}

const inset = (P, d) => { const s = Math.sign(signed(P)), n = P.length; return P.map((b, i) => { const a = P[(i + n - 1) % n], c = P[(i + 1) % n], e = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [-(q[1] - p[1]) / l * s, (q[0] - p[0]) / l * s]; }, u = e(a, b), v = e(b, c), k = 1 / Math.max(0.35, 1 + u[0] * v[0] + u[1] * v[1]); return [b[0] + (u[0] + v[0]) * k * d, b[1] + (u[1] + v[1]) * k * d]; }); };

export function buildTour(root, ground, pushCol, addLight) {
    const high = Math.max(...BASE.map(([x, z]) => ground(CX + x, CZ + z))), low = Math.min(...BASE.map(([x, z]) => ground(CX + x, CZ + z)));
    const B = new Build(), foot = SHAFT.map(toWorld), T = high + 7.8, y0 = T + 3.7, roof = y0 + FLOOR * FLOORS;
    // Socle sur la pente, terrasse dallée et garde-corps
    B.walls(BASE, low - 3, T, 5, low - 3 - T); const rim = inset(BASE, -0.55); B.prism(rim, T, T + 0.45, 6, 6); B.cap(rim, T, 6, -1); B.cap(inset(BASE, 0.25), T + 0.47, 7); 
    // Rez-de-dalle en retrait, puis large dalle claire sous le fût
    B.walls(inset(foot, 1.9), T + 0.4, y0, 4); const skirt = inset(foot, -1.7); B.prism(skirt, y0 - 0.75, y0 - 0.1, 6, 6); B.cap(skirt, y0 - 0.75, 6, -1);
    // Fût : grandes faces en mur-rideau, angles rentrants crème
    B.walls(foot, y0 - 0.1, roof, (L) => (L > 10 ? 0 : 1), -0.1); B.cap(foot, roof, 7);
    for (const [ax, az, bx, bz, nx, nz] of [[-10.95, 13.5, 11.1, 13.5, 0, 1], [-10.95, -13.6, 11.1, -13.6, 0, -1], [13.95, -10.95, 13.95, 10.95, 1, 0], [-13.95, -10.95, -13.95, 10.95, -1, 0]]) for (let i = 0; i <= 12; i++) { const x = ax + (bx - ax) * i / 12, z = az + (bz - az) * i / 12, w = i % 12 ? 0.13 : 0.2; B.box(Math.min(x - w * Math.abs(nz) , x + nx * 0.3) - 0.001, Math.max(x + w * Math.abs(nz), x + nx * 0.3) + 0.001, y0 - 0.1, roof + 0.5, Math.min(z - w * Math.abs(nx), z + nz * 0.3) - 0.001, Math.max(z + w * Math.abs(nx), z + nz * 0.3) + 0.001, 8); }
    B.walls(inset(foot, 0.02), roof, roof + 0.9, 8); B.walls([...inset(foot, 0.35)].reverse(), roof, roof + 0.9, 8);
    // Couronne : étage vitré, corniche claire, bardage brun décalé, double réservoir blanc
    const oct = (r, c) => [[-r, -r + c], [-r + c, -r], [r - c, -r], [r, -r + c], [r, r - c], [r - c, r], [-r + c, r], [-r, r - c]].map(toWorld);
    B.prism(oct(11.4, 2.6), roof, roof + 3.6, 4, 7); B.prism(oct(12.0, 2.8), roof + 3.6, roof + 4.5, 6, 7);
    B.box(-9.8, 7.6, roof + 4.5, roof + 13.2, -8.4, 8.8, 2); B.box(7.6, 10.4, roof + 4.5, roof + 10.2, -6.5, 5.0, 8);
    B.box(-3.6, -0.35, roof + 13.2, roof + 23.0, -3.2, 3.4, 3); B.box(0.35, 3.6, roof + 13.2, roof + 23.0, -3.2, 3.4, 3); B.box(-0.36, 0.36, roof + 13.2, roof + 22.4, -2.4, 2.6, 8);
    const g = new THREE.Group(); g.name = 'Tour44'; g.position.set(CX, 0, CZ); const main = new THREE.Mesh(B.geometry(), material()); main.name = 'Tour44_corps'; g.add(main);
    // Garde-corps, paraboles, antennes
    const steel = new THREE.MeshStandardMaterial({ color: '#c9cac6', roughness: 0.45, metalness: 0.35 }), dish = new THREE.MeshStandardMaterial({ color: '#8f4a3c', roughness: 0.6, side: THREE.DoubleSide }), pale = new THREE.MeshStandardMaterial({ color: '#dcdbd4', roughness: 0.55, side: THREE.DoubleSide }), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const bar = (a, b, r, mat = steel) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(D), 6), mat); m.quaternion.setFromUnitVectors(up, v.copy(D).sub(A).normalize()); m.position.copy(A).add(D).multiplyScalar(0.5); g.add(m); };
    const rail = (P, y, h) => P.forEach((a, i) => { const b = P[(i + 1) % P.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.2)); for (const f of [1, 0.55]) bar([a[0], y + h * f, a[1]], [b[0], y + h * f, b[1]], 0.03); for (let k = 0; k < n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n; bar([x, y, z], [x, y + h, z], 0.03); } });
    rail(inset(BASE, -0.4), T + 0.45, 1.1); rail(inset(foot, -1.55), y0 - 0.1, 1.05); rail(oct(11.8, 2.8), roof + 4.5, 1.1);
    const L = (x, z) => toWorld([x, z]);
    for (const [x, y, z, r, a, m] of [[-10.6, 8.6, 5.2, 1.15, Math.PI, dish], [-10.6, 11.4, 4.6, 1.15, Math.PI, dish], [-10.5, 9.4, -4.0, 0.85, Math.PI, dish], [4.3, 16.5, 2.0, 1.25, 0, pale], [4.3, 19.4, 0.4, 0.95, 0, pale], [1.0, 11.6, 9.6, 0.9, Math.PI / 2, dish]]) { const [wx, wz] = L(x, z), d = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.55, 22), m), n = L(Math.cos(a), Math.sin(a)); d.position.set(wx, roof + y, wz); d.quaternion.setFromUnitVectors(up, v.set(n[0], 0.05, n[1]).normalize()); g.add(d); const [ix, iz] = L(x - Math.cos(a) * 1.0, z - Math.sin(a) * 1.0); bar([wx, roof + y, wz], [ix, roof + y, iz], 0.09); }
    for (const [x, z, h] of [[-3.2, -2.6, 2.4], [-3.0, 2.9, 3.4], [-1.0, 0.2, 1.8], [1.2, -2.5, 3.0], [3.1, 2.8, 2.6], [3.2, -2.2, 4.4]]) { const [wx, wz] = L(x, z); bar([wx, roof + 23, wz], [wx, roof + 23 + h, wz], 0.05); }
    for (const [x, z] of [[-9, 7.8], [6.8, 7.9], [-9, -7.6], [6.6, -7.8], [0, 8.2]]) { const [wx, wz] = L(x, z); bar([wx, roof + 13.2, wz], [wx, roof + 15.6, wz], 0.05); }
    const red = (x, y, z) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: '#ef4444' })), [wx, wz] = L(x, z); b.position.set(wx, roof + y, wz); g.add(b); addLight(b); }; red(3.2, 27.5, -2.2); red(-9.6, 13.6, 8.6);
    g.traverse((o) => { if (!o.isMesh) return; o.receiveShadow = true; if (o === main) o.castShadow = true; }); [steel, dish, pale].forEach(setupMaterialForCsm); root.add(g);
    // Collisions : le socle, découpé en tranches
    for (let z = -22; z < 37; z += 2) { let a = 1e9, b = -1e9; BASE.forEach((p, i) => { const q = BASE[(i + 1) % BASE.length]; for (const zz of [z, z + 2]) if ((p[1] > zz) !== (q[1] > zz)) { const x = p[0] + (q[0] - p[0]) * (zz - p[1]) / (q[1] - p[1]); a = Math.min(a, x); b = Math.max(b, x); } if (p[1] >= z && p[1] <= z + 2) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); } }); if (b > a) pushCol(CX + (a + b) / 2, CZ + z + 1, (b - a) / 2, 1); }
    return { x: CX, z: CZ };
}

export function setTourNight(isNight, isGolden) { _night.value = isNight ? 1 : (isGolden ? 0.35 : 0); }
