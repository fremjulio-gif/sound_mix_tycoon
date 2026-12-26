import { THREE } from '../core/libs.js';
import { setRiders } from './crowd.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';

/**
 * Nouveau tramway nantais (Citadis à 7 caisses, 47 m), modélisé d'après photos : vert sapin brillant, toit et montant
 * de cabine blancs en biais, grand pare-brise bombé, LED hexagonales blanches / rouges, liseré à la couleur de la ligne.
 * Logo fictif « Sonolib ». Coque = grille (hauteur x pourtour) ; le shader découpe les baies, un vitrage teinté les ferme,
 * et l'on voit au travers un vrai intérieur : sièges, barres, plafonnier, poste de conduite, voyageurs.
 */
// Types : 0 caisse à fenêtres (bogie), 1 caisse à portes, 2 cabine avant, 3 cabine arrière
const LEN = [4.9, 6.6, 8.6, 8.6], ORDER = [2, 0, 1, 0, 1, 0, 3], GAP = 0.34, HALF = 1.2, FLOOR = 0.36;
const V_MAX = 11.8, A_BRAKE = 1.15, A_GO = 0.95, DWELL = 7.5, DETAIL_R = 78, RIDER_R = 46;
export const TRAM_LENGTH = ORDER.reduce((a, k) => a + LEN[k], 0) + GAP * 6;
const _t = { mats: null, geos: {}, night: { value: 0 }, inside: { value: 0.2 }, brake: { value: 0 }, audio: null };
const cached = (k, f) => _t.geos[k] || (_t.geos[k] = f());

// Portes : centre (distance depuis l'avant de la caisse), demi-largeur 0,66 m
const doorsOf = (k) => k === 1 ? [LEN[1] / 2 - 2.1, LEN[1] / 2 + 2.1] : (k >= 2 ? [3.75, 6.9] : []);
const rake = (y) => 0.85 * Math.max(0, Math.min(1, (y - 0.55) / 2.9)) + Math.max(0, 0.55 - y) * 0.35 + 0.30 * Math.pow(Math.max(0, (y - 3.0) / 0.45), 2);
const BOW = 0.58;

function halfWidth(y) {
    const P = [[0.20, 1.10], [0.34, 1.185], [0.55, 1.2], [2.60, 1.2], [2.85, 1.175], [3.05, 1.10], [3.20, 0.97], [3.32, 0.78], [3.40, 0.52], [3.44, 0.26], [3.45, 0]];
    for (let i = 1; i < P.length; i++) if (y <= P[i][0]) { const t = (y - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t; }
    return 0;
}
/** aT = (t, y, b, type) : |t| < 1 sur la face avant, 1 + distance au montant sur les flancs ; b = distance à l'extrémité avant. */
function shellGeometry(kind) {
    const L = LEN[kind], ys = [0.20, 0.34, 0.55, 0.80, 1.05, 1.30, 1.60, 1.90, 2.20, 2.45, 2.60, 2.75, 2.85, 2.95, 3.05, 3.13, 3.20, 3.27, 3.32, 3.37, 3.40, 3.43, 3.45], cab = kind >= 2;
    const pos = [], at = [], idx = [];
    const strips = cab ? [null] : [1, -1];
    for (const side of strips) {
        const base = pos.length / 3; let cols = 0;
        for (const y of ys) {
            const hw = halfWidth(y), path = [], zS = L / 2 - rake(y) - BOW;
            const flank = (s, rev) => { const f = cab ? [0, 0.25, 0.5, 0.7, 0.85, 1] : [0, 0.5, 1], q = f.map((k) => { const z = -L / 2 + ((cab ? zS : L / 2) + L / 2) * k; return [s * hw, z, s * (1 + (cab ? zS : L / 2) - z)]; }); return rev ? q.reverse() : q; };
            if (cab) {
                path.push(...flank(1, false));
                for (let i = 1; i < 24; i++) { const th = (0.5 - i / 24) * Math.PI, sn = Math.sin(th), cs = Math.cos(th); path.push([hw * Math.sign(sn) * Math.pow(Math.abs(sn), 0.72), zS + BOW * Math.pow(cs, 0.95) * (0.35 + 0.65 * hw / HALF), 1 - 2 * i / 24]); }
                path.push(...flank(-1, true));
            } else path.push(...flank(side, side < 0));
            cols = path.length;
            for (const [x, z, t] of path) { pos.push(x, y, z); at.push(t, y, L / 2 - z, kind); }
        }
        for (let r = 0; r < ys.length - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = base + r * cols + c, b = a + 1, d = a + cols, e = d + 1; idx.push(a, b, d, b, e, d); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 4)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.attributes.normal, p = g.attributes.position; let s = 0; for (let i = 0; i < p.count; i++) s += n.getX(i) * p.getX(i);
    if (s < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const q = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = q; } g.computeVertexNormals(); }
    return g;
}

const LAYOUT = `
varying vec4 vT; varying vec3 vLP; uniform float uNight, uBrake; uniform vec3 uAccent;
float rr(vec2 p, vec2 c, vec2 h, float r){ vec2 d = abs(p - c) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
float ed(float d){ float w = max(fwidth(d), 0.0008); return 1.0 - smoothstep(-w, w, d); }
float rakeOf(float y){ return 0.85 * clamp((y - 0.55) / 2.9, 0.0, 1.0); }
float whiteEdge(float y){ return mix(1.50, 2.78, (y - 0.30) / 2.5); }
/** Distances signées : x fenêtres, y portes, z pare-brise, w vitre latérale du conducteur. */
vec4 bays(){
    float t = vT.x, y = vT.y, b = vT.z, k = vT.w, sd = step(1.0, abs(t)); vec4 d = vec4(9.0);
    if (k < 0.5) { float z = abs(b - 2.45); d.x = rr(vec2(z, y), vec2(1.13, 1.83), vec2(1.03, 0.81), 0.09); }
    else if (k < 1.5) { float z = b - 3.3; d.x = rr(vec2(z, y), vec2(0.0, 1.83), vec2(1.22, 0.81), 0.09); d.y = rr(vec2(abs(z), y), vec2(2.1, 1.50), vec2(0.655, 1.14), 0.07); }
    else if (sd > 0.5) {
        d.x = rr(vec2(b, y), vec2(5.325, 1.83), vec2(0.72, 0.81), 0.09); d.y = min(rr(vec2(b, y), vec2(3.75, 1.50), vec2(0.655, 1.14), 0.07), rr(vec2(b, y), vec2(6.9, 1.50), vec2(0.655, 1.14), 0.07));
        float a = rakeOf(y) + 0.58 + 0.15 - b, c = b - whiteEdge(y) + 0.20; d.w = max(max(a, c), max(1.46 - y, y - 2.70));
    } else { float at = abs(t), top = 2.97 - 0.30 * pow(smoothstep(0.55, 0.92, at), 2.0); d.z = max(max((at - 0.89) * 1.25, 1.33 - y), y - top); }
    return d;
}
vec2 hexC(vec2 p){ const vec2 r = vec2(1.0, 1.7320508); vec2 h = r * 0.5, a = mod(p, r) - h, b = mod(p - h, r) - h; return dot(a, a) < dot(b, b) ? a : b; }
float hexD(vec2 p){ p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x); }
`;
const VERT = (s) => 'attribute vec4 aT; varying vec4 vT; varying vec3 vLP;\n' + s.replace('#include <begin_vertex>', '#include <begin_vertex>\n vT = aT; vLP = position;');

/** near : baies découpées, intérieur visible. Sinon vitrage opaque sombre (rames lointaines). */
function shellMaterial(accent, near) {
    const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.2, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.05, side: near ? THREE.DoubleSide : THREE.FrontSide });
    m.onBeforeCompile = (s) => {
        s.uniforms.uNight = _t.night; s.uniforms.uBrake = _t.brake; s.uniforms.uAccent = { value: accent }; s.uniforms.uInside = _t.inside;
        s.vertexShader = VERT(s.vertexShader);
        s.fragmentShader = LAYOUT + 'uniform float uInside; float gR; vec3 gE;\n' + s.fragmentShader.replace('#include <color_fragment>', `
            {
                vec4 d = bays(); float t = vT.x, at = abs(t), y = vT.y, b = vT.z, k = vT.w, cab = step(1.5, k), hole = min(min(d.x, d.y), min(d.z, d.w));
                ${near ? 'if (hole < 0.0) discard;' : ''}
                vec3 green = vec3(0.010, 0.066, 0.043), white = vec3(0.74, 0.76, 0.75), black = vec3(0.010, 0.011, 0.012), c = green;
                gR = 0.20; gE = vec3(0.0); float front = 1.0 - step(1.0, at);
                float joint = 1.0 - smoothstep(0.004, 0.009, abs(y - 0.98)); c *= 1.0 - 0.45 * joint * (1.0 - front);
                c = mix(c, vec3(0.020, 0.050, 0.040), ed(2.86 - y));                                         // toits des caisses centrales
                if (cab > 0.5) {
                    float w = ed(2.80 - y); if (front < 0.5) w = max(w, ed(b - whiteEdge(y))); else w = max(w, max(ed((0.905 - at) * 1.25) * ed(0.36 - y), ed(3.21 - y)));
                    c = mix(c, white, w);
                    if (front > 0.5) {
                        float in1 = ed((at - 0.905) * 1.25); c = mix(c, black, in1 * ed(1.28 - y) * ed(y - 3.21 + 0.24 * pow(smoothstep(0.6, 0.92, at), 2.0)));
                        float ring = ed(abs(y - (3.105 - 0.23 * pow(smoothstep(0.50, 0.92, at), 2.0))) - 0.026) * ed((at - 0.86) * 1.25);
                        c = mix(c, uAccent, ring); gE += uAccent * ring * (1.3 + 3.2 * uNight);
                        // bandeau de LED hexagonales, plus grosses vers les angles
                        float band = in1 * ed(0.79 - y) * ed(y - 1.27); c = mix(c, black, band); gR = mix(gR, 0.12, band);
                        vec2 p = vec2(t * 1.32, y) / 0.092; float sz = mix(0.20, 0.45, smoothstep(0.05, 0.80, at)), hx = hexD(hexC(p)) - sz; float led = band * (1.0 - smoothstep(-0.03, 0.03, hx)) * ed(0.83 - y) * ed(y - 1.23);
                        vec3 lc = k > 2.5 ? vec3(1.0, 0.025, 0.02) * (1.6 + 2.6 * uBrake + 1.6 * uNight) : vec3(1.0, 0.97, 0.90) * (1.7 + 4.2 * uNight);
                        c = mix(c, k > 2.5 ? vec3(0.5, 0.01, 0.01) : vec3(0.8), led); gE += lc * led;
                    }
                }
                float rim = ed(hole - 0.035); c = mix(c, black, rim);                                           // joints de vitrage
                c = mix(c, black, ed(y - 0.33)); gR = mix(gR, 0.75, ed(y - 0.33));
                gR = mix(gR, 0.42, ed(2.95 - y) * (1.0 - front));
                ${near ? `if (!gl_FrontFacing) { c = y > 2.66 ? vec3(0.62) : (y < 1.0 ? vec3(0.20, 0.22, 0.22) : vec3(0.42, 0.44, 0.43)); gR = 0.7; gE = c * uInside; }`
                    : `float gl = ed(hole); c = mix(c, vec3(0.012, 0.022, 0.019), gl); gR = mix(gR, 0.04, gl); gE += vec3(1.0, 0.86, 0.66) * gl * (1.0 - front) * uNight * (0.35 + 0.5 * smoothstep(1.4, 2.6, y));`}
                diffuseColor.rgb = c;
            }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
            .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;');
    };
    m.customProgramCacheKey = () => `citadis-${near ? 'n' : 'f'}`;
    setupMaterialForCsm(m);
    return m;
}
/** Vitrage teinté : le reflet s'ajoute en entier, l'intérieur est assombri par la teinte. */
function glassMaterial(leaf) {
    const m = new THREE.MeshStandardMaterial({ color: '#020605', roughness: 0.03, metalness: 0, transparent: true, depthWrite: false, opacity: 0.955, envMapIntensity: 0.75, premultipliedAlpha: true });
    m.onBeforeCompile = (s) => {
        s.uniforms.uNight = _t.night; s.uniforms.uBrake = _t.brake; s.uniforms.uAccent = { value: new THREE.Color() };
        if (!leaf) {
            s.vertexShader = VERT(s.vertexShader);
            s.fragmentShader = LAYOUT + s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = vec3(0.006, 0.013, 0.010); vec4 bd = bays(); if (min(bd.x, min(bd.z, bd.w)) > 0.004) discard; diffuseColor.a = mix(bd.z < 0.004 ? 0.62 : 0.955, bd.z < 0.004 ? 0.42 : 0.70, uNight);');
        }
        s.fragmentShader = s.fragmentShader.replace('#include <premultiplied_alpha_fragment>', '').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor = vec3(0.055, 0.064, 0.060);');
    };
    m.customProgramCacheKey = () => `citadis-glass-${leaf ? 1 : 0}`;
    return m;
}

// --- Éléments en volume -----------------------------------------------------------
function build(list) { // ['b', x,y,z, sx,sy,sz, couleur, rx, rz] boîte ; ['c', x,y,z, rayon, hauteur, couleur, rx, rz] tube
    const pos = [], nor = [], col = [], c = new THREE.Color();
    for (const e of list) {
        const isB = e[0] === 'b', g0 = isB ? new THREE.BoxGeometry(e[4], e[5], e[6]) : new THREE.CylinderGeometry(e[4], e[4], e[5], 7, 1, true), hex = isB ? e[7] : e[6], rx = (isB ? e[8] : e[7]) || 0, rz = (isB ? e[9] : e[8]) || 0;
        const g = g0.toNonIndexed(); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(e[1], e[2], e[3]); c.set(hex);
        pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
}
/** Places assises et debout d'une caisse, en repère local (yaw 0 = vers l'avant). */
function places(kind) {
    const sit = [], stand = [], L = LEN[kind], X = [-0.90, -0.45, 0.45, 0.90], row = (z, yaw, xs = X) => xs.forEach((x) => sit.push([x, z, yaw]));
    if (kind === 0) { row(-1.78, 0); row(-0.42, Math.PI); row(0.42, 0); row(1.78, Math.PI); stand.push([0.02, 0, 0.4], [-0.05, -1.2, 2.6]); }
    if (kind === 1) { row(-0.80, 0); row(0.80, Math.PI); stand.push([-0.5, 1.9, 1.3], [0.45, 2.2, -1.9], [0.5, -2.0, -1.2], [-0.4, -2.3, 1.8], [0, 2.7, 3.0]); }
    if (kind >= 2) { const z = L / 2 - 5.325; row(z - 0.55, 0, [-0.90, 0.90]); row(z + 0.55, Math.PI, [-0.90, 0.90]); row(-L / 2 + 0.55, 0); stand.push([-0.45, L / 2 - 3.8, 1.2], [0.5, L / 2 - 3.5, -2.2], [0.4, L / 2 - 6.9, -1.4], [0, L / 2 - 5.3, 0.3]); }
    return { sit, stand };
}
function interiorGeometry(kind) {
    const L = LEN[kind], A = [], cab = kind >= 2, z0 = -L / 2, z1 = cab ? L / 2 - 2.62 : L / 2, zc = (z0 + z1) / 2, zl = z1 - z0;
    A.push(['b', 0, FLOOR - 0.03, zc, 2.34, 0.06, zl, '#4b5250'], ['b', 0, 2.74, zc, 2.2, 0.04, zl, '#e8ebe9']);
    for (const s of [-1, 1]) A.push(['b', s * 0.86, 2.67, zc, 0.34, 0.12, zl, '#d6dad8', 0, s * 0.35], ['c', s * 0.62, 2.18, zc, 0.016, zl - 0.2, '#e3b81f', Math.PI / 2]);
    const { sit } = places(kind), fab = ['#1f7a5c', '#195f4a', '#2a8f6d'];
    sit.forEach(([x, z, yaw], i) => { const f = Math.cos(yaw), col = fab[i % 3]; A.push(['b', x, FLOOR + 0.43, z, 0.41, 0.07, 0.42, col], ['b', x, FLOOR + 0.77, z - f * 0.235, 0.41, 0.66, 0.055, col, f * -0.10], ['b', x, FLOOR + 1.12, z - f * 0.262, 0.30, 0.05, 0.05, '#e3b81f'], ['b', x, FLOOR + 0.2, z, 0.10, 0.4, 0.30, '#30363a']); });
    for (const d of doorsOf(kind)) for (const dz of [-0.82, 0.82]) for (const s of [-1, 1]) { const z = L / 2 - d + dz; if (z < z1 - 0.1 && z > z0 + 0.1) A.push(['c', s * 0.98, FLOOR + 1.17, z, 0.018, 2.3, '#e3b81f']); }
    for (const d of doorsOf(kind)) A.push(['c', 0, FLOOR + 1.17, L / 2 - d, 0.02, 2.3, '#e3b81f'], ['b', 0.02, FLOOR + 1.15, L / 2 - d + 0.09, 0.13, 0.24, 0.10, '#23292b']);
    if (cab) {
        const f = L / 2;
        A.push(['b', 0, FLOOR - 0.03, f - 1.7, 2.1, 0.06, 1.9, '#2b2f31'], ['b', 0, 1.0, f - 2.62, 2.3, 1.3, 0.05, '#2f3638'], ['b', -0.88, 2.0, f - 2.62, 0.5, 1.45, 0.05, '#2f3638'],
            ['b', 0, 0.92, f - 0.98, 1.75, 0.10, 0.62, '#1c2022', 0.16], ['b', 0, 0.62, f - 0.95, 1.6, 0.55, 0.4, '#181b1d'], ['b', -0.42, 1.10, f - 0.95, 0.34, 0.24, 0.05, '#0c1a22', -0.35], ['b', 0.30, 1.10, f - 0.95, 0.34, 0.24, 0.05, '#0c1a22', -0.35],
            ['b', 0, FLOOR + 0.45, f - 1.86, 0.5, 0.10, 0.48, '#17191b'], ['b', 0, FLOOR + 0.92, f - 2.12, 0.48, 0.85, 0.10, '#17191b', -0.12]);
    }
    return build(A);
}
function glowGeometry(kind) { const L = LEN[kind], cab = kind >= 2, zl = L - (cab ? 2.8 : 0.3), zc = cab ? -1.3 : 0; return build([-0.42, 0.42].map((x) => ['b', x, 2.712, zc, 0.10, 0.02, zl, '#ffffff'])); }
function detailGeometry(kind) {
    const A = [], L = LEN[kind], dk = '#17191a', bog = (z) => { for (const s of [-1, 1]) { A.push(['b', s * 0.95, 0.30, z, 0.12, 0.26, 2.0, '#1b1d1e']); for (const w of [-0.92, 0.92]) A.push(['c', s * 0.74, 0.30, z + w, 0.29, 0.13, '#54585b', 0, Math.PI / 2]); } };
    if (kind === 0) { bog(0); A.push(['b', 0, 3.46, 0, 1.55, 0.16, 3.7, '#28302d']); }
    if (kind === 1) A.push(['b', 0, 3.46, 0, 1.5, 0.18, 5.2, '#2d3532'], ['b', 0, 3.57, -1.1, 1.2, 0.08, 1.7, '#3b4441']);
    if (kind >= 2) {
        bog(L / 2 - 5.3); A.push(['b', 0, 3.45, -0.9, 1.45, 0.16, 5.6, '#cfd3d0'], ['b', 0, 0.22, L / 2 - 0.95, 1.7, 0.16, 0.7, dk]);
        for (const s of [-1, 1]) A.push(['b', s * 1.27, 2.42, L / 2 - 1.42, 0.16, 0.26, 0.09, dk], ['b', s * 1.20, 2.60, L / 2 - 1.42, 0.10, 0.04, 0.05, dk]);
        // essuie-glace
        A.push(['b', -0.30, 1.76, L / 2 - 0.335, 0.025, 0.95, 0.025, '#0b0c0d', -0.28, -0.32], ['b', -0.10, 1.38, L / 2 - 0.25, 0.10, 0.06, 0.05, '#0b0c0d']);
    }
    return build(A);
}
function pantoGeometry() {
    return build([['b', 0, 3.58, 0, 1.1, 0.08, 1.3, '#202426'], ['b', -0.30, 4.02, -0.42, 0.045, 1.30, 0.045, '#15181a', -0.86], ['b', 0.30, 4.02, -0.42, 0.045, 1.30, 0.045, '#15181a', -0.86],
        ['b', -0.20, 4.72, -0.40, 0.035, 1.20, 0.035, '#15181a', 0.92], ['b', 0.20, 4.72, -0.40, 0.035, 1.20, 0.035, '#15181a', 0.92], ['b', 0, 5.08, 0.02, 1.5, 0.04, 0.06, '#0f1112'], ['b', 0, 5.08, 0.24, 1.5, 0.04, 0.06, '#0f1112'], ['b', 0, 5.03, 0.13, 0.5, 0.05, 0.22, '#1a1d1f']]);
}
function bellowsGeometry() {
    const A = []; for (let i = 0; i < 6; i++) { const w = i % 2 ? 2.14 : 2.28, h = i % 2 ? 2.86 : 2.98, z = (i - 2.5) * 0.075; for (const s of [-1, 1]) A.push(['b', s * w / 2, 0.30 + h / 2, z, 0.06, h, 0.075, i % 2 ? '#090a0a' : '#1b1d1e']); A.push(['b', 0, 0.30 + h, z, w, 0.06, 0.075, '#141617'], ['b', 0, 0.33, z, w, 0.06, 0.075, '#141617']); }
    return build(A);
}
/** Vantaux d'une caisse, réunis par sens de coulissement. h = -1 / +1, side = flanc. */
function leafGeometry(kind, side, h, glass) {
    const L = LEN[kind], A = [], x = side * (HALF - 0.012), G = { pos: [], nor: [], idx: [] };
    for (const d of doorsOf(kind)) {
        const z = L / 2 - d + h * 0.325, y0 = 0.40, y1 = 2.62, w = 0.63, m = '#0d1a16';
        if (!glass) {
            A.push(['b', x, (y0 + y1) / 2, z - w / 2 + 0.03, 0.035, y1 - y0, 0.06, m], ['b', x, (y0 + y1) / 2, z + w / 2 - 0.03, 0.035, y1 - y0, 0.06, m], ['b', x, y1 - 0.05, z, 0.035, 0.10, w, m], ['b', x, y0 + 0.07, z, 0.035, 0.14, w, m], ['b', x, 1.02, z, 0.036, 0.05, w, m],
                ['b', x + side * 0.012, 1.22, z - h * 0.16, 0.03, 0.10, 0.20, '#dfe5e2'], ['b', x + side * 0.018, 1.22, z - h * 0.16, 0.03, 0.045, 0.12, '#1fae63'], ['c', x - side * 0.05, 1.45, z - h * 0.24, 0.014, 0.9, '#e3b81f']);
        } else {
            const o = G.pos.length / 3; G.pos.push(x, y0, z - w / 2, x, y0, z + w / 2, x, y1, z + w / 2, x, y1, z - w / 2); for (let i = 0; i < 4; i++) G.nor.push(side, 0, 0);
            G.idx.push(...(side > 0 ? [o, o + 2, o + 1, o, o + 3, o + 2] : [o, o + 1, o + 2, o, o + 2, o + 3]));
        }
    }
    if (!glass) return build(A);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3)); g.setIndex(G.idx); return g;
}

// --- Textures --------------------------------------------------------------------------
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
/** Logo fictif « sonolib » : écriture liée, le premier o émet deux ondes sonores. */
function logoTexture(num) {
    return tex(512, 640, (g, W) => {
        g.clearRect(0, 0, W, 640); g.strokeStyle = g.fillStyle = '#10372c'; g.lineWidth = 15; g.lineCap = g.lineJoin = 'round';
        const y = 210, r = 27; let x = 62; const p = new Path2D();
        p.moveTo(x + 22, y - 24); p.bezierCurveTo(x - 12, y - 42, x - 24, y - 2, x + 6, y + 2); p.bezierCurveTo(x + 34, y + 8, x + 18, y + 42, x - 20, y + 24); x += 62; // s
        p.moveTo(x + r, y); p.arc(x, y, r, 0, 6.29); x += 48; // o
        p.moveTo(x, y + 28); p.lineTo(x, y - 24); p.bezierCurveTo(x + 14, y - 40, x + 46, y - 38, x + 46, y - 4); p.lineTo(x + 46, y + 28); x += 92; // n
        p.moveTo(x + r, y); p.arc(x, y, r, 0, 6.29); x += 50; // o
        p.moveTo(x, y - 82); p.lineTo(x, y + 14); p.quadraticCurveTo(x + 2, y + 30, x + 16, y + 26); x += 44; // l
        p.moveTo(x, y - 24); p.lineTo(x, y + 28); x += 32; // i
        p.moveTo(x, y - 82); p.lineTo(x, y + 26); p.moveTo(x + 54, y); p.arc(x + 27, y, r, 0, 6.29); // b
        g.stroke(p); g.beginPath(); g.arc(x - 32, y - 52, 9, 0, 7); g.fill();
        g.lineWidth = 9; g.strokeStyle = '#1fae63'; for (const q of [46, 64]) { g.beginPath(); g.arc(124, y, q, -2.3, -0.85); g.stroke(); }
        g.font = '500 25px Outfit, Futura, sans-serif'; g.textAlign = 'center'; g.fillText('Bounce City Mobilités', W / 2, y + 82);
        g.font = '700 92px Outfit, Futura, sans-serif'; g.fillText(num, W / 2 - 20, 560);
    });
}
/** Girouette à LED blanches, trame de points. */
function signTexture(code, dest) {
    return tex(768, 128, (g, W, H) => {
        g.fillStyle = '#020303'; g.fillRect(0, 0, W, H); g.fillStyle = '#f4fbff'; g.textBaseline = 'middle'; g.font = '700 84px ui-monospace, Menlo, monospace'; g.fillText(code.replace('T', ''), 26, 68); g.fillText(dest, 128, 68, W - 150);
        g.fillStyle = 'rgba(0,0,0,.62)'; for (let x = 0; x < W; x += 7) g.fillRect(x, 0, 2, H); for (let y = 0; y < H; y += 7) g.fillRect(0, y, W, 2);
    });
}
function mats() {
    if (_t.mats) return _t.mats;
    const inside = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05 });
    inside.onBeforeCompile = (s) => { s.uniforms.uInside = _t.inside; s.fragmentShader = 'uniform float uInside;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.95, 0.86) * uInside;'); };
    inside.customProgramCacheKey = () => 'citadis-inside';
    const M = _t.mats = {
        inside, detail: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), glass: glassMaterial(false), leafGlass: glassMaterial(true), glow: new THREE.MeshBasicMaterial({ color: '#fff3dc' }),
        logo: [401, 403, 405, 408, 411, 414, 417, 420].map((n) => new THREE.MeshStandardMaterial({ map: logoTexture(String(n)), transparent: true, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }))
    };
    M.leafGlass.side = THREE.DoubleSide;
    setupMaterialForCsm(M.inside); setupMaterialForCsm(M.detail);
    return M;
}

// Destinations dans l'univers Bounce City
const DEST = { T1: ['BEAUBEAT', 'STEREONOX'], T2: ['GARE DU SYNTH', 'TOUR 44'], T3: ['PLACE DU MIX', "L'ERDE NORD"] };
let _count = 0;

export function buildTram(root, line, accentHex) {
    const M = mats(), accent = new THREE.Color(accentHex), near = shellMaterial(accent, true), far = shellMaterial(accent, false), dest = DEST[line] || DEST.T1, id = _count++;
    const cars = [], leaves = [], all = [], close = [], shells = [], riders = [];
    ORDER.forEach((kind, i) => {
        const L = LEN[kind], g = new THREE.Group(), inner = new THREE.Group(); g.name = `Tram_${line}_${i}`; g.add(inner); root.add(g); all.push(g);
        if (kind === 3) inner.rotation.y = Math.PI;
        const add = (geo, mat, o = {}) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; Object.assign(m, o); inner.add(m); return m; };
        const near_ = (...a) => { const m = add(...a); close.push(m); return m; };
        const geo = cached(`shell${kind}`, () => shellGeometry(kind)), body = add(geo, far, { castShadow: true }); shells.push(body);
        add(cached(`det${kind}`, () => detailGeometry(kind)), M.detail);
        near_(cached(`int${kind}`, () => interiorGeometry(kind)), M.inside); near_(cached(`glow${kind}`, () => glowGeometry(kind)), M.glow);
        near_(geo, M.glass, { renderOrder: 3 });
        const right = kind === 3 ? 1 : -1; // flanc côté quai dans le repère de la caisse
        if (doorsOf(kind).length) for (const side of [-1, 1]) for (const h of [-1, 1]) {
            const k = `${kind}${side}${h}`, f = near_(cached(`lf${k}`, () => leafGeometry(kind, side, h, false)), M.detail), q = near_(cached(`lg${k}`, () => leafGeometry(kind, side, h, true)), M.leafGlass, { renderOrder: 4 });
            if (side === right) leaves.push({ m: f, h, side }, { m: q, h, side });
        }
        if (i === 3) add(cached('panto', pantoGeometry), M.detail);
        if (kind >= 2) {
            for (const s of [-1, 1]) { const p = add(cached('logo', () => new THREE.PlaneGeometry(0.80, 1.0)), M.logo[id % M.logo.length], { renderOrder: 2 }); p.position.set(s * (HALF + 0.004), 0.93, L / 2 - 1.30); p.rotation.y = s * Math.PI / 2; }
            const sg = near_(cached('sign', () => new THREE.PlaneGeometry(1.35, 0.225)), new THREE.MeshBasicMaterial({ map: signTexture(line, dest[kind === 2 ? 0 : 1]) }));
            sg.material.color.setScalar(1.7); sg.position.set(0, 2.72, L / 2 - rake(2.72) - 0.17); sg.rotation.x = -0.28;
        }
        const P = places(kind);
        P.sit.forEach((p) => { if (Math.random() < 0.36) riders.push({ inner, x: p[0], z: p[1], yaw: p[2], clip: 'sit' }); });
        P.stand.forEach((p) => { if (Math.random() < 0.5) riders.push({ inner, x: p[0], z: p[1], yaw: p[2] + (Math.random() - 0.5), clip: 'idle' }); });
        if (kind === 2) riders.push({ inner, x: 0, z: L / 2 - 1.84, yaw: 0, clip: 'sit' });
        cars.push({ g, len: L, kind });
    });
    const bellows = [0, 1, 2, 3, 4, 5].map(() => { const b = new THREE.Mesh(cached('bel', bellowsGeometry), M.detail); b.castShadow = true; root.add(b); all.push(b); return b; });
    return { cars, bellows, leaves, parts: all, carMid: cars[3].g, close, shells, near, far, riders, detailed: null, v: 0, open: 0, dwell: 0, bell: 0 };
}

const _w = new THREE.Vector3(), _pos = new THREE.Vector3(), _rot = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _loc = new THREE.Matrix4(), _y = new THREE.Vector3(0, 1, 0);
/** Caisse de tram contenant ce point (marge r), en repère local ; null sinon. */
function carAt(x, z, r) {
    for (const t of _t.trams || []) for (const c of t.cars) {
        const p = c.g.position, dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > 49) continue;
        const a = c.g.rotation.y, cs = Math.cos(a), sn = Math.sin(a), lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) < HALF + 0.05 + r && Math.abs(lz) < c.len / 2 + GAP / 2 + r * 0.3) return { p, cs, sn, lx, lz };
    }
    return null;
}
/** Les rames sont solides : renvoie la position du joueur repoussée sur le côté. */
export function pushOutOfTrams(x, z, r) {
    const h = carAt(x, z, r); if (!h) return null; const nx = (h.lx < 0 ? -1 : 1) * (HALF + 0.06 + r);
    return { x: h.p.x + nx * h.cs + h.lz * h.sn, z: h.p.z - nx * h.sn + h.lz * h.cs };
}
/** La caméra passe au-dessus du toit au lieu de traverser la rame (elle semblait alors transparente). */
export function liftAboveTram(v) { const h = carAt(v.x, v.z, 0.55); if (h && v.y < h.p.y + 4.4) v.y = h.p.y + 4.4; }

/** Intérieur, vitrages, vantaux et voyageurs seulement pour les rames proches de la caméra. */
export function updateTramDetail(trams, cam) {
    _t.trams = trams;
    if (!cam) return;
    const list = []; let slow = 0, best = 1e9;
    for (const t of trams) {
        let d = 1e9; for (const c of t.cars) d = Math.min(d, Math.hypot(c.g.position.x - cam.x, c.g.position.z - cam.z));
        const seen = d < 520; if (seen !== t.seen) { t.seen = seen; t.parts.forEach((o) => { o.visible = seen; }); }
        if (!seen) { continue; }
        const on = d < DETAIL_R + (t.detailed ? 8 : 0);
        if (on !== t.detailed) { t.detailed = on; t.close.forEach((m) => { m.visible = on; }); t.shells.forEach((m) => { m.material = on ? t.near : t.far; m.castShadow = on; }); t.bellows.forEach((b) => { b.castShadow = on; }); }
        if (d < best) { best = d; slow = t.braking ? 1 : 0; }
        if (d < RIDER_R) {
            t.cars.forEach((c) => c.g.updateMatrixWorld(true));
            for (const r of t.riders) {
                _w.setFromMatrixPosition(r.inner.matrixWorld); if (Math.hypot(_w.x - cam.x, _w.z - cam.z) > RIDER_R) continue;
                _pos.set(r.x, FLOOR + 0.005, r.z); _rot.setFromAxisAngle(_y, r.yaw); r.matrix = r.matrix || new THREE.Matrix4(); r.matrix.multiplyMatrices(r.inner.matrixWorld, _loc.compose(_pos, _rot, _one)); list.push(r);
            }
        }
    }
    _t.brake.value += (slow - _t.brake.value) * 0.15;
    setRiders(list);
}

/** Abscisses des stations d'une ligne : quais projetés sur l'axe, quais jumeaux regroupés. */
export function projectStops(pts, stops) {
    const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const d = [];
    for (const [x, z] of stops) {
        let best = 9, at = -1;
        for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), q = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
            if (q < best) { best = q; at = acc[i - 1] + (acc[i] - acc[i - 1]) * t; }
        }
        if (at > 25 && at < acc[acc.length - 1] - 25) d.push(at);
    }
    d.sort((a, b) => a - b);
    const out = []; for (const v of d) { const l = out[out.length - 1]; if (l && v - l[0] < 60) { l.push(v); } else out.push([v]); }
    return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

/** Avance la rame et place les caisses. `rail(dist)` → {x, y, z, yaw} sur la voie de droite. */
export function tickTram(tr, dt, rail, player) {
    const dir = tr.dir, half = TRAM_LENGTH / 2;
    let target = V_MAX;
    if (tr.dwell > 0) {
        tr.dwell -= dt; tr.v = 0; target = 0; tr.braking = true;
        const want = tr.dwell > 1.6 && tr.dwell < DWELL - 0.6 ? 1 : 0;
        if (want === 0 && tr.open > 0.98 && tr.dwell <= 1.6) tramSound(tr, 'chime');
        tr.open += Math.max(-dt / 1.1, Math.min(dt / 1.1, want - tr.open));
    } else {
        tr.open = Math.max(0, tr.open - dt);
        let next = null;
        for (const s of tr.stopDists) { const ahead = (s - tr.dist) * dir; if (ahead > -0.6 && s !== tr.lastStop && (next === null || ahead < next[0])) next = [ahead, s]; }
        const end = dir > 0 ? tr.len - half - 1 - tr.dist : tr.dist - half - 1;
        const d = Math.max(0, Math.min(next ? next[0] : Infinity, end));
        target = Math.min(target, Math.sqrt(2 * A_BRAKE * Math.max(0, d - 0.15)));
        const a = rail(tr.dist + dir * half), b = rail(tr.dist + dir * (half + 16)); let bend = Math.abs(b.yaw - a.yaw) % (Math.PI * 2); if (bend > Math.PI) bend = Math.PI * 2 - bend;
        target = Math.min(target, V_MAX - Math.min(7.5, bend * 11));
        if (player) { // piéton ou voiture sur la voie : sonnette et freinage
            const dx = player.x - a.x, dz = player.z - a.z, f = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw), l = Math.abs(dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw));
            if (f > -1 && f < 30 && l < 2.2) { target = Math.min(target, Math.max(0, (f - 4) * 0.55)); if (tr.bell <= 0) { tramSound(tr, 'bell'); tr.bell = 2.4; } }
        }
        tr.bell -= dt;
        tr.braking = target < tr.v - 0.05;
        tr.v += Math.max(-2.6 * dt, Math.min(A_GO * dt, target - tr.v)); tr.v = Math.max(0, tr.v);
        tr.dist += dir * tr.v * dt;
        if (d < 0.5 && tr.v < 0.9) {
            if (next && next[0] <= end) { tr.dwell = DWELL; tr.lastStop = next[1]; }
            else { tr.dir = -dir; tr.lastStop = null; tr.dwell = 4; tr.v = 0; }
        }
    }
    let s = half;
    const ends = [];
    for (const c of tr.cars) {
        const f = rail(tr.dist + tr.dir * s), r = rail(tr.dist + tr.dir * (s - c.len)), h = Math.hypot(f.x - r.x, f.z - r.z) || 1;
        c.g.position.set((f.x + r.x) / 2, (f.y + r.y) / 2, (f.z + r.z) / 2);
        c.g.rotation.set(-Math.atan2(f.y - r.y, h), Math.atan2(f.x - r.x, f.z - r.z), 0, 'YXZ');
        ends.push([f, r]); s -= c.len + GAP;
    }
    tr.bellows.forEach((b, i) => { const p = ends[i][1], q = ends[i + 1][0]; b.position.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2); b.rotation.y = (Math.atan2(p.x - q.x, p.z - q.z)); });
    const o = tr.open * tr.open * (3 - 2 * tr.open), out = Math.min(1, o * 5) * 0.075;
    for (const l of tr.leaves) l.m.position.set(l.side * out, 0, l.h * o * 0.62);
}

export function setTramLight(hour) {
    const w = getDayWeights(hour); _t.night.value = Math.min(1, w.night + w.golden * 0.6);
    if (_t.mats) _t.mats.leafGlass.opacity = 0.955 - 0.255 * _t.night.value;
    _t.inside.value = 0.16 + _t.night.value * 0.55;
    if (_t.mats) _t.mats.glow.color.set('#fff3dc').multiplyScalar(1.1 + _t.night.value * 1.6);
}

// --- Sons synthétisés : aucun fichier à charger ---------------------------------------
const volume = () => (window._teaserActive || window.activeStudioLocation !== 'city' ? 0 : (window.masterVolume ?? 1) * (window.sfxVolume ?? 0.5));
function audio() {
    const ctx = window._gameAudioCtx; if (!ctx || ctx.state !== 'running') return null;
    if (_t.audio && _t.audio.ctx === ctx) return _t.audio;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let b = 0; for (let i = 0; i < len; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 9; }
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; n.connect(f).connect(out); n.start();
    const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'triangle'; og.gain.value = 0.05; o.connect(og).connect(out); o.start();
    return (window._tramAudio = _t.audio = { ctx, out, f, o, og });
}
/** Roulement et moteur de la rame la plus proche ; se coupe seul si la ville n'est plus affichée. */
export function updateTramAudio(trams, listener) {
    const A = audio(); if (!A || !listener) return;
    let best = null, bd = 70;
    for (const t of trams) for (const c of t.cars) { const d = Math.hypot(c.g.position.x - listener.x, c.g.position.z - listener.z); if (d < bd) { bd = d; best = t; } }
    const now = A.ctx.currentTime, g = best ? volume() * Math.pow(1 - bd / 70, 2) * (0.06 + 0.5 * best.v / V_MAX) : 0;
    A.out.gain.cancelScheduledValues(now); A.out.gain.setTargetAtTime(g, now, 0.12); A.out.gain.setTargetAtTime(0, now + 0.5, 0.15);
    if (best) { A.f.frequency.setTargetAtTime(160 + best.v * 75, now, 0.2); A.o.frequency.setTargetAtTime(70 + best.v * 52, now, 0.15); best.near = bd; }
    for (const t of trams) if (t !== best) t.near = 999;
}
function tramSound(tr, kind) {
    const A = audio(); if (!A || !(tr.near < 60)) return;
    const { ctx } = A, k = volume() * Math.pow(1 - tr.near / 60, 1.5) * 0.35, t0 = ctx.currentTime;
    const tone = (f, at, len, amp) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(k * amp, t0 + at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len); o.connect(g).connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.05); };
    if (kind === 'bell') for (const at of [0, 0.22]) { tone(1180, at, 0.7, 1); tone(2790, at, 0.35, 0.4); tone(4120, at, 0.2, 0.2); }
    else for (let i = 0; i < 4; i++) tone(i % 2 ? 880 : 1108, i * 0.2, 0.16, 0.5);
}
