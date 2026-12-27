import { addCircle } from './obstacles.js';
import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Arbres de Nantes générés par ramification : tronc, charpentières, branches et rameaux feuillus.
 * 4 essences (platane, tilleul, magnolia, chêne) x 3 ports, 3 niveaux de détail instanciés.
 * Feuillage : bouquets de vraies silhouettes de feuilles, normales de houppier, lumière en transparence, vent.
 */
const SPECIES = [
    { name: 'platane', tone: 1.0, h: 14.5, clear: 4.0, limbs: 5, spread: 0.72, up: 0.34, r: 0.34, card: 1.75, leaf: 'lobe', col: [[62, 92, 34], [112, 142, 56]], bark: 0 },
    { name: 'tilleul', tone: 0.95, h: 12.5, clear: 3.0, limbs: 6, spread: 0.58, up: 0.52, r: 0.27, card: 1.50, leaf: 'heart', col: [[58, 98, 32], [122, 158, 58]], bark: 1 },
    { name: 'magnolia', tone: 0.66, h: 8.5, clear: 1.9, limbs: 5, spread: 0.62, up: 0.42, r: 0.21, card: 1.35, leaf: 'oval', col: [[30, 62, 30], [66, 100, 48]], bark: 2, flowers: true },
    { name: 'chene', tone: 0.86, h: 13.5, clear: 3.2, limbs: 6, spread: 0.86, up: 0.24, r: 0.36, card: 1.65, leaf: 'oak', col: [[48, 76, 30], [92, 118, 48]], bark: 1 }
];
const VARIANTS = 3, NEAR = 46, MID = 165;
const _t = { trees: [], sets: [], x: Infinity, z: Infinity, dist: 0, uniforms: null };
const _bark = { value: null };
const rng = (seed) => { let s = (seed * 2654435761) >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// --- Textures de feuillage -----------------------------------------------------------
function leafPath(g, kind, s) {
    g.beginPath();
    if (kind === 'lobe') { // platane : 5 lobes pointus
        const P = [[0, 0.5], [0.16, 0.30], [0.46, 0.34], [0.32, 0.08], [0.50, -0.14], [0.22, -0.16], [0.14, -0.40], [0, -0.52]];
        g.moveTo(P[0][0] * s, P[0][1] * s); for (let i = 1; i < P.length; i++) g.lineTo(P[i][0] * s, P[i][1] * s); for (let i = P.length - 2; i > 0; i--) g.lineTo(-P[i][0] * s, P[i][1] * s);
    } else if (kind === 'heart') { g.moveTo(0, 0.42 * s); g.bezierCurveTo(0.55 * s, 0.55 * s, 0.50 * s, -0.15 * s, 0, -0.52 * s); g.bezierCurveTo(-0.50 * s, -0.15 * s, -0.55 * s, 0.55 * s, 0, 0.42 * s); }
    else if (kind === 'oak') { g.moveTo(0, 0.5 * s); for (const m of [1, -1]) { const L = [[0.12, 0.40], [0.26, 0.30], [0.14, 0.20], [0.32, 0.06], [0.16, -0.04], [0.30, -0.20], [0.12, -0.28], [0.16, -0.44]]; if (m > 0) L.forEach(([x, y]) => g.lineTo(x * s, y * s)); else { g.lineTo(0, -0.55 * s); L.reverse().forEach(([x, y]) => g.lineTo(-x * s, y * s)); } } }
    else g.ellipse(0, 0, 0.23 * s, 0.52 * s, 0, 0, 7);
    g.closePath();
}
function paintFoliage(c, sp, si, sprite) {
    const S = 1024, g = c.getContext('2d'), r = rng(si * 91 + 5); g.clearRect(0, 0, S, S);
    // rameau ramifié puis feuilles, du fond vers l'avant
    const tips = []; g.lineCap = 'round';
    const twig = (x, y, a, l, w, d) => { const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; g.strokeStyle = `rgb(${70 + r() * 20},${58 + r() * 14},42)`; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + x2) / 2 + (r() - 0.5) * 24, (y + y2) / 2 + (r() - 0.5) * 24, x2, y2); g.stroke(); for (let k = 1; k <= 4; k++) tips.push([x + (x2 - x) * k / 4, y + (y2 - y) * k / 4, a]); if (d > 0) for (let i = 0; i < 3; i++) twig(x + (x2 - x) * (0.35 + 0.3 * i), y + (y2 - y) * (0.35 + 0.3 * i), a + (i % 2 ? 1 : -1) * (0.45 + r() * 0.6), l * (0.52 + r() * 0.2), w * 0.6, d - 1); };
    for (let i = 0; i < 3; i++) twig(S / 2, S * 0.97, -Math.PI / 2 + (i - 1) * 0.52, S * 0.44, 9, 2);
    const base = sp.leaf === 'lobe' ? 104 : (sp.leaf === 'heart' ? 78 : (sp.leaf === 'oak' ? 80 : 98)), passes = 3;
    for (let p = 0; p < passes; p++) for (const [tx, ty, ta] of tips) {
        if (r() < 0.12) continue; const k = (p + r()) / passes, s = base * (0.72 + r() * 0.5), x = tx + (r() - 0.5) * 92, y = ty + (r() - 0.5) * 92; if (x < 46 || y < 46 || x > S - 46 || y > S - 46) continue;
        const v = 0.62 + 0.42 * k + (r() - 0.5) * 0.12, a = sp.col[0], b = sp.col[1], m = Math.min(1, k * 0.75 + r() * 0.35), R = (i) => (a[i] + (b[i] - a[i]) * m) * v;
        g.save(); g.translate(x, y); g.rotate(ta + Math.PI / 2 + (r() - 0.5) * 2.2); g.scale(1, 0.62 + r() * 0.38);
        if (sprite) { // vraie feuille photographiée : la queue vers le rameau, assombrie selon sa place dans le bouquet
            const n = Math.floor(r() * 4), half = sprite.width / 2, d = s * 1.12;
            g.filter = `brightness(${(v * (0.55 + m * 0.45) * sp.tone).toFixed(2)}) saturate(0.86)`;
            g.drawImage(sprite, (n % 2) * half, Math.floor(n / 2) * half, half, half, -d / 2, -d / 2, d, d); g.filter = 'none'; g.restore();
        } else { g.fillStyle = `rgb(${R(0)},${R(1)},${R(2)})`; leafPath(g, sp.leaf, s); g.fill(); g.restore(); }
    }
    if (sp.flowers) for (let i = 0; i < 9; i++) { const [x, y] = tips[Math.floor(r() * tips.length)]; if (x < 70 || y < 70 || x > S - 70 || y > S - 70) continue; for (let q = 0; q < 7; q++) { g.save(); g.translate(x, y); g.rotate(q / 7 * 6.28 + r() * 0.3); g.fillStyle = `rgb(${246 - r() * 14},${242 - r() * 14},${228 - r() * 20})`; g.beginPath(); g.ellipse(0, -26, 13, 28, 0, 0, 7); g.fill(); g.restore(); } g.fillStyle = '#d9c27a'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); }
    // la couleur déborde sous l'alpha : pas de liseré clair aux petits niveaux de mip
    const img = g.getImageData(0, 0, S, S), d = img.data, mc = sp.col[0]; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = mc[0] * 0.8; d[i + 1] = mc[1] * 0.8; d[i + 2] = mc[2] * 0.8; d[i + 3] = 1; } g.putImageData(img, 0, 0);
}
function leafTexture(sp, si) {
    const c = document.createElement('canvas'); c.width = c.height = 1024; paintFoliage(c, sp, si, null);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const img = new Image(); img.onload = () => { paintFoliage(c, sp, si, img); t.needsUpdate = true; }; img.src = `./assets/textures/feuille_${sp.name}.webp`;
    return t;
}

// --- Ramification ----------------------------------------------------------------------
function growTree(sp, seed) {
    const r = rng(seed), segs = [], tips = [], up = new THREE.Vector3(0, 1, 0);
    const perp = (d) => new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(d).normalize();
    const grow = (p, d, len, rad, depth) => {
        const n = depth === 0 ? 5 : (depth === 1 ? 5 : 3), pts = [[p.clone(), rad]]; let q = p.clone(), dir = d.clone();
        for (let i = 1; i <= n; i++) { dir.addScaledVector(perp(dir), depth === 0 ? 0.045 : 0.17).addScaledVector(up, depth === 0 ? 0.05 : sp.up * 0.16).normalize(); q = q.clone().addScaledVector(dir, len / n); pts.push([q.clone(), rad * (1 - (depth === 0 ? 0.32 : 0.62) * i / n)]); }
        segs.push({ pts, depth });
        const end = pts[n][1];
        if (depth === 0) {
            for (let i = 0; i < sp.limbs; i++) { const a = (i / sp.limbs) * 6.283 + r() * 0.7, tilt = sp.spread * (0.75 + r() * 0.5), dd = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)), at = pts[Math.min(n, n - (i % 3 === 2 ? 1 : 0))][0]; grow(at, dd, (sp.h - sp.clear) * (0.44 + r() * 0.12), end * (0.62 + r() * 0.16), 1); }
            grow(pts[n][0], dir, (sp.h - sp.clear) * 0.52, end * 0.72, 1);
        } else if (depth < 3) {
            const kids = depth === 1 ? 6 : 4;
            for (let i = 0; i < kids; i++) { const f = 0.30 + 0.70 * (i + r() * 0.6) / kids, k = Math.min(n - 1, Math.floor(f * n)), t = f * n - k, a = pts[k][0].clone().lerp(pts[k + 1][0], Math.min(1, t)), dd = dir.clone().addScaledVector(perp(dir), 0.75 + r() * 0.65).normalize(); grow(a, dd, len * (0.42 + r() * 0.20), Math.max(0.012, pts[k][1] * 0.52), depth + 1); }
        }
        if (depth >= 2) for (let i = 1; i <= n; i++) tips.push([pts[i][0], dir.clone(), depth]);
    };
    grow(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3((r() - 0.5) * 0.08, 1, (r() - 0.5) * 0.08).normalize(), sp.clear + 0.4, sp.r, 0);
    return { segs, tips };
}
function woodGeometry(tree, sp, minDepthRad, radial) {
    const p = [], n = [], ix = [], a = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3();
    for (const s of tree.segs) {
        if (s.pts[0][1] < minDepthRad) continue; const k = Math.max(3, radial - s.depth * 2), o = p.length / 3;
        s.pts.forEach(([q, rad], i) => {
            a.copy(s.pts[Math.min(i + 1, s.pts.length - 1)][0]).sub(s.pts[Math.max(0, i - 1)][0]).normalize(); X.set(0, 0, 1).cross(a); if (X.lengthSq() < 0.01) X.set(1, 0, 0); X.normalize(); Y.crossVectors(a, X);
            const flare = s.depth === 0 && i === 0 ? 1.55 : (s.depth === 0 && i === 1 ? 1.08 : 1);
            for (let j = 0; j < k; j++) { const t = j / k * 6.2832, f = flare * (s.depth === 0 && i < 2 ? 1 + 0.10 * Math.sin(t * 5) : 1), nx = X.x * Math.cos(t) + Y.x * Math.sin(t), ny = X.y * Math.cos(t) + Y.y * Math.sin(t), nz = X.z * Math.cos(t) + Y.z * Math.sin(t); p.push(q.x + nx * rad * f, q.y + ny * rad * f, q.z + nz * rad * f); n.push(nx, ny, nz); if (i < s.pts.length - 1) { const b = o + i * k + j, c = o + i * k + (j + 1) % k; ix.push(b, c, b + k, c, c + k, b + k); } }
        });
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); return orient(g);
}
function orient(g) { const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]; if ((uy * vz - uz * vy) * n[a] + (uz * vx - ux * vz) * n[a + 1] + (ux * vy - uy * vx) * n[a + 2] < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } return g; }
/** keep : fraction de bouquets gardés ; grow : agrandissement compensateur aux niveaux lointains. */
function leavesGeometry(tree, sp, seed, keep, grow) {
    const r = rng(seed + 77), p = [], n = [], uv = [], col = [], ix = [], q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), c = new THREE.Vector3(); let R = 0, y0 = 1e9, y1 = 0;
    for (const [t] of tree.tips) { c.add(t); y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y); } c.divideScalar(tree.tips.length); for (const [t] of tree.tips) R = Math.max(R, t.distanceTo(c));
    for (const [t, d] of tree.tips) {
        if (r() > keep) continue; const s = sp.card * grow * (0.75 + r() * 0.5), yaw = Math.atan2(d.x, d.z) + (r() - 0.5) * 2.4, o = p.length / 3;
        e.set((r() - 0.5) * 1.5 + 0.35, yaw, (r() - 0.5) * 0.9, 'YXZ'); q.setFromEuler(e); const depth = Math.min(1, t.distanceTo(c) / R), ao = 0.34 + 0.66 * Math.pow(depth, 1.3) * (0.72 + 0.28 * (t.y - y0) / (y1 - y0 || 1)), tint = 0.90 + r() * 0.2;
        for (const [x, y, u, w] of [[-0.5, -0.12, 0, 0], [0.5, -0.12, 1, 0], [0.5, 0.88, 1, 1], [-0.5, 0.88, 0, 1]]) { v.set(x * s, y * s, (Math.abs(x) - 0.25) * s * 0.22).applyQuaternion(q).add(t); p.push(v.x, v.y, v.z); v.sub(c).normalize(); v.y += 0.25; v.normalize(); n.push(v.x, v.y, v.z); uv.push(u, w); col.push(ao * tint, ao, ao * (2 - tint)); }
        ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); return g;
}

// --- Matériaux --------------------------------------------------------------------------
const SWAY = `
    #ifdef USE_INSTANCING
    { vec3 ip = instanceMatrix[3].xyz; float hh = max(0.0, transformed.y - 2.0), ph = ip.x * 0.13 + ip.z * 0.17, g = 0.6 + 0.4 * sin(uTime * 0.31 + ph);
      vec2 sw = vec2(sin(uTime * 0.9 + ph), cos(uTime * 0.73 + ph * 1.3)) * hh * hh * 0.00030 * uWindStrength * g; transformed.xz += sw;`;
function wind(m, key, frag, leaf) {
    m.onBeforeCompile = (s) => {
        s.uniforms.uTime = _t.uniforms.uTime; s.uniforms.uWindStrength = _t.uniforms.uWindStrength;
        s.vertexShader = 'uniform float uTime, uWindStrength; varying vec3 vTree;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vTree = position; ${SWAY} ${leaf ? 'transformed += normal * sin(uTime * 3.1 + position.x * 2.3 + position.z * 1.9 + ph) * 0.030 * uWindStrength * g; transformed.y += sin(uTime * 2.3 + position.x * 3.1 + ph) * 0.018 * uWindStrength;' : ''} }\n #endif`);
        if (frag) frag(s);
    };
    m.customProgramCacheKey = () => `tree-${key}`; return m;
}
function barkMaterial(kind) {
    _bark.value ||= (() => { const t = new THREE.TextureLoader().load('./assets/textures/ecorce.webp'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })();
    return wind(new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }), `bark${kind}`, (s) => {
        s.uniforms.uBark = _bark;
        s.fragmentShader = `uniform sampler2D uBark; varying vec3 vTree; float bh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
            float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(bh(i), bh(i+vec2(1,0)), f.x), mix(bh(i+vec2(0,1)), bh(i+vec2(1,1)), f.x), f.y); } float gB;
            ` + s.fragmentShader.replace('#include <color_fragment>', `
            { vec2 p = vec2(atan(vTree.z, vTree.x) * 0.9 + (vTree.x + vTree.z) * 0.35, vTree.y); float fine = bn(p * vec2(38.0, 17.0));
              ${kind === 0 ? `float a = bn(p * vec2(3.6, 1.7)) * 0.65 + bn(p * vec2(9.0, 4.4) + 7.0) * 0.35, b = bn(p * vec2(4.6, 2.3) + 19.0) * 0.6 + bn(p * vec2(11.0, 6.0)) * 0.4;   // platane : écorce qui s'écaille
                 vec3 c = mix(vec3(0.150, 0.142, 0.108), vec3(0.300, 0.290, 0.215), smoothstep(0.44, 0.50, a)); c = mix(c, vec3(0.170, 0.190, 0.120), smoothstep(0.55, 0.60, b)); c = mix(c, vec3(0.115, 0.098, 0.074), smoothstep(0.62, 0.67, bn(p * vec2(5.2, 2.6) + 41.0))); gB = a * 0.4 + fine * 0.25;`
        : `float r1 = abs(bn(p * vec2(${kind === 1 ? '17.0, 2.6' : '9.0, 5.0'})) - 0.5) * 2.0, r2 = abs(bn(p * vec2(31.0, 5.0) + 5.0) - 0.5) * 2.0, cr = smoothstep(0.0, 0.42, r1 * 0.65 + r2 * 0.35); vec3 c = mix(vec3(0.030, 0.025, 0.020), ${kind === 1 ? 'vec3(0.125, 0.105, 0.082)' : 'vec3(0.170, 0.160, 0.142)'}, cr); gB = cr;`}
              c *= 0.82 + 0.36 * fine; ${kind ? 'vec3 ph = texture2D(uBark, p * vec2(0.55, 0.30)).rgb; c = mix(c, ph * 0.55, 0.85); gB = dot(ph, vec3(0.6));' : ''} c = mix(c, vec3(0.060, 0.078, 0.030), smoothstep(1.3, 0.0, vTree.y) * 0.45 * bn(p * 5.0)); diffuseColor.rgb = c; }`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
              { vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float dt = dot(dx, r1); vec3 gr = sign(dt) * (dFdx(gB) * r1 + dFdy(gB) * r2) * 0.018; normal = normalize(abs(dt) * normal - gr); }`);
    }, false);
}
function leafMaterial(map) {
    const m = wind(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.66, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.36, envMapIntensity: 0.55 }), 'leaf', (s) => {
        s.fragmentShader = 'varying vec3 vTree;\n' + s.fragmentShader
            .replace('#include <map_fragment>', '#include <map_fragment>\n { vec2 ts = vMapUv * 1024.0; float lod = max(0.0, 0.5 * log2(max(dot(dFdx(ts), dFdx(ts)), dot(dFdy(ts), dFdy(ts))))); diffuseColor.a = clamp(diffuseColor.a * (1.0 + lod * 0.26), 0.0, 1.0); }')
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal); nonPerturbedNormal = normal;')
            // lumière qui traverse les feuilles quand on regarde vers le soleil
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
              #if NUM_DIR_LIGHTS > 0
              { vec3 L = directionalLights[0].direction; float back = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 2.0) * saturate(0.75 - dot(normal, L) * 0.6); float occ = smoothstep(0.35, 0.95, vColor.g);
                reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.05, 1.12, 0.42) * back * occ * 0.42 * RECIPROCAL_PI * 2.2; }
              #endif`);
    }, true);
    m.alphaToCoverage = true; return m;
}

export function buildNantesTrees(root, trees, ground, uniforms) {
    _t.uniforms = uniforms; const cap = { 0: 0, 1: 0, 2: 0 };
    const count = {}; trees.forEach((t, i) => { const sp = Math.max(0, Math.min(3, Number(t[2]) || 0)), k = `${sp}_${i % VARIANTS}`; count[k] = (count[k] || 0) + 1; });
    const barks = [0, 1, 2].map(barkMaterial), sets = new Map(); barks.forEach(setupMaterialForCsm);
    SPECIES.forEach((sp, si) => {
        const map = leafTexture(sp, si), leaf = leafMaterial(map), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.36, side: THREE.DoubleSide }); setupMaterialForCsm(leaf);
        for (let v = 0; v < VARIANTS; v++) {
            const n = count[`${si}_${v}`]; if (!n) continue; const seed = si * 100 + v * 7 + 3, tree = growTree(sp, seed);
            const lods = [[woodGeometry(tree, sp, 0, 11), leavesGeometry(tree, sp, seed, 1, 1), Math.min(n, 40)], [woodGeometry(tree, sp, sp.r * 0.16, 7), leavesGeometry(tree, sp, seed, 0.40, 1.42), Math.min(n, 160)], [woodGeometry(tree, sp, sp.r * 0.42, 5), leavesGeometry(tree, sp, seed, 0.085, 2.75), n]].map(([w, l, max], L) => [[w, barks[sp.bark]], [l, leaf]].map(([g, m], q) => {
                const I = new THREE.InstancedMesh(g, m, max); I.name = `Tree_${sp.name}_${v}_${L}`; I.userData.lodRegistered = true; I.frustumCulled = false; I.count = 0; I.receiveShadow = true; I.castShadow = L < 2; if (q) I.customDepthMaterial = depth; I.setColorAt(0, new THREE.Color('#fff')); if (!q) I.instanceColor = null; root.add(I); return I;
            }));
            sets.set(`${si}_${v}`, { lods, list: [] });
        }
    });
    const d = new THREE.Object3D(), r = rng(42);
    trees.forEach((t, i) => {
        const sp = Math.max(0, Math.min(3, Number(t[2]) || 0)), s = (Number(t[3]) || 1) * (0.88 + ((i * 37) % 10) * 0.026); d.position.set(t[0], ground(t[0], t[1]) - 0.08, t[1]); d.rotation.set(0, r() * 6.283, 0); d.scale.set(s * (0.94 + r() * 0.14), s, s * (0.94 + r() * 0.14)); d.updateMatrix();
        addCircle(t[0], t[1], 0.22 * s, 2.6); // le tronc arrête
        const w = 0.90 + r() * 0.2; sets.get(`${sp}_${i % VARIANTS}`).list.push({ x: t[0], z: t[1], m: d.matrix.clone(), c: new THREE.Color(w * (0.95 + r() * 0.14), w, w * 0.92) });
    });
    _t.sets = [...sets.values()]; window._treeStats = { arbres: trees.length, modeles: _t.sets.length, tris: _t.sets[0].lods.map((L) => L.map((I) => I.geometry.index.count / 3)) };
}

export function updateNantesTrees(x, z, distMul) {
    if (!_t.sets.length || (Math.hypot(x - _t.x, z - _t.z) < 5 && distMul === _t.dist)) return; _t.x = x; _t.z = z; _t.dist = distMul;
    const a = NEAR * Math.max(0.5, distMul), b = MID * Math.max(0.55, distMul), far = 760 * Math.max(0.55, distMul);
    for (const S of _t.sets) {
        const n = [0, 0, 0];
        for (const t of S.list) { const d = Math.hypot(t.x - x, t.z - z); if (d > far) continue; let L = d < a ? 0 : (d < b ? 1 : 2); while (L < 2 && n[L] >= S.lods[L][0].instanceMatrix.count) L++; if (n[L] >= S.lods[L][0].instanceMatrix.count) continue; const [w, l] = S.lods[L], i = n[L]++; w.setMatrixAt(i, t.m); l.setMatrixAt(i, t.m); l.setColorAt(i, t.c); }
        S.lods.forEach(([w, l], L) => { w.count = l.count = n[L]; w.visible = l.visible = n[L] > 0; if (n[L]) { w.instanceMatrix.needsUpdate = l.instanceMatrix.needsUpdate = l.instanceColor.needsUpdate = true; } });
    }
}
