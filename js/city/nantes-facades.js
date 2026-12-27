import { isSteepRoof } from './nantes-roofs.js';
import { insideLandmark } from './monuments-detail.js';
import { LAMP_GLSL, MNT_GLSL, mntUniform, surfaceUniforms } from './city-surfaces.js';
import { THREE } from '../core/libs.js';
import { getQuality, onQualityChange } from '../core/quality.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';

/**
 * Façades nantaises en vrai relief (immeubles XVIIIe / haussmanniens en tuffeau).
 * Les emprises et hauteurs viennent de l'IGN (scripts/build_facades.mjs) ; le dessin suit les photos
 * de la Place Royale et de Graslin : rez-de-chaussée à refends, portes-fenêtres étroites en retrait,
 * balcon filant au 1er, garde-corps en fer forgé, corniche moulurée, brisis d'ardoise à lucarnes.
 *
 * Le parement est posé SKIN mètres devant les murs des tuiles GLB, qui restent en place derrière :
 * si ce fichier ne charge pas, la ville d'origine s'affiche telle quelle.
 */
const SKIN = 0.36, FRONT = SKIN, GLASS = 0.10, CELL = 116;
const _f = { root: null, cells: [], queue: [], pumping: false, px: 0, pz: 0, ground: null, mats: null, lastX: Infinity, lastZ: Infinity, lastDist: 0, detail: { value: null }, detailOn: { value: 0 }, night: { value: 0 }, day: { value: 1 } };

const rng = (seed) => { let s = (seed * 2654435761) >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// --- Accumulateur de géométrie -------------------------------------------------
const BUFS = ['stone', 'plaster', 'brick', 'panel', 'rust', 'open', 'paint', 'sign', 'slate', 'cygale'];
class Buf {
    constructor(extra = false) { this.p = []; this.n = []; this.u = []; this.c = []; this.x = extra ? [] : null; this.i = []; }
    quad(a, b, c, d, n, uv, col, col2 = col, x = null) {
        const o = this.p.length / 3;
        this.p.push(...a, ...b, ...c, ...d);
        this.n.push(...n, ...n, ...n, ...n);
        this.u.push(...uv);
        this.c.push(...col, ...col, ...col2, ...col2);
        if (this.x) this.x.push(...x, ...x, ...x, ...x);
        this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    geometry() {
        if (!this.i.length) return null;
        const g = new THREE.BufferGeometry(), n = this.n.length / 3;
        const nor = new Int8Array(n * 4), col = new Uint8Array(n * 4).fill(255);
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
            nor[i * 4 + k] = Math.round(THREE.MathUtils.clamp(this.n[i * 3 + k], -1, 1) * 127);
            col[i * 4 + k] = Math.round(THREE.MathUtils.clamp(this.c[i * 3 + k], 0, 1) * 255);
        }
        const interleaved = (arr, size) => new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(arr, 4), size, 0, true);
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
        g.setAttribute('normal', interleaved(nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
        g.setAttribute('color', interleaved(col, 3));
        if (this.x) g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.x, 4));
        g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
        g.computeBoundingSphere();
        return g;
    }
}

// --- Matières ------------------------------------------------------------------
function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
function tex(c, srgb, repeat = true) {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
}

/** Pierre de taille : 4,8 m de côté. `groove` : refends creusés du rez-de-chaussée. */
function stoneMaps(groove) {
    const S = 1024, m = S / 4.8, course = groove ? 0.48 : 0.32, rows = Math.round(4.8 / course), rh = S / rows, bw = (groove ? 1.2 : 0.8) * m, r = rng(groove ? 7 : 3);
    const col = canvas(S, S, () => {}), bmp = canvas(S, S, () => {}), a = col.getContext('2d'), b = bmp.getContext('2d');
    a.fillStyle = '#f4efe2'; a.fillRect(0, 0, S, S); b.fillStyle = '#b4b4b4'; b.fillRect(0, 0, S, S);
    for (let y = 0; y < rows; y++) for (let x = -1; x <= S / bw + 1; x++) {
        const px = x * bw + (y % 2 ? bw / 2 : 0), v = 0.90 + r() * 0.12, w = (r() - 0.5) * 10;
        a.fillStyle = `rgb(${244 * v + w},${238 * v},${224 * v - w})`; a.fillRect(px, y * rh, bw, rh);
        const j = groove ? 11 : 2;
        a.fillStyle = groove ? 'rgba(92,82,64,.55)' : 'rgba(120,108,86,.35)';
        a.fillRect(px, y * rh, bw, groove ? 7 : 1.6); if (!groove || y % 2) a.fillRect(px, y * rh, groove ? 3 : 1.6, rh);
        b.fillStyle = groove ? '#101010' : '#7a7a7a';
        b.fillRect(px, y * rh, bw, j); if (!groove) b.fillRect(px, y * rh, j, rh);
    }
    for (let i = 0; i < 26000; i++) {
        const x = r() * S, y = r() * S, k = r();
        a.fillStyle = k > 0.5 ? `rgba(255,252,240,${0.10 * k})` : `rgba(96,84,62,${0.10 * (1 - k)})`; a.fillRect(x, y, 1 + r() * 2.4, 1 + r() * 2);
        if (i % 3 === 0) { b.fillStyle = `rgba(${k > 0.4 ? '255,255,255' : '0,0,0'},.13)`; b.fillRect(x, y, 2, 2); }
    }
    return { map: tex(col, true), bumpMap: tex(bmp, false) };
}

/** Brique 22 x 6,5 cm, appareil en panneresses. */
function brickMaps() {
    const S = 1024, col = canvas(S, S, () => {}), bmp = canvas(S, S, () => {}), a = col.getContext('2d'), b = bmp.getContext('2d'), r = rng(31), rows = 32, cols = 11, rh = S / rows, cw = S / cols;
    a.fillStyle = '#a89c8c'; a.fillRect(0, 0, S, S); b.fillStyle = '#3a3a3a'; b.fillRect(0, 0, S, S);
    for (let y = 0; y < rows; y++) for (let x = -1; x <= cols; x++) { const v = 0.74 + r() * 0.42, w = r() * 26, px = (x + (y % 2) * 0.5) * cw; a.fillStyle = `rgb(${142 * v + w},${92 * v + w * 0.45},${74 * v + w * 0.2})`; a.fillRect(px + 3, y * rh + 3, cw - 5, rh - 5); b.fillStyle = `rgb(${190 + r() * 40},${190},${190})`; b.fillRect(px + 3, y * rh + 3, cw - 5, rh - 5); }
    for (let i = 0; i < 16000; i++) { a.fillStyle = r() > 0.5 ? 'rgba(255,220,190,.10)' : 'rgba(40,16,8,.14)'; a.fillRect(r() * S, r() * S, 2, 2); }
    const m = { map: tex(col, true), bumpMap: tex(bmp, false) }; m.map.repeat.set(1.9, 1.9); m.bumpMap.repeat.set(1.9, 1.9); return m;
}
/** Bardage contemporain : lames verticales et joints creux. */
function panelMaps() {
    const S = 512, col = canvas(S, S, () => {}), bmp = canvas(S, S, () => {}), a = col.getContext('2d'), b = bmp.getContext('2d'), r = rng(47), n = 24, w = S / n;
    for (let i = 0; i < n; i++) { const v = 232 + r() * 23; a.fillStyle = `rgb(${v},${v},${v})`; a.fillRect(i * w, 0, w, S); a.fillStyle = 'rgba(0,0,0,.42)'; a.fillRect(i * w, 0, 2.4, S); b.fillStyle = '#c8c8c8'; b.fillRect(i * w, 0, w, S); b.fillStyle = '#202020'; b.fillRect(i * w, 0, 3, S); }
    a.fillStyle = 'rgba(0,0,0,.3)'; for (const y of [0, S / 2]) a.fillRect(0, y, S, 2); for (let i = 0; i < 1400; i++) { a.fillStyle = 'rgba(0,0,0,.035)'; a.fillRect(r() * S, r() * S, 1.5, 20 + r() * 60); }
    return { map: tex(col, true), bumpMap: tex(bmp, false) };
}
/** Enduit à la chaux taloché : grain fin, sans joints. */
function plasterMaps() {
    const S = 512, col = canvas(S, S, () => {}), bmp = canvas(S, S, () => {}), a = col.getContext('2d'), b = bmp.getContext('2d'), r = rng(23);
    a.fillStyle = '#f3f0ea'; a.fillRect(0, 0, S, S); b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
        const x = r() * S, y = r() * S, k = r(), w = 2 + r() * 14, h = 1 + r() * 4;
        a.fillStyle = k > 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(90,76,58,.05)'; a.fillRect(x, y, w, h);
        b.fillStyle = k > 0.5 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)'; b.fillRect(x, y, w, h);
    }
    return { map: tex(col, true), bumpMap: tex(bmp, false) };
}

const NOISE = `float fh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(fh(i), fh(i+vec2(1,0)), f.x), mix(fh(i+vec2(0,1)), fh(i+vec2(1,1)), f.x), f.y); }
`;
const WORLD_V = (sh) => sh.replace('#include <project_vertex>', '#include <project_vertex>\n vec4 fwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n fwp = instanceMatrix * fwp;\n#endif\n vFW = (modelMatrix * fwp).xyz;');

/** Patine : coulures sous les corniches, voile de pollution, variations d'un pan à l'autre. */
function patina(mat, key, detail = 0) {
    mat.onBeforeCompile = (s) => {
        if (detail) { s.uniforms.uDetail = _f.detail; s.uniforms.uDetailOn = _f.detailOn; }
        Object.assign(s.uniforms, surfaceUniforms, mntUniform);
        s.vertexShader = 'varying vec3 vFW;\n' + WORLD_V(s.vertexShader);
        s.fragmentShader = 'varying vec3 vFW;\n' + NOISE + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            { float al = vFW.x * 0.83 + vFW.z * 0.77;
              float streak = fn(vec2(al * 2.6, vFW.y * 0.16)) * fn(vec2(al * 7.0, vFW.y * 0.35));
              float veil = fn(vec2(al * 0.13, vFW.y * 0.11));
              diffuseColor.rgb *= mix(1.05, 0.80, smoothstep(0.30, 0.75, streak)) * mix(0.90, 1.06, veil);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 0.98, 0.88), veil);
              ${detail ? `if (uDetailOn > 0.5) { vec2 du = DUV; vec3 q = texture2D(uDetail, du).rgb * 0.62 + texture2D(uDetail, du * 0.31 + 0.17).rgb * 0.38; gDet = q; float near = smoothstep(90.0, 20.0, length(vViewPosition)); diffuseColor.rgb *= 1.0 + (q.b - 0.5) * ${(detail * 1.5).toFixed(2)} * (0.45 + 0.55 * near); }` : ''} }`)
            .replace('#include <normal_fragment_maps>', detail ? `#include <normal_fragment_maps>
              if (uDetailOn > 0.5) { vec2 du = DUV; vec3 n = vec3((gDet.rg * 2.0 - 1.0) * ${(detail * 1.6).toFixed(2)}, 1.0), q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(du), s1 = dFdy(du); vec3 a = cross(q1, normal), b = cross(normal, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float k = max(dot(T, T), dot(B, B)); k = k == 0.0 ? 0.0 : inversesqrt(k); normal = normalize(T * k * n.x + B * k * n.y + normal); }` : '#include <normal_fragment_maps>');
        s.fragmentShader = `${LAMP_GLSL} ${MNT_GLSL}\n` + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { float hy = vFW.y - landY(vFW.xz); totalEmissiveRadiance += diffuseColor.rgb * lampLight(vFW.xz) * 0.75 * smoothstep(-0.5, 1.5, hy) * exp(-max(0.0, hy - 3.0) * 0.26); }');
        if (detail) s.fragmentShader = 'uniform sampler2D uDetail; uniform float uDetailOn; vec3 gDet = vec3(0.5);\n#define DUV (vMapUv * 2.4)\n' + s.fragmentShader;
    };
    mat.customProgramCacheKey = () => `facade-${key}`;
    return mat;
}

/**
 * Vitrages, devantures et portes dessinés par le shader (nets à toute distance, 2 triangles).
 * aWin = (type + graine, graine2, largeur m, hauteur m) ; type 0 fenêtre, 1 vitrine, 2 porte, 3 baie moderne.
 */
function openingMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.5, metalness: 0, envMapIntensity: 1.35 });
    mat.onBeforeCompile = (s) => {
        s.uniforms.uNight = _f.night; s.uniforms.uDay = _f.day;
        s.vertexShader = 'attribute vec4 aWin; varying vec4 vWin; varying vec3 vTV; varying vec2 vWuv; varying vec3 vFW;\n' + WORLD_V(s.vertexShader)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vWin = aWin; vWuv = uv;
                { vec3 V = cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz; vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), normal)); vTV = vec3(dot(V, R), V.y, dot(V, normal)); }`);
        s.fragmentShader = 'varying vec4 vWin; varying vec3 vTV; varying vec2 vWuv; varying vec3 vFW; uniform float uNight, uDay; float gGlass; vec3 gGlow;\n' + NOISE
            + 'float band(float x, float c, float hw){ float w = max(fwidth(x), 0.0005); return 1.0 - smoothstep(hw - w, hw + w, abs(x - c)); }\n'
            + s.fragmentShader.replace('#include <color_fragment>', `
                {
                    float kind = floor(vWin.x + 0.0001), r1 = fract(vWin.x), r2 = vWin.y; vec2 sz = vWin.zw, p = vWuv * sz;
                    vec3 tint = vColor; float frame = 0.0; vec3 fcol = vec3(0.80, 0.79, 0.75); vec3 room = vec3(0.0); gGlow = vec3(0.0);
                    float edge = max(max(band(p.x, 0.0, 0.075), band(p.x, sz.x, 0.075)), max(band(p.y, 0.0, 0.10), band(p.y, sz.y, 0.075)));
                    vec2 q = p - vTV.xy / max(vTV.z, 0.05) * 1.5;                       // fond de pièce vu en parallaxe
                    float lit = step(0.60, fract(r1 * 7.13 + r2 * 3.7));
                    if (kind < 0.5 || kind > 2.5) {
                        if (kind < 0.5) {
                            float tr = sz.y * 0.76;
                            frame = max(edge, max(band(p.x, sz.x * 0.5, 0.055), sz.y > 1.7 ? band(p.y, tr, 0.05) : 0.0));
                            frame = max(frame, max(band(p.y, tr * 0.34, 0.016), band(p.y, tr * 0.67, 0.016)));
                            fcol = r2 > 0.82 ? vec3(0.42, 0.46, 0.47) : fcol;
                        } else { frame = max(edge, max(band(p.x, sz.x * 0.62, 0.03), 0.0)); fcol = vec3(0.16, 0.17, 0.18); }
                        float lamp = exp(-length(vec2(q.x - sz.x * 0.5, (q.y - sz.y * 0.9) * 0.8)) * 0.55);
                        room = vec3(0.035, 0.032, 0.03) * (0.6 + fn(q * 1.3 + r1 * 50.0));
                        vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.80, 0.55), r2);
                        gGlow = warm * (0.25 + lamp * 1.3) * (0.75 + 0.5 * fn(q * 2.4 + r2 * 30.0)) * lit * uNight;
                        // rideaux
                        float open = 0.16 + 0.22 * fract(r2 * 9.7);
                        float cur = step(0.45, fract(r1 * 3.3)) * (1.0 - smoothstep(open - 0.05, open, abs(0.5 - abs(vWuv.x - 0.5)) ));
                        float fold = 0.72 + 0.28 * sin(vWuv.x * 95.0 + r1 * 20.0);
                        room = mix(room, vec3(0.62, 0.59, 0.53) * fold, cur * 0.75); gGlow *= mix(1.0, 0.75 * fold, cur);
                        // store roulant plus ou moins baissé
                        float bl = step(0.74, r2) * (0.25 + 0.75 * fract(r1 * 5.1)), sh = step(1.0 - bl, vWuv.y) * (1.0 - edge);
                        float slat = 0.90 + 0.10 * smoothstep(0.1, 0.4, abs(fract(p.y / 0.055) - 0.5));
                        if (kind < 0.5) { frame = max(frame * (1.0 - sh), sh); fcol = mix(fcol, vec3(0.83, 0.82, 0.79) * slat, sh); }
                    } else if (kind < 1.5) {
                        fcol = tint; float n = max(1.0, floor(sz.x / 1.35 + 0.5));
                        frame = max(edge, 1.0 - smoothstep(0.035, 0.05, abs(fract(p.x / sz.x * n + 0.5) - 0.5) * sz.x / n));
                        frame = max(frame, step(p.y, 0.48)); frame = max(frame, band(p.y, sz.y - 0.62, 0.04));
                        if (p.y < 0.48) fcol *= 0.80 + 0.35 * band(fract(p.x / sz.x * n) , 0.5, 0.36) * band(p.y, 0.24, 0.15);
                        // intérieur de boutique : fond clair, rayonnages flous et spots
                        float shelves = 0.65 + 0.35 * smoothstep(0.08, 0.2, abs(fract(q.y / 0.62) - 0.5));
                        float items = fn(vec2(q.x * 3.4 + r1 * 60.0, floor(q.y / 0.62) * 7.0 + r2 * 9.0));
                        vec3 goods = mix(vec3(0.52, 0.40, 0.28), mix(vec3(0.62, 0.55, 0.46), vec3(0.34, 0.40, 0.42), r2), items);
                        float spot = 0.30 + 0.95 * exp(-pow((fract(q.x / 1.1 + r2) - 0.5) * 3.0, 2.0)) * smoothstep(-0.8, 2.4, q.y);
                        room = goods * 0.10;
                        gGlow = goods * vec3(1.0, 0.80, 0.56) * shelves * spot * (0.26 + 1.15 * uNight) * step(0.12, r2);
                    } else {
                        frame = 1.0; vec2 h = vec2(abs(p.x - sz.x * 0.5), p.y); float leaf = sz.x * 0.25;
                        float pan = band(h.x, leaf, leaf * 0.62) * max(band(p.y, 0.55, 0.32), band(p.y, 1.55, 0.50));
                        float rim = band(h.x, leaf, leaf * 0.62 + 0.03) * max(band(p.y, 0.55, 0.35), band(p.y, 1.55, 0.53)) - pan;
                        fcol = tint * (1.0 - 0.45 * rim) * (1.0 - 0.7 * band(p.x, sz.x * 0.5, 0.012)) * (0.92 + 0.16 * pan);
                        if (p.y > 2.35 && edge < 0.5) { frame = band(p.x, sz.x * 0.5, 0.03); room = vec3(0.03); gGlow = vec3(1.0, 0.7, 0.4) * 0.5 * uNight * lit; }
                        fcol = mix(fcol, vec3(0.75, 0.56, 0.22), band(h.x, 0.10, 0.025) * band(p.y, 1.05, 0.04));
                    }
                    gGlass = 1.0 - clamp(frame, 0.0, 1.0);
                    diffuseColor.rgb = mix(fcol, room, gGlass); gGlow *= gGlass;
                }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.55, 0.045, gGlass);')
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
                { vec2 pane = floor(vWuv * vec2(2.0, 3.0)); vec2 j = vec2(fh(pane + vWin.xy * 31.0), fh(pane + vWin.yx * 17.0)) - 0.5; normal = normalize(normal + vec3(j * (vWin.x >= 1.0 && vWin.x < 2.0 ? 0.008 : 0.03), 0.0) * gGlass); }`)
            .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
                material.specularColor = mix(material.specularColor, vWin.x >= 1.0 && vWin.x < 2.0 ? vec3(0.055) : vec3(0.13, 0.14, 0.15), gGlass); // double reflet du vitrage`)
            .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;');
    };
    mat.customProgramCacheKey = () => 'facade-opening';
    return mat;
}

const SIGNS = ['CAFÉ DU TRÔNE', 'VINYL ROYALE', 'BOULANGERIE BASSLIN', 'MAISON POMMEREY', 'TABAC · PRESSE', 'PHARMACIE', 'LIBRAIRIE DU MIX', 'SNEAK\'BEATS', 'BRASSERIE LA LOYRE', 'FLEURS D\'ERDE', 'BIJOUTERIE 44', 'COIFFURE 808', 'CHOCOLATIER', 'OPTIQUE BASSLIN', 'LE PETIT MIX', 'CAVE À SAMPLES'];
function signTexture() {
    return tex(canvas(1024, 1024, (g, W) => {
        g.textAlign = 'center'; g.textBaseline = 'middle';
        SIGNS.forEach((s, i) => {
            g.clearRect(0, i * 64, W, 64);
            g.font = `600 ${i % 3 === 1 ? 40 : 38}px ${i % 3 === 0 ? 'Georgia, serif' : (i % 3 === 1 ? 'Outfit, Futura, sans-serif' : 'Didot, Georgia, serif')}`;
            g.fillStyle = '#ffffff'; g.fillText(s.split('').join(i % 2 ? '\u200a' : ' '), W / 2, i * 64 + 34, W * 0.92);
        });
    }), true, false);
}

/** Grande enseigne de la brasserie face au théâtre : lettres dorées sur boiserie verte. */
function cygaleTexture() {
    return tex(canvas(1024, 64, (g, W, H) => {
        g.fillStyle = '#0d2a20'; g.fillRect(0, 0, W, H); g.strokeStyle = '#b8964e'; g.lineWidth = 3; g.strokeRect(6, 6, W - 12, H - 12);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e8c77a'; g.font = '600 42px Didot, Georgia, serif'; g.fillText('L A   C Y G A L E', W / 2, H / 2 + 2);
        g.font = 'italic 26px Georgia, serif'; g.fillText('brasserie', W * 0.16, H / 2 + 2); g.fillText('depuis 1895', W * 0.84, H / 2 + 2);
    }), true, false);
}

/** Panneau de ferronnerie (découpe alpha) : barreaux, volutes et lisses, 1 motif = 1 m. */
function ironTexture() {
    const c = canvas(512, 512, (g, W, H) => {
        g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round';
        g.fillRect(0, 6, W, 20); g.fillRect(0, 92, W, 13); g.fillRect(0, H - 84, W, 13); g.fillRect(0, H - 22, W, 16);
        g.lineWidth = 12;
        for (let i = 0; i < 8; i++) { const x = (i + 0.5) * W / 8; g.beginPath(); g.moveTo(x, 10); g.lineTo(x, H - 10); g.stroke(); }
        g.lineWidth = 9;
        for (let i = 0; i < 4; i++) {
            const x = (i + 0.5) * W / 4;
            [59, H - 47].forEach((y) => { g.beginPath(); g.arc(x, y, 22, 0, 7); g.stroke(); });
            g.beginPath(); g.ellipse(x, H * 0.47, 26, 72, 0, 0, 7); g.stroke();
            g.beginPath(); g.arc(x - 18, H * 0.47, 15, 0, 7); g.arc(x + 18, H * 0.47, 15, 0, 7); g.stroke();
        }
    });
    const t = tex(c, false); t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

function materials() {
    if (_f.mats) return _f.mats;
    const st = stoneMaps(false), ru = stoneMaps(true);
    const M = {
        stone: patina(new THREE.MeshStandardMaterial({ ...st, bumpScale: 0.9, vertexColors: true, roughness: 0.88 }), 'stone', 0.55),
        plaster: patina(new THREE.MeshStandardMaterial({ ...plasterMaps(), bumpScale: 0.8, vertexColors: true, roughness: 0.93 }), 'plaster', 0.30),
        brick: patina(new THREE.MeshStandardMaterial({ ...brickMaps(), bumpScale: 1.4, vertexColors: true, roughness: 0.92 }), 'brick', 0.20),
        panel: patina(new THREE.MeshStandardMaterial({ ...panelMaps(), bumpScale: 1.6, vertexColors: true, roughness: 0.62, metalness: 0.08 }), 'panel'),
        rust: patina(new THREE.MeshStandardMaterial({ ...ru, bumpScale: 3.2, vertexColors: true, roughness: 0.90 }), 'rust', 0.55),
        open: openingMaterial(),
        paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide }),
        sign: new THREE.MeshStandardMaterial({ map: signTexture(), vertexColors: true, roughness: 0.5, alphaTest: 0.35, emissive: '#ffe2b0', emissiveIntensity: 0 }),
        slate: patina(new THREE.MeshStandardMaterial({ map: slateTexture(), vertexColors: true, roughness: 0.52, metalness: 0.12, color: '#d6cbbd' }), 'slate'),
        cygale: new THREE.MeshStandardMaterial({ map: cygaleTexture(), vertexColors: true, roughness: 0.4, metalness: 0.2, emissive: '#ffe2b0', emissiveIntensity: 0 }),
        iron: new THREE.MeshStandardMaterial({ color: '#15181b', alphaMap: ironTexture(), alphaTest: 0.32, side: THREE.DoubleSide, roughness: 0.48, metalness: 0.6 }),
        trim: patina(new THREE.MeshStandardMaterial({ color: '#efe9da', roughness: 0.86 }), 'trim')
    };
    M.sign.emissiveMap = M.sign.map; M.cygale.emissiveMap = M.cygale.map;
    M.iron.alphaToCoverage = true;
    Object.values(M).forEach((m) => setupMaterialForCsm(m));
    _f.mats = M;
    return M;
}
function slateTexture() {
    return tex(canvas(512, 512, (g, W) => {
        const r = rng(11); g.fillStyle = '#3b424c'; g.fillRect(0, 0, W, W);
        for (let y = 0; y < 16; y++) for (let x = -1; x < 11; x++) {
            const v = 50 + r() * 26, px = x * 51.2 + (y % 2 ? 25.6 : 0);
            g.fillStyle = `rgb(${v},${v + 7},${v + 17})`; g.fillRect(px, y * 32, 50, 31);
            g.fillStyle = 'rgba(8,10,14,.6)'; g.fillRect(px, y * 32 + 29, 51, 3); g.fillRect(px + 49.5, y * 32, 1.7, 32);
        }
    }), true);
}

// --- Éléments répétés (instanciés) ----------------------------------------------
/** Boîtes [x0,x1,y0,y1,z0,z1] fusionnées ; +Z = vers la rue. */
function boxes(list) {
    const b = new Buf();
    for (const [x0, x1, y0, y1, z0, z1] of list) addBox(b, (x, y, z) => [x, y, z], x0, x1, y0, y1, z0, z1, [1, 1, 1], [1, 0, 0], [0, 0, 1]);
    return b.geometry();
}
function addBox(b, P, x0, x1, y0, y1, z0, z1, col, X, N) {
    const nx = X.map((v) => -v), uv = (w, h) => [0, 0, w, 0, w, h, 0, h];
    b.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), N, uv(x1 - x0, y1 - y0), col);
    b.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), nx, uv(z1 - z0, y1 - y0), col);
    b.quad(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), X, uv(z1 - z0, y1 - y0), col);
    b.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), [0, 1, 0], uv(x1 - x0, z1 - z0), col);
    b.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), [0, -1, 0], uv(x1 - x0, z1 - z0), col.map((v) => v * 0.6));
}
function ironPanel(w, d, rep) {
    const b = new Buf(), h = 0.92, c = [1, 1, 1], hw = w / 2;
    b.quad([-hw, 0, d], [hw, 0, d], [hw, h, d], [-hw, h, d], [0, 0, 1], [0, 0, rep, 0, rep, 1, 0, 1], c);
    if (d > 0.05 && rep < 2.5) {
        b.quad([-hw, 0, 0], [-hw, 0, d], [-hw, h, d], [-hw, h, 0], [-1, 0, 0], [0, 0, d, 0, d, 1, 0, 1], c);
        b.quad([hw, 0, d], [hw, 0, 0], [hw, h, 0], [hw, h, d], [1, 0, 0], [0, 0, d, 0, d, 1, 0, 1], c);
    }
    return b.geometry();
}
// --- Sculptures des lieux connus -----------------------------------------------------------------
function mergeParts(list) {
    const gs = list.map((g) => (g.index ? g.toNonIndexed() : g)), out = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
        const a = new Float32Array(gs.reduce((n, g) => n + g.attributes[name].array.length, 0)); let o = 0;
        for (const g of gs) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
        out.setAttribute(name, new THREE.BufferAttribute(a, size));
    }
    return out;
}
/** Mascaron (tête sculptée à la clé des baies) : origine au centre, +Z vers la rue. */
function mascaronGeo() {
    const S = (r, x, y, z, sx, sy, sz) => { const g = new THREE.SphereGeometry(r, 9, 7); g.scale(sx, sy, sz); g.translate(x, y, z); return g; };
    const beard = new THREE.ConeGeometry(0.1, 0.22, 8); beard.rotateX(Math.PI); beard.translate(0, -0.2, 0.09);
    const crown = new THREE.BoxGeometry(0.36, 0.08, 0.16); crown.translate(0, 0.21, 0.08);
    const curls = [-1, 1].map((e) => { const g = new THREE.TorusGeometry(0.072, 0.034, 6, 10); g.translate(e * 0.175, 0.05, 0.07); return g; });
    return mergeParts([S(0.14, 0, 0.02, 0.09, 1, 1.18, 0.85), S(0.034, 0, -0.005, 0.215, 1, 1.5, 1), S(0.05, 0, 0.07, 0.17, 2.3, 0.55, 0.8), S(0.04, 0, -0.085, 0.18, 2, 0.55, 0.8), beard, crown, ...curls]);
}
/** Console à volutes sous les balcons. */
function consoleGeo() {
    const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0.40, 0); s.bezierCurveTo(0.44, -0.17, 0.20, -0.09, 0.14, -0.24); s.bezierCurveTo(0.10, -0.34, 0.17, -0.47, 0, -0.52); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: false, curveSegments: 5 }); g.rotateY(-Math.PI / 2); g.translate(0.065, 0, 0); return g;
}
/** Arc en plein cintre posé sur une baie rectangulaire (largeur 1, sommet en y = 0) : écoinçons, archivolte et clé. */
function archGeo() {
    const half = (e) => { const s = new THREE.Shape(); s.moveTo(e * 0.5, -0.5); s.lineTo(e * 0.5, 0); s.lineTo(0, 0); s.absarc(0, -0.5, 0.5, Math.PI / 2, e > 0 ? 0 : Math.PI, e > 0); return s; };
    const fill = new THREE.ShapeGeometry([half(1), half(-1)], 8); fill.translate(0, 0, -0.12);
    const r = new THREE.Shape(); r.absarc(0, -0.5, 0.595, 0, Math.PI, false); r.absarc(0, -0.5, 0.5, Math.PI, 0, true);
    const ring = new THREE.ExtrudeGeometry(r, { depth: 0.1, bevelEnabled: false, curveSegments: 10 }); ring.translate(0, 0, -0.04);
    const key = new THREE.BoxGeometry(0.12, 0.19, 0.18); key.translate(0, 0.03, 0.02);
    return mergeParts([fill, ring, key]);
}

// Lieux connus (axes relevés sur OpenStreetMap) : chacun reçoit ses détails propres
const STRASBOURG = [[569, -179], [257, -806]], FOSSE = [[-168, 68], [-400, 180], [-579, 267], [-900, 470], [-1200, 638]];
const nearLine = (x, z, line, d) => line.some(([bx, bz], i) => { if (!i) return false; const [ax, az] = line[i - 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * t, z - az - dz * t) < d; });
function placeOf(x, z, feydeau) {
    if (Math.hypot(x + 60, z + 213) < 68) return 'royale';
    if (Math.hypot(x + 356, z + 68) < 75) return 'graslin';
    if (feydeau) return 'feydeau';
    if (nearLine(x, z, STRASBOURG, 24)) return 'strasbourg';
    if (nearLine(x, z, FOSSE, 45)) return 'fosse';
    return '';
}

let _parts = null;
function parts() {
    if (_parts) return _parts;
    const W = 0.56, k = 0.17;
    _parts = {
        // Chambranle + appui + clé, à l'échelle d'une baie de 1,12 × 1 m
        surround: { geo: boxes([[-W - k, -W, 0, 1, 0, 0.07], [W, W + k, 0, 1, 0, 0.07], [-W - k, W + k, 1, 1.07, 0, 0.08], [-W - k - 0.07, W + k + 0.07, 1.07, 1.10, 0, 0.17], [-W - k - 0.05, W + k + 0.05, -0.05, 0, 0, 0.16]]), mat: 'trim', dist: 95 },
        slab: { geo: boxes([[-0.86, 0.86, -0.12, 0, 0, 0.42], [-0.70, -0.56, -0.36, -0.12, 0, 0.26], [0.56, 0.70, -0.36, -0.12, 0, 0.26]]), mat: 'trim', dist: 170, shadow: true },
        iron: { geo: ironPanel(1.62, 0.36, 2), mat: 'iron', dist: 230 },
        longSlab: { geo: boxes([[-0.5, 0.5, -0.16, 0, 0, 0.88], [-0.41, -0.355, -0.44, -0.16, 0, 0.44], [0.355, 0.41, -0.44, -0.16, 0, 0.44]]), mat: 'trim', dist: 240, shadow: true },
        longIron: { geo: ironPanel(1, 0.82, 3), mat: 'iron', dist: 300 },
        arch: { geo: archGeo(), mat: 'trim', dist: 180 },
        mascaron: { geo: mascaronGeo(), mat: 'trim', dist: 95 },
        console: { geo: consoleGeo(), mat: 'trim', dist: 130 },
        // Lucarne : jouées, linteau, fronton de zinc
        dormer: { geo: boxes([[-0.72, -0.48, 0, 1.75, -1.7, 0.02], [0.48, 0.72, 0, 1.75, -1.7, 0.02], [-0.72, 0.72, 1.55, 1.82, -1.7, 0.04], [-0.86, 0.86, 1.82, 1.94, -1.8, 0.16], [-0.72, 0.72, -0.12, 0.14, -0.3, 0.10]]), mat: 'trim', dist: 330 }
    };
    return _parts;
}

// --- Construction ----------------------------------------------------------------
const AWN = [[0.42, 0.07, 0.08], [0.06, 0.20, 0.15], [0.09, 0.13, 0.26], [0.72, 0.66, 0.54], [0.30, 0.30, 0.31]];
const SHOP = [[0.05, 0.09, 0.08], [0.03, 0.04, 0.05], [0.20, 0.03, 0.04], [0.04, 0.07, 0.15], [0.16, 0.10, 0.06], [0.50, 0.47, 0.40]];
const PLASTER = [[0.86, 0.80, 0.68], [0.85, 0.70, 0.52], [0.80, 0.62, 0.50], [0.88, 0.84, 0.76], [0.74, 0.72, 0.66], [0.84, 0.74, 0.60], [0.70, 0.56, 0.44]];
const BRICK = [[0.92, 0.80, 0.74], [0.80, 0.68, 0.62], [1.0, 0.90, 0.82], [0.72, 0.62, 0.60]];
const BETON = [[0.74, 0.72, 0.68], [0.82, 0.79, 0.72], [0.66, 0.65, 0.62], [0.84, 0.83, 0.80], [0.76, 0.70, 0.60]];
const CLAD = [[0.86, 0.87, 0.86], [0.16, 0.17, 0.18], [0.42, 0.26, 0.16], [0.52, 0.40, 0.28], [0.60, 0.62, 0.62], [0.80, 0.78, 0.72], [0.30, 0.36, 0.32]];
const TOWER = [[0.30, 0.31, 0.32], [0.62, 0.62, 0.60], [0.18, 0.20, 0.22], [0.46, 0.44, 0.40]];
const WOOD = [[0.17, 0.10, 0.06], [0.26, 0.08, 0.06], [0.10, 0.09, 0.08], [0.14, 0.18, 0.20], [0.30, 0.19, 0.11]];
const DOOR = [[0.05, 0.12, 0.09], [0.05, 0.08, 0.17], [0.17, 0.08, 0.04], [0.22, 0.03, 0.04], [0.13, 0.14, 0.15]];

function buildBuilding(B, id, cell, ground) {
    const R = rng(id + 101), modern = !!B.m, H = B.g - B.b, timber = B.k === 2, plaster = B.k === 3 || timber, feydeau = B.k === 4, brick = B.k === 5, contemp = B.k === 7, tower = B.k === 8, concrete = modern && !contemp && !tower;
    const mx = B.e.reduce((a, q) => a + q[0], 0) / B.e.length, mz = B.e.reduce((a, q) => a + q[1], 0) / B.e.length, place = modern || brick || timber ? '' : placeOf(mx, mz, feydeau);
    const arcade = place === 'royale' || place === 'graslin' || place === 'feydeau', heads = place === 'royale' || place === 'feydeau' || (place === 'fosse' && id % 2 === 0), corbels = !!place, uniform = place === 'royale' || place === 'graslin';
    const warm = R(), t = uniform ? 0.93 : 0.80 + R() * 0.17, pickT = (A) => A[Math.floor(R() * A.length)].map((v) => v * (0.92 + t * 0.09)), tint = tower ? pickT(TOWER) : contemp ? pickT(CLAD) : concrete ? pickT(BETON) : brick ? pickT(BRICK) : plaster ? PLASTER[Math.floor(R() * PLASTER.length)].map((v) => v * (0.9 + t * 0.12)) : [t, t * (0.965 - warm * 0.03), t * (0.90 - warm * 0.10)];
    const wood = WOOD[Math.floor(R() * WOOD.length)];
    const dark = (k) => tint.map((v) => v * k);
    const GF = H < 7.5 ? 3.3 : Math.min(4.4, Math.max(3.7, H * 0.235));
    const nf = Math.max(1, Math.round((H - GF - 0.75) / (tower ? 3.4 : (modern ? 2.9 : (plaster || brick ? 2.95 : 3.35)))));
    const weights = Array.from({ length: nf }, (_, i) => modern ? 1 : (i === 0 ? 1.12 : (i === nf - 1 && nf > 2 ? 0.84 : 1.04 - i * 0.03)));
    const sumW = weights.reduce((a, b) => a + b, 0), usable = H - GF - (modern ? 0.3 : 0.75);
    const floors = []; { let y = B.b + GF; for (const w of weights) { const h = usable * w / sumW; floors.push([y, h]); y += h; } }
    const longBal = !modern && !plaster && !brick && nf >= 3 && place !== 'royale' && (R() > 0.35 || feydeau || place === 'graslin' || place === 'strasbourg'), balMode = timber || brick ? 0 : (plaster ? R() * 0.5 : (place === 'royale' ? 0.1 : (feydeau ? 0.9 : R()))), hasDormers = !modern && H > 9 && R() > 0.12;
    const shopHue = () => SHOP[Math.floor(R() * SHOP.length)];

    for (const [x0, z0, x1, z1, party, cor, gMin] of B.e) {
        const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, N = [-uz, 0, ux], X = [ux, 0, uz];
        const P = (u, y, d) => [x0 + ux * u + N[0] * d, y, z0 + uz * u + N[2] * d];
        const C = cell, W = brick ? C.brick : (contemp ? C.panel : (plaster || modern ? C.plaster : C.stone));
        const a = cor & 1 ? -SKIN : 0, e = L + (cor & 2 ? SKIN : 0);
        const emx = (x0 + x1) / 2, emz = (z0 + z1) / 2, cygale = emx > -360 && emx < -328 && emz > -48 && emz < -34 && N[2] < -0.6, arched = arcade || cygale;
        const wall = (buf, u0, u1, y0, y1, c0 = tint, c1 = c0, d = SKIN) => {
            if (u1 - u0 < 0.004 || y1 - y0 < 0.004) return;
            buf.quad(P(u0, y0, d), P(u1, y0, d), P(u1, y1, d), P(u0, y1, d), N, [u0 / 4.8, (y0 - B.b) / 4.8, u1 / 4.8, (y0 - B.b) / 4.8, u1 / 4.8, (y1 - B.b) / 4.8, u0 / 4.8, (y1 - B.b) / 4.8], c0, c1);
        };
        const openTop = party > 0 && B.g - party > 5.5 && L > 4 && !modern; // au-dessus d'un voisin bas : vraies fenêtres
        if (party > 0 && !openTop) { // pignon mitoyen au-dessus du voisin : mur aveugle
            wall(W, a, e, party - 0.4, B.g + 0.1, dark(0.86), dark(0.80), SKIN * 0.6);
            continue;
        }
        /** Mur percé : cellule [u0,u1]×[y0,y1], baie [o0,o1]×[b0,b1], tableaux et vitrage en retrait. */
        const pierce = (buf, u0, u1, y0, y1, o0, o1, b0, b1, kind, col = [1, 1, 1], back = GLASS, SKIN = FRONT) => {
            wall(buf, u0, o0, y0, y1, tint, tint, SKIN); wall(buf, o1, u1, y0, y1, tint, tint, SKIN); wall(buf, o0, o1, y0, b0, tint, tint, SKIN); wall(buf, o0, o1, b1, y1, tint, tint, SKIN);
            const lo = dark(0.94), sh = dark(0.50), uv = [0, 0, 0.06, 0, 0.06, 0.5, 0, 0.5];
            buf.quad(P(o0, b0, SKIN), P(o0, b0, back), P(o0, b1, back), P(o0, b1, SKIN), X, uv, dark(0.72));
            buf.quad(P(o1, b0, back), P(o1, b0, SKIN), P(o1, b1, SKIN), P(o1, b1, back), X.map((v) => -v), uv, dark(0.72));
            buf.quad(P(o0, b1, back), P(o1, b1, back), P(o1, b1, SKIN), P(o0, b1, SKIN), [0, -1, 0], uv, sh);
            buf.quad(P(o0, b0, SKIN), P(o1, b0, SKIN), P(o1, b0, back), P(o0, b0, back), [0, 1, 0], uv, lo);
            C.open.quad(P(o0, b0, back), P(o1, b0, back), P(o1, b1, back), P(o0, b1, back), N, [0, 0, 1, 0, 1, 1, 0, 1], col, col, [kind + R() * 0.98, R(), o1 - o0, b1 - b0]);
        };
        const put = (name, u, y, d, sx = 1, sy = 1) => {
            const p = P(u, y, d);
            C.inst[name].push(X[0] * sx, 0, X[2] * sx, 0, 0, sy, 0, 0, N[0], 0, N[2], 0, p[0], p[1], p[2], 1);
        };
        const yBot = Math.min(gMin, B.b) - 0.7, yGF = B.b + GF;
        const nb = L < 1.9 ? 0 : Math.max(1, Math.round(L / (tower ? 1.55 : (modern ? 3.1 : (timber ? 1.95 : (brick ? 2.5 : 2.75)))))), bw = nb ? L / nb : L;

        if (openTop) wall(W, a, e, party - 0.4, Math.max(party, yGF));
        // Rez-de-chaussée
        const gBuf = modern || brick ? W : (plaster ? C.plaster : C.rust);
        if (!nb && !openTop) wall(gBuf, a, e, yBot, yGF, dark(0.70), tint);
        const doorBay = nb ? Math.floor(R() * nb) : -1;
        let shop = cygale ? [0.045, 0.13, 0.10] : (B.s && nb ? shopHue() : null), sign = Math.floor(R() * SIGNS.length), run = 0;
        const awn = R() > 0.62 && !arched ? AWN[Math.floor(R() * AWN.length)] : null;
        // cintre, clé et mascaron au-dessus d'une baie du rez-de-chaussée ; renvoie vrai s'il a été posé
        const crown = (uc, w, b1, gy) => { if (!arched || b1 - gy - w / 2 < 0.9) return false; put('arch', uc, b1, SKIN, w, w); if (heads) put('mascaron', uc, b1 + 0.095 * w + 0.02, SKIN + 0.07); return true; };
        for (let i = 0; i < (openTop ? 0 : nb); i++) {
            const u0 = i ? i * bw : a, u1 = i === nb - 1 ? e : (i + 1) * bw, uc = (i + 0.5) * bw, pc = P(uc, 0, SKIN + 0.4);
            const gy = ground(pc[0], pc[2]) + 0.04, top = yGF - 0.62;
            const isDoor = !cygale && (i === doorBay || (!shop && nb > 6 && i === (doorBay + 6) % nb));
            if (top - gy < 1.9) { wall(gBuf, u0, u1, yBot, yGF, dark(0.70), tint); run = 0; continue; }
            if (isDoor) {
                const w = Math.min(1.5, bw - 0.7), b1 = Math.min(top, gy + 3.05);
                pierce(gBuf, u0, u1, yBot, yGF, uc - w / 2, uc + w / 2, gy, b1, 2, DOOR[Math.floor(R() * DOOR.length)]);
                crown(uc, w, b1, gy);
                run = 0; shop = shop && shopHue(); sign = (sign + 5) % SIGNS.length;
            } else if (shop) {
                const w = bw - 0.62;
                pierce(gBuf, u0, u1, yBot, yGF, uc - w / 2, uc + w / 2, gy, top, 1, shop);
                const cintre = crown(uc, w, top, gy), yS = cintre ? top - w / 2 - 0.38 : top + 0.03, dS = cintre ? 0.24 : SKIN + 0.125;
                // bandeau d'enseigne (sous la naissance du cintre quand la baie est en arcade)
                if (cintre) addBox(C.paint, P, uc - w / 2, uc + w / 2, yS - 0.04, yS + 0.39, GLASS + 0.02, 0.23, shop, X, N);
                else addBox(C.paint, P, uc - w / 2 - 0.10, uc + w / 2 + 0.10, top - 0.06, top + 0.46, SKIN, SKIN + 0.11, shop, X, N);
                if (cygale) addBox(C.paint, P, i * bw - 0.09, i * bw + 0.09, gy + 0.9, top - w / 2 + 0.1, SKIN, SKIN + 0.07, [0.55, 0.40, 0.14], X, N);
                if (!cygale && run % 2 === 0 && w > 1.7) {
                    const v1 = 1 - (sign % 16) / 16, v0 = v1 - 1 / 16, s = Math.min(w / 2, 1.5), sc = shop[0] > 0.4 ? [0.10, 0.08, 0.06] : [0.95, 0.88, 0.70];
                    C.sign.quad(P(uc - s, yS, dS), P(uc + s, yS, dS), P(uc + s, yS + 0.35, dS), P(uc - s, yS + 0.35, dS), N, [0, v0, 1, v0, 1, v1, 0, v1], sc);
                }
                if (awn && top - gy > 2.9) {
                    const s = w / 2 + 0.05, yA = top - 0.10, yB = yA - 0.62, d1 = SKIN + 1.25, nA = [N[0] * 0.44, 0.9, N[2] * 0.44];
                    C.paint.quad(P(uc - s, yB, d1), P(uc + s, yB, d1), P(uc + s, yA, SKIN + 0.05), P(uc - s, yA, SKIN + 0.05), nA, [0, 0, 1, 0, 1, 1, 0, 1], awn);
                    C.paint.quad(P(uc - s, yB - 0.22, d1), P(uc + s, yB - 0.22, d1), P(uc + s, yB, d1), P(uc - s, yB, d1), N, [0, 0, 1, 0, 1, 1, 0, 1], awn.map((v) => v * 0.85));
                }
                run++;
            } else {
                const w = Math.min(1.14, bw - 0.6), b0 = Math.max(gy + 0.95, B.b + 0.85), b1 = Math.max(b0 + 1.2, Math.min(top + 0.1, b0 + 2.1));
                if (b1 > yGF - 0.2) { wall(gBuf, u0, u1, yBot, yGF, dark(0.70), tint); continue; }
                pierce(gBuf, u0, u1, yBot, yGF, uc - w / 2, uc + w / 2, b0, b1, modern ? 3 : 0);
                if (!modern && !crown(uc, w, b1, b0)) put('surround', uc, b0, SKIN, w / 1.12, b1 - b0);
            }
        }
        if (cygale && L > 5) { // accrochée au garde-corps du balcon, au milieu de la façade courbe
            const s = Math.min(L - 0.5, 9) / 2, c = L / 2, y = yGF + 0.16, d = SKIN + 0.90;
            addBox(C.paint, P, c - s - 0.08, c + s + 0.08, y - 0.03, y + 0.68, d - 0.05, d, [0.045, 0.13, 0.10], X, N);
            C.cygale.quad(P(c - s, y, d + 0.012), P(c + s, y, d + 0.012), P(c + s, y + 0.65, d + 0.012), P(c - s, y + 0.65, d + 0.012), N, [0, 0, 1, 0, 1, 1, 0, 1], [1, 1, 1]);
        }
        // Étage à pans de bois : encorbellement, poteaux, sablières, décharges, petites croisées
        const timberFloor = (fi, y, h, y1) => {
            const D = SKIN + 0.20, a2 = cor & 1 ? -D : 0, e2 = L + (cor & 2 ? D : 0), T = D + 0.05;
            const beam = (u0, v0, u1, v1, th) => { // pièce de bois, éventuellement en biais
                const l = Math.hypot(u1 - u0, v1 - v0) || 1, nu = -(v1 - v0) / l * th / 2, nv = (u1 - u0) / l * th / 2, c2 = wood.map((v) => v * (0.8 + R() * 0.35));
                C.paint.quad(P(u0 - nu, v0 - nv, T), P(u1 - nu, v1 - nv, T), P(u1 + nu, v1 + nv, T), P(u0 + nu, v0 + nv, T), N, [0, 0, 1, 0, 1, 1, 0, 1], c2);
            };
            if (fi === 0) addBox(C.paint, P, a2, e2, y - 0.16, y + 0.06, 0, D + 0.07, wood, X, N);
            for (let i = 0; i < nb; i++) {
                const u0 = i ? i * bw : a2, u1 = i === nb - 1 ? e2 : (i + 1) * bw, uc = (i + 0.5) * bw, w = Math.min(0.92, bw - 0.7), b0 = y + 0.92, b1 = Math.min(y + h - 0.32, b0 + 1.45);
                const blank = (i * 7 + fi * 3 + id) % 5 === 0 || w < 0.4 || b1 - b0 < 0.7;
                if (blank) {
                    wall(W, u0, u1, y, y1, tint, tint, D);
                    beam(i * bw + 0.10, y + 0.10, (i + 1) * bw - 0.10, y + h - 0.10, 0.13); beam(i * bw + 0.10, y + h - 0.10, (i + 1) * bw - 0.10, y + 0.10, 0.13);
                } else {
                    pierce(W, u0, u1, y, y1, uc - w / 2, uc + w / 2, b0, b1, 0, [1, 1, 1], GLASS + 0.26, D);
                    beam(uc - w / 2 - 0.06, y, uc - w / 2 - 0.06, y1, 0.12); beam(uc + w / 2 + 0.06, y, uc + w / 2 + 0.06, y1, 0.12);
                    beam(i * bw, b0 - 0.06, (i + 1) * bw, b0 - 0.06, 0.12); beam(uc - w / 2, b1 + 0.06, uc + w / 2, b1 + 0.06, 0.12);
                    beam(i * bw + 0.08, y + 0.08, uc - w / 2 - 0.10, b0 - 0.10, 0.10); beam((i + 1) * bw - 0.08, y + 0.08, uc + w / 2 + 0.10, b0 - 0.10, 0.10);
                }
                beam(i * bw + 0.02, y, i * bw + 0.02, y1, 0.17);
            }
            beam(L - 0.02, y, L - 0.02, y1, 0.17); beam(a2, y + 0.08, e2, y + 0.08, 0.18); beam(a2, y1 - 0.08, e2, y1 - 0.08, 0.18);
        };
        // Étages
        floors.forEach(([y, h], fi) => {
            const last = fi === floors.length - 1, y1 = last ? B.g : y + h;
            if (openTop && y1 < party) return;
            if (!nb || (openTop && y < party + 0.2)) { wall(W, a, e, y, y1); return; }
            if (timber && !openTop) { timberFloor(fi, y, h, y1); return; }
            const filant = (longBal || cygale) && (fi === 0 || (place === 'strasbourg' && floors.length > 3 && fi === floors.length - 2)) && !openTop;
            for (let i = 0; i < nb; i++) {
                const u0 = i ? i * bw : a, u1 = i === nb - 1 ? e : (i + 1) * bw, uc = (i + 0.5) * bw;
                if (modern) {
                    if (tower) { const w = bw - 0.14; pierce(W, u0, u1, y, y1, uc - w / 2, uc + w / 2, y + 0.55, y + h - 0.12, 3, [1, 1, 1], SKIN - 0.10); continue; }
                    // loggias et balcons : une travée sur deux ou trois, même rythme à chaque étage
                    const step = 2 + (id % 2), bal = L > 6 && (i + (contemp ? fi * (id % 3 === 0 ? 1 : 0) : 0)) % step === 1 && fi > 0, jog = contemp && id % 4 === 1 ? ((fi * 37 + i * 17 + id) % 5 - 2) * 0.16 : 0;
                    const w = contemp ? Math.min(bal ? 2.1 : 1.0 + (id % 3) * 0.25, bw - 0.9) : Math.min(1.9, bw - 0.8), b0 = bal ? y + 0.12 : y + (contemp ? 0.38 : 0.85), b1 = y + Math.min(h - 0.35, 2.4);
                    pierce(W, u0, u1, y, y1, uc + jog - w / 2, uc + jog + w / 2, b0, b1, 3);
                    if (bal) {
                        const bh = Math.min(1.45, bw / 2 - 0.12), rail = contemp ? [0.10, 0.11, 0.12] : (id % 2 ? tint.map((v) => v * 0.82) : [0.50, 0.47, 0.42]);
                        addBox(C.paint, P, uc - bh, uc + bh, y - 0.08, y + 0.10, SKIN, SKIN + 1.15, dark(0.85), X, N);
                        if (contemp) { for (let q = 0; q <= 14; q++) { const uu = uc - bh + 0.02 + (2 * bh - 0.04) * q / 14; C.paint.quad(P(uu - 0.012, y + 0.10, SKIN + 1.13), P(uu + 0.012, y + 0.10, SKIN + 1.13), P(uu + 0.012, y + 1.10, SKIN + 1.13), P(uu - 0.012, y + 1.10, SKIN + 1.13), N, [0, 0, 1, 0, 1, 1, 0, 1], rail); } addBox(C.paint, P, uc - bh, uc + bh, y + 1.08, y + 1.13, SKIN + 1.09, SKIN + 1.15, rail, X, N); }
                        else addBox(C.paint, P, uc - bh, uc + bh, y + 0.16, y + 1.05, SKIN + 1.07, SKIN + 1.15, rail, X, N);
                    } else if (concrete && id % 3 === 0) addBox(C.paint, P, uc - w / 2 - 0.05, uc + w / 2 + 0.05, b0 - 0.07, b0, SKIN, SKIN + 0.12, dark(0.9), X, N);
                    continue;
                }
                const small = last && nf > 2, w = Math.min(1.12, bw - 0.55), b0 = y + (brick ? 0.85 : (small ? 0.62 : 0.20)), b1 = Math.min(y + h - (brick ? 0.42 : 0.50), b0 + (brick ? 1.65 : (small ? 1.75 : 2.55)));
                if (b1 - b0 < 0.9 || w < 0.5) { wall(W, u0, u1, y, y1); continue; }
                pierce(W, u0, u1, y, y1, uc - w / 2, uc + w / 2, b0, b1, 0);
                put('surround', uc, b0, SKIN, w / 1.12, b1 - b0);
                if (heads && fi === 0) put('mascaron', uc, b1 + 0.12, SKIN + 0.06);
                if (filant) { put('longSlab', uc, b0 - 0.03, SKIN, bw); put('longIron', uc, b0 - 0.01, SKIN, bw); if (corbels) for (const d of [-1, 1]) put('console', uc + d * (bw / 2 - 0.3), b0 - 0.19, SKIN); }
                else if (!small || balMode > 0.55) {
                    if (balMode > 0.18) { if (!small) { put('slab', uc, b0 - 0.02, SKIN, 1); if (corbels) for (const d of [-1, 1]) put('console', uc + d * 0.63, b0 - 0.14, SKIN); } put('iron', uc, b0 - 0.01, small ? SKIN - 0.26 : SKIN, small ? 0.8 : 1, small ? 0.8 : 1); }
                }
            }
            if (tower || (concrete && id % 2)) addBox(C.paint, P, a, e, y - 0.06, y + 0.05, SKIN - 0.02, SKIN + (tower ? 0.05 : 0.09), dark(tower ? 0.6 : 0.88), X, N); // nez de dalle
            if (filant) { // retours du garde-corps aux extrémités
                for (const u of [0, L]) C.ironEnd.push([P(u, y + 0.19, SKIN), P(u, y + 0.19, SKIN + 0.82), P(u, y + 1.11, SKIN + 0.82), P(u, y + 1.11, SKIN), X]);
            }
        });
        // Moulures filantes, à onglet dans les angles
        const profile = (pts, col) => {
            for (let i = 1; i < pts.length; i++) {
                const [d0, ya] = pts[i - 1], [d1, yb] = pts[i], ny = d0 - d1, nd = yb - ya, l = Math.hypot(ny, nd) || 1, n = [N[0] * nd / l, ny / l, N[2] * nd / l];
                const ua = (d) => cor & 1 ? -d : 0, ue = (d) => L + (cor & 2 ? d : 0), v0 = ya / 4.8, v1 = yb / 4.8 + (d1 - d0) / 4.8;
                C.stone.quad(P(ua(d0), ya, d0), P(ue(d0), ya, d0), P(ue(d1), yb, d1), P(ua(d1), yb, d1), n, [0, v0, L / 4.8, v0, L / 4.8, v1, 0, v1], ny < -0.3 * l ? col.map((v) => v * 0.55) : col);
            }
        };
        const S = SKIN, g = B.g, mould = dark(1.03);
        if (modern) profile([[S, g - 0.02], [S + 0.10, g], [S + 0.10, g + 0.22], [0, g + 0.24]], dark(0.9));
        else {
            if (plaster || brick) profile([[S, g - 0.26], [S + 0.16, g - 0.18], [S + (timber ? 0.52 : 0.34), g - 0.06], [S + (timber ? 0.55 : 0.36), g + 0.06], [0, g + 0.12]], timber ? wood : mould);
            else profile([[S, g - 0.62], [S + 0.06, g - 0.60], [S + 0.06, g - 0.44], [S + 0.12, g - 0.38], [S + 0.12, g - 0.26], [S + 0.42, g - 0.16], [S + 0.42, g - 0.04], [S + 0.52, g + 0.04], [S + 0.52, g + 0.10], [0, g + 0.16]], mould);
            if (!openTop && !plaster && !brick) profile([[S, yGF - 0.16], [S + 0.13, yGF - 0.10], [S + 0.13, yGF + 0.02], [S, yGF + 0.07]], mould);
            if (floors.length > 2 && !plaster && !brick) { const y = floors[floors.length - 1][0]; profile([[S, y - 0.06], [S + 0.09, y - 0.02], [S + 0.09, y + 0.06], [S, y + 0.10]], mould); }
            if (L > 6 && !openTop) addBox(C.paint, P, 0.14, 0.24, Math.max(gMin, yBot) + 0.1, g - 0.3, S + 0.02, S + 0.12, [0.42, 0.44, 0.46], X, N); // descente de zinc
            if (hasDormers) for (let i = 0; i < nb; i++) {
                if (bw < 1.9) break;
                const uc = (i + 0.5) * bw, y = g + 0.28;
                if (window._roofsReady) { const q = P(uc, 0, -0.5), w = P(uc, 0, -1.2); if (!isSteepRoof(q[0], q[2]) || !isSteepRoof(w[0], w[2])) continue; }
                put('dormer', uc, y, -0.12);
                C.open.quad(P(uc - 0.48, y + 0.14, -0.22), P(uc + 0.48, y + 0.14, -0.22), P(uc + 0.48, y + 1.55, -0.22), P(uc - 0.48, y + 1.55, -0.22), N, [0, 0, 1, 0, 1, 1, 0, 1], [1, 1, 1], [1, 1, 1], [R() * 0.98, R(), 0.96, 1.41]);
            }
        }
    }
    if (B.r && !window._roofsReady) buildMansard(B, cell);
}

/** Brisis d'ardoise + terrasson de zinc sur les immeubles dont la tuile n'a qu'un toit plat. */
function buildMansard(B, C) {
    const ring = B.r, n = ring.length, g = B.g, area = Math.abs(ring.reduce((s, [x, z], i) => { const [a, b] = ring[(i + 1) % n]; return s + x * b - a * z; }, 0)) / 2;
    const ins = Math.min(1.35, Math.sqrt(area) * 0.13), hR = 2.95, col = [1, 1, 1];
    const nrm = ring.map(([x, z], i) => { const [a, b] = ring[(i + 1) % n], l = Math.hypot(a - x, b - z) || 1; return [-(b - z) / l, (a - x) / l]; });
    const top = ring.map(([x, z], i) => {
        const p = nrm[(i - 1 + n) % n], q = nrm[i]; let mx = p[0] + q[0], mz = p[1] + q[1]; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
        const k = ins / Math.max(0.45, mx * q[0] + mz * q[1]); return [x - mx * k, z - mz * k];
    });
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = ring[i], b = ring[j], c = top[j], d = top[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.hypot(ins, hR), N = [nrm[i][0] * hR / k, ins / k, nrm[i][1] * hR / k];
        C.slate.quad([a[0], g, a[1]], [b[0], g, b[1]], [c[0], g + hR, c[1]], [d[0], g + hR, d[1]], N, [0, 0, L / 2.4, 0, L / 2.4, k / 2.4, 0, k / 2.4], col);
    }
    const tri = THREE.ShapeUtils.triangulateShape(top.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const [i, j, k] of tri) {
        const A = top[i], E = top[j], F = top[k], up = (E[0] - A[0]) * (F[1] - A[1]) - (E[1] - A[1]) * (F[0] - A[0]) < 0, y = g + hR, q = up ? [A, E, F] : [A, F, E];
        C.paint.quad([q[0][0], y, q[0][1]], [q[1][0], y, q[1][1]], [q[2][0], y, q[2][1]], [q[2][0], y, q[2][1]], [0, 1, 0], [0, 0, 1, 0, 1, 1, 1, 1], [0.34, 0.37, 0.41]);
    }
}

function assemble(cell) {
    const M = materials(), P = parts(), group = new THREE.Group();
    group.name = `Facades_${cell.key}`;
    group.matrixAutoUpdate = false;
    for (const name of BUFS) {
        const g = cell[name].geometry();
        if (!g) continue;
        const m = new THREE.Mesh(g, M[name]);
        if (name === 'sign') m.userData.maxDist = 150; m.castShadow = name === 'paint'; m.userData.shadow = m.castShadow; // les murs des tuiles, juste derrière, portent déjà l'ombre des immeubles
        m.receiveShadow = true;
        m.matrixAutoUpdate = false;
        group.add(m);
    }
    if (cell.ironEnd.length) {
        const b = new Buf();
        for (const [p0, p1, p2, p3, n] of cell.ironEnd) b.quad(p0, p1, p2, p3, n, [0, 0, 0.82, 0, 0.82, 1, 0, 1], [1, 1, 1]);
        const m = new THREE.Mesh(b.geometry(), M.iron); m.userData.maxDist = 300; m.matrixAutoUpdate = false; group.add(m);
    }
    for (const [name, arr] of Object.entries(cell.inst)) {
        if (!arr.length) continue;
        const inst = new THREE.InstancedMesh(P[name].geo, M[P[name].mat], arr.length / 16);
        inst.instanceMatrix.array.set(arr);
        inst.computeBoundingSphere();
        inst.receiveShadow = true;
        inst.userData.maxDist = P[name].dist;
        inst.userData.shadow = !!P[name].shadow;
        inst.matrixAutoUpdate = false;
        group.add(inst);
    }
    return group;
}

const BUILD_R = 430, DROP_R = 640;

/** Charge les plans des quartiers ; les pâtés de maisons sont ensuite construits à l'approche du joueur. */
export async function loadNantesFacades(root, ground, zones = ['graslin', 'centre', 'ville']) {
    _f.root = root; _f.ground = ground;
    new THREE.TextureLoader().load('./assets/textures/pierre_detail.webp', (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; _f.detail.value = t; _f.detailOn.value = 1; });
    onQualityChange(() => { _f.lastX = Infinity; });
    const cells = new Map();
    await Promise.all(zones.map(async (zone, zi) => {
        try {
            const res = await fetch(`./assets/nantes/facades_${zone}.json`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            data.buildings.forEach((b, i) => {
                if (b.e.every(([a, c, d, e]) => insideLandmark((a + d) / 2, (c + e) / 2))) return;
                const [x0, z0, x1, z1] = b.e[0], x = (x0 + x1) / 2, z = (z0 + z1) / 2, ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), key = `${ci}_${cj}`;
                let c = cells.get(key);
                if (!c) cells.set(key, c = { key, x: (ci + 0.5) * CELL, z: (cj + 0.5) * CELL, list: [], group: null, busy: false });
                c.list.push([b, i + zi * 5000]);
            });
        } catch (err) { console.warn(`[Façades] zone ${zone} indisponible, tuiles d'origine conservées :`, err); }
    }));
    _f.cells = [...cells.values()];
    _f.lastX = Infinity;
    if (!_f.cells.length) window._facadesReady = true;
}

async function pump() {
    if (_f.pumping) return;
    _f.pumping = true;
    const pause = () => new Promise((r) => setTimeout(r, 0));
    while (_f.queue.length) {
        const c = _f.queue.shift();
        if (c.group || Math.hypot(_f.px - c.x, _f.pz - c.z) > DROP_R) continue;
        const buf = { key: c.key, ironEnd: [], inst: Object.fromEntries(Object.keys(parts()).map((k) => [k, []])) };
        for (const k of BUFS) buf[k] = new Buf(k === 'open');
        let t = performance.now();
        try {
            for (const [b, id] of c.list) {
                buildBuilding(b, id, buf, _f.ground);
                if (performance.now() - t > 6) { await pause(); t = performance.now(); } // jamais de saccade
            }
            c.group = assemble(buf);
            _f.root.add(c.group);
            _f.lastX = Infinity;
        } catch (err) { c.list = []; console.warn('[Façades] pâté ignoré :', c.key, err); }
        await pause();
    }
    _f.pumping = false;
    window._facadesReady = true;
}

function dropCell(c) {
    c.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh) o.geometry.dispose(); }); // géométries instanciées partagées : conservées
    _f.root.remove(c.group);
    c.group = null;
}

export function updateNantesFacades(x, z, hour) {
    if (!_f.cells.length) return;
    const w = getDayWeights(hour), q = getQuality();
    _f.night.value = Math.min(1, w.night + w.golden * 0.55); _f.day.value = w.day;
    if (_f.mats) { _f.mats.sign.emissiveIntensity = _f.night.value * 1.6; _f.mats.cygale.emissiveIntensity = _f.night.value * 0.9; }
    if (Math.hypot(x - _f.lastX, z - _f.lastZ) < 8 && q.dist === _f.lastDist) return;
    _f.lastX = _f.px = x; _f.lastZ = _f.pz = z; _f.lastDist = q.dist;
    const see = 400 * Math.max(0.6, q.dist), want = [];
    for (const c of _f.cells) {
        const far = Math.hypot(x - c.x, z - c.z), d = Math.max(0, far - CELL * 0.72);
        if (!c.group) { if (far < Math.min(BUILD_R, see + 60) && c.list.length) want.push([far, c]); continue; }
        if (far > DROP_R) { dropCell(c); continue; }
        c.group.visible = d < see;
        if (!c.group.visible) continue;
        for (const o of c.group.children) if (o.userData.maxDist) {
            o.visible = d < o.userData.maxDist * Math.min(1.2, q.dist);
            o.castShadow = !!o.userData.shadow && d < 70;
        } else if (o.userData.shadow) o.castShadow = d < 70;
    }
    _f.queue = want.sort((a, b) => a[0] - b[0]).map((v) => v[1]);
    if (_f.queue.length) { window._facadesReady = false; pump(); }
}
