import { LAMP_GLSL, LAWN_GLSL, surfaceUniforms } from './city-surfaces.js';
import { THREE } from '../core/libs.js';

const _tl = new THREE.TextureLoader();
/** Matière scannée (Poly Haven, CC0) : appliquée au matériau une fois chargée ; sinon la matière dessinée reste. */
export function applyScan(mat, name, { normal = 0.8, tint = null, repeat = 1 } = {}) {
    const set = (t, srgb) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 12; t.repeat.set(repeat, repeat); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    Promise.all([_tl.loadAsync(`./assets/textures/${name}.webp`), _tl.loadAsync(`./assets/textures/${name}_n.webp`)]).then(([d, n]) => {
        mat.map = set(d, true); mat.normalMap = set(n); mat.normalScale.set(normal, normal); mat.bumpMap = null; if (tint) mat.color.set(tint); mat.needsUpdate = true;
    }).catch((e) => console.warn(`[Matières] ${name} indisponible :`, e));
    return mat;
}

/** Matières photo lues directement par les nuanceurs du sol : esplanades en béton, quais stabilisés, herbe. */
const _ground = { uScanB: { value: null }, uScanC: { value: null }, uGrass: { value: null }, uScanOn: { value: 0 } };
export const groundScans = _ground;
let _groundLoading = null;
function loadGroundScans() {
    return (_groundLoading ||= Promise.all(['beton', 'stabilise', 'herbe'].map((n) => _tl.loadAsync(`./assets/textures/${n}.webp`))).then((list) => {
        list.forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; });
        [_ground.uScanB.value, _ground.uScanC.value, _ground.uGrass.value] = list; _ground.uScanOn.value = 1;
    }).catch((e) => console.warn('[Matières] sols photo indisponibles :', e)));
}

const hash = (i, s = 0) => { const v = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };
const _paving = {};

/**
 * Sols nantais, dessinés à l'échelle réelle et carrelés en coordonnées monde (`tile` en mètres) :
 * - 'sett' : petits pavés de granit posés en arceaux (rues anciennes, places) ;
 * - 'slab' : dalles de granit 60 × 40 cm (trottoirs et parvis du centre).
 */
export function getPaving(kind) {
    if (_paving[kind]) return _paving[kind];
    const S = 1024, sett = kind === 'sett', tile = sett ? 2.4 : (kind === 'asphalt' ? 3.1 : 4.0);
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
    const col = mk(), bmp = mk(), a = col.getContext('2d'), b = bmp.getContext('2d');
    a.fillStyle = sett ? '#4d4943' : '#5f5a52'; a.fillRect(0, 0, S, S);
    b.fillStyle = '#2a2a2a'; b.fillRect(0, 0, S, S);
    const stone = (cx, cy, w, h, ang, id) => {
        const v = sett ? 0.78 + hash(id, 1) * 0.36 : 0.90 + hash(id, 1) * 0.17, w1 = (hash(id, 2) - 0.45) * (sett ? 14 : 5);
        const base = sett ? [124, 123, 120] : [147, 146, 143];
        for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
            const x = cx + dx, y = cy + dy;
            if (x < -80 || x > S + 80 || y < -80 || y > S + 80) continue;
            const draw = (g, fill, k) => { g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = fill; g.beginPath(); g.roundRect(-w / 2 + k, -h / 2 + k, w - 2 * k, h - 2 * k, sett ? 7 : 3); g.fill(); g.restore(); };
            draw(a, `rgb(${base[0] * v + w1},${base[1] * v},${base[2] * v - w1})`, 0);
            const t = 165 + hash(id, 3) * 60;
            draw(b, `rgb(${t * 0.62},${t * 0.62},${t * 0.62})`, 0); draw(b, `rgb(${t * 0.86},${t * 0.86},${t * 0.86})`, sett ? 3 : 1.5); draw(b, `rgb(${t},${t},${t})`, sett ? 7 : 3);
        }
    };
    if (kind === 'asphalt') {
        a.fillStyle = '#48463f'; a.fillRect(0, 0, S, S); b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
        for (let i = 0; i < 60000; i++) {
            const x = hash(i, 21) * S, y = hash(i, 22) * S, k = hash(i, 23), q = 1.2 + k * 2.6;
            a.fillStyle = k > 0.72 ? `rgba(172,166,154,${0.16 + hash(i, 24) * 0.30})` : `rgba(18,17,15,${0.12 + k * 0.22})`; a.fillRect(x, y, q, q);
            b.fillStyle = k > 0.5 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.25)'; b.fillRect(x, y, q, q);
        }
    } else if (sett) {
        const cols = 20, rows = 20, cw = S / cols, rh = S / rows, A = 46, T = S / 2;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            const x = (c + (r % 2) * 0.5) * cw, ph = (x / T) * Math.PI, slope = Math.cos(ph) * Math.sign(Math.sin(ph) || 1) * A * Math.PI / T;
            stone(x, (r + 0.5) * rh - Math.abs(Math.sin(ph)) * A, cw - 6 + (hash(r * 31 + c, 5) - 0.5) * 5, rh - 6, -Math.atan(slope), r * cols + c);
        }
    } else {
        const rows = 12, rh = S / rows, cols = 8, cw = S / cols;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) stone((c + 0.5 + (r % 2) * 0.5) * cw, (r + 0.5) * rh, cw - 3.5, rh - 3.5, 0, r * cols + c);
    }
    for (let i = 0; i < 42000; i++) {
        const x = hash(i, 11) * S, y = hash(i, 12) * S, k = hash(i, 13);
        a.fillStyle = k > 0.55 ? 'rgba(255,250,240,.10)' : 'rgba(25,22,18,.13)'; a.fillRect(x, y, 1.6, 1.6);
        if (i % 2) { b.fillStyle = k > 0.5 ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.12)'; b.fillRect(x, y, 2, 2); }
    }
    const tx = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 12; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    return (_paving[kind] = { map: tx(col, true), bumpMap: tx(bmp, false), tile });
}

/** Pelouse de ville : brins, touffes, zones sèches et tontes, sans texture. */
export function makeLawnMaterial(offset = -2, mask = null) {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset });
    loadGroundScans();
    m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, surfaceUniforms, mask || {}, _ground);
        sh.vertexShader = 'varying vec3 vGroundW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vGroundW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = `varying vec3 vGroundW; float gGr; uniform sampler2D uGrass; uniform float uScanOn; ${LAMP_GLSL} ${mask ? 'uniform sampler2D uRoadMask; uniform float uRoadMaskOn;' : ''}
            float gh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
            float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
            ` + sh.fragmentShader.replace('#include <color_fragment>', `
                { vec2 p = vGroundW.xz; ${mask ? 'if (uRoadMaskOn > 0.5 && texture2D(uRoadMask, p / 2800.0 + 0.5).r > 0.455) discard;' : ''} float fade = exp(-length(vViewPosition) * 0.045);
                  float big = gn(p * 0.09), mid = gn(p * 0.8 + 7.0), tuft = gn(p * 5.5), blade = gn(p * 47.0) * 0.6 + gn(p * mat2(0.8, -0.6, 0.6, 0.8) * 21.0 + 3.0) * 0.4;
                  vec3 g = mix(vec3(0.020, 0.040, 0.010), vec3(0.042, 0.068, 0.018), mid * 0.6 + tuft * 0.4);
                  g = mix(g, vec3(0.082, 0.080, 0.036), smoothstep(0.60, 0.92, big * 0.65 + mid * 0.35) * 0.55);
                  g *= mix(0.82, 0.30 + 1.05 * blade, 0.15 + 0.85 * fade); gGr = blade * fade; if (uScanOn > 0.5) g = texture2D(uGrass, p / 2.3).rgb * vec3(0.40, 0.66, 0.30) * mix(0.75, 1.20, mid) * mix(vec3(1.0), vec3(1.25, 1.12, 0.75), smoothstep(0.60, 0.90, big)); diffuseColor.rgb = g; }`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * lampLight(vGroundW.xz);');
    };
    m.customProgramCacheKey = () => (mask ? 'lawn-mask' : 'lawn');
    return m;
}

/**
 * Casse la répétition des sols : usure à grande échelle, taches, rapiéçages de bitume, rugosité variable.
 * Calculé en coordonnées monde, donc sans aucune texture supplémentaire.
 */
export function addGroundDetail(mat, asphalt = 0, { tile = 0, core = false, scan = false, water = null } = {}) {
    if (core) loadGroundScans();
    mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, surfaceUniforms, water || {}, core ? _ground : {});
        sh.vertexShader = 'varying vec3 vGroundW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vGroundW = (modelMatrix * vec4(transformed, 1.0)).xyz;' + (tile ? `
#ifdef USE_MAP
 vMapUv = vGroundW.xz / ${tile.toFixed(2)};
#endif
#ifdef USE_BUMPMAP
 vBumpMapUv = vGroundW.xz / ${tile.toFixed(2)};
#endif
#ifdef USE_NORMALMAP
 vNormalMapUv = vGroundW.xz / ${tile.toFixed(2)};
#endif` : ''));
        sh.fragmentShader = `varying vec3 vGroundW;
            float gh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
            float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }
            float gGrime; ${LAMP_GLSL} ${core ? LAWN_GLSL : ''}
            ${core ? 'uniform sampler2D uScanB, uScanC, uGrass; uniform float uScanOn;' : ''}
            ${water ? 'uniform sampler2D uWaterMap; uniform float uWaterOn;' : ''}
            ` + sh.fragmentShader
            .replace('#include <map_fragment>', `#include <map_fragment>
                {
                    vec2 gp = vGroundW.xz;
                    ${water ? 'if (uWaterOn > 0.5 && texture2D(uWaterMap, gp / 2800.0 + 0.5).r > 0.503) discard;' : ''}
                    ${scan ? `// casse la répétition du scan : second échantillon tourné, mélangé par taches
                    #ifdef USE_MAP
                    diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * gp / ${(tile * 1.37).toFixed(2)} + 0.37).rgb, smoothstep(0.40, 0.62, gn(gp * 0.16 + 21.0)));
                    #endif` : ''}
                    ${core ? `// Hors du centre ancien, les trottoirs passent en enrobé
                    vec2 c1 = (gp - vec2(-60.0, -180.0)) / vec2(560.0, 360.0), c2 = (gp - vec2(330.0, -230.0)) / vec2(330.0, 330.0);
                    float inCore = 1.0 - smoothstep(0.96, 1.0, min(length(c1), length(c2)) + (gn(gp * 0.02) - 0.5) * 0.12);
                    float grit = mix(0.93, 0.86 + 0.28 * gn(gp * 46.0) * gn(gp * 21.0 + 4.0), clamp(1.4 - length(fwidth(gp)) * 45.0, 0.0, 1.0));
                    vec3 outer = vec3(0.150, 0.147, 0.142) * grit;
                    if (uScanOn > 0.5) { vec3 bt = texture2D(uScanB, gp / 2.4).rgb; outer = mix(bt, vec3(dot(bt, vec3(0.33))), 0.55) * mix(0.82, 1.05, gn(gp * 0.07 + 2.0)); }
                    diffuseColor.rgb = mix(outer, diffuseColor.rgb, inCore);${water ? `
                    // bande de stabilisé le long des berges
                    if (uScanOn > 0.5 && uWaterOn > 0.5) { float shore = texture2D(uWaterMap, gp / 2800.0 + 0.5).r; float quay = smoothstep(0.13, 0.20, shore + (gn(gp * 0.6) - 0.5) * 0.03); vec3 st = texture2D(uScanC, gp / 2.2).rgb; diffuseColor.rgb = mix(diffuseColor.rgb, mix(st, vec3(dot(st, vec3(0.33))) * vec3(1.04, 1.02, 0.98), 0.7) * 1.55, quay); }` : ''}` : ''}
                    float macro = gn(gp * 0.035) * 0.6 + gn(gp * 0.11 + 9.0) * 0.4;
                    float mid = gn(gp * 0.55 + 3.0), fine = gn(gp * 7.0);
                    float stain = smoothstep(0.62, 0.86, gn(gp * 0.9 + 40.0) * 0.65 + gn(gp * 3.1) * 0.35);
                    gGrime = stain;
                    diffuseColor.rgb *= mix(0.74, 1.20, macro) * mix(0.90, 1.09, mid) * mix(0.95, 1.05, fine);
                    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 1.0, 0.96), smoothstep(0.35, 0.75, macro));
                    diffuseColor.rgb *= 1.0 - stain * 0.30;
                    ${asphalt ? `vec2 cell = floor(gp / vec2(7.0, 5.0)); float patchy = step(0.90, gh(cell + 5.0)); diffuseColor.rgb *= 1.0 - patchy * 0.22; diffuseColor.rgb *= mix(0.95, 0.80 + 0.42 * gn(gp * 52.0) * gn(gp * 23.0 + 4.0) + 0.10 * gn(gp * 90.0), clamp(1.4 - length(fwidth(gp)) * 45.0, 0.0, 1.0));` : ''}
                    ${core ? `{ float lw = lawnMask(gp, gn(gp * 1.3)); if (lw > 0.01) { float fd = exp(-length(vViewPosition) * 0.045), big = gn(gp * 0.09), md = gn(gp * 0.8 + 7.0), tf = gn(gp * 5.5), bl = gn(gp * 47.0) * 0.6 + gn(gp * mat2(0.8, -0.6, 0.6, 0.8) * 21.0 + 3.0) * 0.4; vec3 g = mix(vec3(0.022, 0.044, 0.011), vec3(0.048, 0.076, 0.020), md * 0.6 + tf * 0.4); g = mix(g, vec3(0.090, 0.086, 0.040), smoothstep(0.60, 0.92, big * 0.65 + md * 0.35) * 0.55); g *= mix(0.86, 0.34 + 1.05 * bl, 0.15 + 0.85 * fd); if (uScanOn > 0.5) g = texture2D(uGrass, gp / 2.3).rgb * vec3(0.40, 0.66, 0.30) * mix(0.75, 1.20, md) * mix(vec3(1.0), vec3(1.25, 1.12, 0.75), smoothstep(0.60, 0.90, big)); diffuseColor.rgb = mix(diffuseColor.rgb, g, lw); } }` : ''}
                }`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
                roughnessFactor = clamp(roughnessFactor * mix(0.86, 1.10, gn(vGroundW.xz * 0.7)) - gGrime * 0.16, 0.05, 1.0);`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * lampLight(vGroundW.xz);');
    };
    mat.customProgramCacheKey = () => `ground-${asphalt}-${tile}-${core ? 1 : 0}-${scan ? 1 : 0}-${water ? 1 : 0}`;
    return mat;
}

