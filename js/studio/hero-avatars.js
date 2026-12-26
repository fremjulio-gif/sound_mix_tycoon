import { THREE } from '../core/libs.js';

/**
 * Personnages jouables, VIP et invités réalistes : avatars Microsoft Rocketbox (MIT) en pleine définition,
 * vêtements recolorés par tenue, accessoires signature modélisés en 3D (casquette et chaîne, casque audio,
 * visor LED, lunettes, montre, barbe). Animation cuite en texture d'os, comme la foule.
 * createHero() est synchrone ; tant que loadHeroes() n'a pas fini, avatars.js garde les anciens avatars.
 */
export const HERO_CAST = {
    1: { m: 'Male_Adult_20', f: 'Female_Adult_12', def: 'm' }, 2: { m: 'Male_Adult_04', f: 'Female_Adult_03', def: 'f' },
    3: { m: 'Male_Adult_10', f: 'Female_Adult_04', def: 'm' }, 4: { m: 'Male_Adult_09', f: 'Female_Adult_08', def: 'm' }
};
const KIT = { 1: ['cap', 'chain', 'goatee'], 2: ['headphones'], 3: ['visor', 'tech'], 4: ['shades', 'watch', 'beard', 'print'] };
const LEGACY_H = 1.40; // taille des anciens avatars : les cadrages existants restent justes
const _h = { models: new Map(), ready: false, loading: null };
const B = { spine2: 3, neck: 4, head: 5, foreL: 8 };
const lin = (hex) => new THREE.Color(hex), srgb = (a) => new THREE.Color().setRGB(a[0], a[1], a[2], THREE.SRGBColorSpace);

export const heroesReady = () => _h.ready;
export const defaultGender = (tier) => (HERO_CAST[tier] || HERO_CAST[1]).def;

async function loadModel(name, tl) {
    const dir = './assets/people/heroes/';
    const [buf, map, nor] = await Promise.all([fetch(`${dir}${name}.bin`).then((r) => { if (!r.ok) throw new Error(`${name} HTTP ${r.status}`); return r.arrayBuffer(); }), tl.loadAsync(`${dir}${name}.webp`), tl.loadAsync(`${dir}${name}_n.webp`)]);
    const hl = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), { verts, index } = head.lods[0];
    let o = 4 + hl; const take = (T, n) => { const a = new T(buf, o, n); o += a.byteLength; o += (4 - (a.byteLength % 4)) % 4; return a; };
    const pos = new Float32Array(take(Float32Array, verts * 3)), n4 = take(Int8Array, verts * 4), uv = take(Uint16Array, verts * 2), si = take(Uint8Array, verts * 4), sw = take(Uint8Array, verts * 4), zone = take(Uint8Array, verts * 4), ix = take(Uint16Array, index);
    const g = new THREE.BufferGeometry(), nrm = new Float32Array(verts * 3); for (let i = 0; i < verts; i++) for (let k = 0; k < 3; k++) nrm[i * 3 + k] = n4[i * 4 + k] / 127;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setAttribute('aSkinI', new THREE.BufferAttribute(si, 4, false)); g.setAttribute('aSkinW', new THREE.BufferAttribute(sw, 4, true)); g.setAttribute('aZone', new THREE.BufferAttribute(zone, 4, false)); g.setIndex(new THREE.BufferAttribute(ix, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.15); g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.7, 0, -0.4), new THREE.Vector3(0.7, 1.95, 0.4));
    const bones = new THREE.DataTexture(take(Uint16Array, head.rows * head.bones * 12), head.bones * 3, head.rows, THREE.RGBAFormat, THREE.HalfFloatType); bones.magFilter = bones.minFilter = THREE.NearestFilter; bones.needsUpdate = true;
    for (const t of [map, nor]) { t.flipY = false; t.anisotropy = 8; } map.colorSpace = THREE.SRGBColorSpace;
    // l'atlas de relief ne couvre que le corps et la tête (moitié haute)
    nor.repeat.set(1, 2);
    return { name, female: name[0] === 'F', geo: g, bones, map, nor, head, acc: new Map() };
}
export function loadHeroes() {
    if (_h.loading) return _h.loading;
    const tl = new THREE.TextureLoader(), names = Object.values(HERO_CAST).flatMap((c) => [c[c.def]]), rest = Object.values(HERO_CAST).map((c) => c[c.def === 'm' ? 'f' : 'm']);
    const get = async (n) => { _h.models.set(n, await loadModel(n, tl)); };
    return (_h.loading = Promise.all([...names, ...rest].map(get)).then(() => { _h.ready = true; window.dispatchEvent(new Event('heroes-ready')); return true; }).catch((e) => { console.warn('[Avatars] modèles réalistes indisponibles, avatars d\'origine conservés :', e); return false; }));
}

// --- Matériaux ---------------------------------------------------------------------
const VERT = `
attribute vec4 aSkinI; attribute vec4 aSkinW; attribute vec4 aZone;
uniform sampler2D uBones; uniform vec4 uClip, uClipB; uniform vec3 uHead, uPivot; uniform float uBlink;
varying vec3 vRest; flat varying float vZone;
mat4 boneAt(float b, float row){ int x = int(b) * 3, y = int(row); vec4 a = texelFetch(uBones, ivec2(x, y), 0), c = texelFetch(uBones, ivec2(x + 1, y), 0), d = texelFetch(uBones, ivec2(x + 2, y), 0);
    return mat4(a.x, c.x, d.x, 0.0, a.y, c.y, d.y, 0.0, a.z, c.z, d.z, 0.0, a.w, c.w, d.w, 1.0); }
mat4 boneNow(float b){ mat4 m = boneAt(b, uClip.x) * (1.0 - uClip.z) + boneAt(b, uClip.y) * uClip.z; if (uClip.w > 0.01) m = m * (1.0 - uClip.w) + (boneAt(b, uClipB.x) * (1.0 - uClipB.z) + boneAt(b, uClipB.y) * uClipB.z) * uClip.w; return m; }
void heroSkin(inout vec3 p, inout vec3 n){
    p.y -= uBlink * aZone.y / 255.0 * 0.0105; p.z += uBlink * aZone.y / 255.0 * 0.002;
    mat4 m = boneNow(aSkinI.x) * aSkinW.x + boneNow(aSkinI.y) * aSkinW.y + boneNow(aSkinI.z) * aSkinW.z + boneNow(aSkinI.w) * aSkinW.w;
    p = (m * vec4(p, 1.0)).xyz; n = mat3(m) * n;
    vec4 isH = step(abs(aSkinI - 5.0), vec4(0.1)), isN = step(abs(aSkinI - 4.0), vec4(0.1)); float w = clamp(dot(isH, aSkinW) + 0.45 * dot(isN, aSkinW), 0.0, 1.0);
    if (w > 0.001) {
        vec3 c = (boneNow(5.0) * vec4(uPivot, 1.0)).xyz; float a = uHead.x * w, b = uHead.y * w, r = uHead.z * w; mat3 Y = mat3(cos(a), 0.0, -sin(a), 0.0, 1.0, 0.0, sin(a), 0.0, cos(a)), X = mat3(1.0, 0.0, 0.0, 0.0, cos(b), sin(b), 0.0, -sin(b), cos(b)), Z = mat3(cos(r), sin(r), 0.0, -sin(r), cos(r), 0.0, 0.0, 0.0, 1.0);
        mat3 R = Y * X * Z; p = c + R * (p - c); n = R * n; }
}
`;
function patch(mat, U, key, frag) {
    mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, U);
        s.vertexShader = VERT + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 heroP = position, objectNormal = normal; heroSkin(heroP, objectNormal);')
            .replace('#include <begin_vertex>', `vRest = position; vZone = aZone.x; ${key === 'depth' || key === 'acc-glow' ? 'vec3 transformed = position, hn = vec3(0.0, 1.0, 0.0); heroSkin(transformed, hn);' : 'vec3 transformed = heroP;'}`);
        if (frag) frag(s);
    };
    mat.customProgramCacheKey = () => `hero-${key}`;
    return mat;
}
const BODY_FRAG = `
varying vec3 vRest; flat varying float vZone; uniform vec3 uSkin, uRT, uRS, uRP, uRF, uCT, uCS, uCP, uCF, uTechCol, uGlow, uEye, uMouth; uniform vec4 uKit; uniform float uRecolor, uSeam, uBodyK; uniform sampler2D uPrint; float gSkin; vec3 gEm;
float hh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
float lm(vec3 c){ return dot(c, vec3(0.30, 0.55, 0.15)); }
float cd(vec3 a, vec3 b){ vec3 p = a / (a.r + a.g + a.b + 0.004), q = b / (b.r + b.g + b.b + 0.004); return distance(p, q) * 1.6 + abs(log((lm(a) + 0.004) / (lm(b) + 0.004))) * 0.16; }
vec3 dye(vec3 src, vec3 ref, vec3 to){ float k = clamp(pow((lm(src) + 0.003) / (lm(ref) + 0.003), 0.80), 0.30, 1.75); return to * k + 0.0015; }
`;
function bodyFrag(s) {
    s.fragmentShader = BODY_FRAG + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
            vec3 src = diffuseColor.rgb; float z = floor(vZone + 0.5), ax = abs(vRest.x); gEm = vec3(0.0); gSkin = 1.0;
            if (z > 0.5) {
                // Limites posées sur le corps (couture d'épaule, taille, cheville) : nettes, sans suivre les triangles
                float yy = vRest.y * uBodyK, dT = cd(src, uRT), dP = cd(src, uRP), dF = cd(src, uRF), arm = step(uSeam, ax) * step(0.90, yy); vec3 ref, to;
                if (arm > 0.5 || (z > 5.5)) { ref = uRS; to = uCS; }
                else if (yy > 1.03 || (yy > 0.50 && dT < dP * (yy > 0.965 ? 1.0 : 0.55))) { ref = uRT; to = uCT; }
                else if (yy < 0.135 && z > 3.5 && dF < dP + 0.04) { ref = uRF; to = uCF; }
                else { ref = uRP; to = uCP; }
                float dS = cd(src, uSkin), sk = smoothstep(0.02, -0.02, dS - min(0.17, cd(src, ref) * 0.85));
                if (yy < 1.03 && yy > 0.62 && arm < 0.5 && z < 5.5) sk = 0.0;
                if (uKit.w > 0.5 && arm > 0.5) { if (ax > 0.245 && z < 5.5) { ref = uSkin; sk = 0.0; } else sk = step(dS, dT); }
                vec3 c = mix(dye(src, ref, to), src, sk);
                if (uKit.x > 0.5 && yy > 0.95 && z < 5.5) {                                                            // veste technique : empiècements, sangles, liserés LED
                    float bod = 1.0 - arm, pan = smoothstep(0.004, 0.0, abs(ax - 0.085) - 0.026) * step(1.02, vRest.y) * step(vRest.y, 1.40), cuff = smoothstep(0.004, 0.0, abs(ax - 0.33) - 0.022);
                    c = mix(c, uTechCol * (0.8 + 0.3 * hn(vRest.xy * 260.0)), max(pan * bod, cuff * arm) * (1.0 - sk));
                    float strap = max(smoothstep(0.003, 0.0, abs(vRest.y - 1.20) - 0.013), smoothstep(0.003, 0.0, abs(vRest.y - 1.08) - 0.011)) * bod; c = mix(c, vec3(0.012), strap * (1.0 - sk));
                    float led = max(smoothstep(0.0022, 0.0, abs(ax - 0.115) - 0.0018) * step(1.02, vRest.y) * step(vRest.y, 1.40) * bod, smoothstep(0.0022, 0.0, abs(ax - 0.36) - 0.0018) * arm) * (1.0 - sk); gEm = uGlow * led * 3.0; c = mix(c, uGlow, led);
                }
                if (uKit.y > 0.5 && arm < 0.5 && vRest.z > 0.0) { vec2 q = (vRest.xy - vec2(0.0, uMouth.y - 0.315)) / vec2(0.26, 0.26) + 0.5; if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) { vec4 pr = texture2D(uPrint, q); c = mix(c, pr.rgb, pr.a * 0.92 * (1.0 - sk)); } }
                diffuseColor.rgb = mix(src, c, uRecolor); gSkin = sk;
            } else if (uKit.z > 0.5) {                                                                      // barbe : coordonnées du visage, poils en bruit étiré
                vec3 r = vRest - uMouth; float fz = smoothstep(-0.115, -0.05, r.z), lips = 1.0 - smoothstep(0.75, 1.05, length(vec2(r.x / 0.029, (r.y + 0.001) / 0.0125))), chin = 1.0 - smoothstep(0.70, 1.0, length(vec2(r.x / 0.030, (r.y + 0.036) / 0.026)));
                float mous = (1.0 - smoothstep(0.007, 0.011, abs(r.y - 0.0165 + abs(r.x) * 0.22))) * (1.0 - smoothstep(0.026, 0.036, ax)), m;
                if (uKit.z < 1.5) m = max(chin * 0.95, mous * 0.75);
                else { float top = mix(0.010, 0.050, smoothstep(0.045, 0.078, ax)); m = max(mous, (1.0 - smoothstep(top - 0.012, top + 0.006, r.y)) * smoothstep(-0.085, -0.064, r.y) * fz * smoothstep(-0.02, 0.012, max(-r.y - 0.008, ax - 0.034) + 0.012)); }
                m *= (1.0 - lips); float hair = 0.55 + 0.45 * hn(vec2(r.x * 900.0, r.y * 260.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.020, 0.013, 0.009) * (0.6 + hair), clamp(m * hair * 1.15, 0.0, 0.93));
                gSkin = 1.0 - m;
            }
        }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.86, 0.50, gSkin);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            { float w = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * gSkin; reflectedLight.directDiffuse += reflectedLight.directDiffuse * vec3(0.20, 0.05, 0.02) * (0.5 + w); } // diffusion sous la peau`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEm;');
}

// --- Accessoires (modélisés autour du regard, dans la pose de repos) ------------------
class Acc {
    constructor() { this.m = {}; }
    add(mat, geo, hex, bones, M) {
        const b = this.m[mat] || (this.m[mat] = { p: [], n: [], c: [], i: [], w: [], s: [] }), g = geo.index ? geo.toNonIndexed() : geo; if (M) g.applyMatrix4(M); if (!g.attributes.normal) g.computeVertexNormals();
        const P = g.attributes.position.array, c = new THREE.Color(hex); b.p.push(...P); b.n.push(...g.attributes.normal.array);
        for (let i = 0; i < P.length / 3; i++) { b.c.push(c.r, c.g, c.b); const w = typeof bones === 'number' ? [[bones, 1]] : bones; b.i.push(w[0][0], (w[1] || [0])[0], 0, 0); b.w.push(w[0][1], (w[1] || [0, 0])[1], 0, 0); }
    }
    build() {
        return Object.entries(this.m).map(([mat, b]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3)); g.setAttribute('aSkinI', new THREE.Float32BufferAttribute(b.i, 4)); g.setAttribute('aSkinW', new THREE.Float32BufferAttribute(b.w, 4)); g.setAttribute('aZone', new THREE.BufferAttribute(new Uint8Array(b.p.length / 3 * 4), 4)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.15); return [mat, g]; });
    }
}
const T = (x, y, z, rx = 0, ry = 0, rz = 0, s = [1, 1, 1]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(...s));
function sheet(nu, nv, f) { // surface paramétrée
    const p = [], ix = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; ix.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
function cap(A, M, sp) {
    const E = M.head.marks.eyeL, y0 = E[1] + 0.030, cz = E[2] - 0.090, [lo, hi] = M.head.skull, rx = Math.min(0.112, Math.max(0.099, hi[0] + 0.008)), rz = 0.122, ry = Math.max(0.100, Math.min(hi[1], E[1] + 0.135) - y0 + 0.012), hex = sp.cap || '#dc2626', dark = new THREE.Color(hex).multiplyScalar(0.62).getStyle();
    const dome = (k, u, v) => { const a = u * Math.PI * 2, e = v * Math.PI / 2, f = Math.max(0, Math.cos(a)), sq = Math.pow(Math.cos(e), 0.80); return [Math.sin(a) * rx * k * sq, y0 - 0.012 * (1 - f) * (1 - v) + Math.pow(Math.sin(e), 0.92) * ry * k, cz + Math.cos(a) * rz * k * sq]; };
    A.add('cloth', sheet(40, 14, (u, v) => dome(1, u, v)), hex, B.head);
    for (let i = 0; i < 6; i++) A.add('cloth', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => new THREE.Vector3(...dome(1.004, i / 6 + 1 / 12, k / 8 * 0.98)))), 16, 0.0011, 4), dark, B.head);
    A.add('cloth', new THREE.SphereGeometry(0.0065, 10, 8), dark, B.head, T(0, y0 + ry + 0.001, cz, 0, 0, 0, [1, 0.6, 1]));
    const brim = (off) => sheet(28, 8, (u, v) => { const a = (u - 0.5) * 2.15, r = 1 + v * 0.62 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u - 0.5) * 2, 2.6)), 0.55), x = Math.sin(a) * rx * r; return [x * (1 - v * 0.07), y0 + 0.004 - v * 0.012 - x * x * 1.9 + off, cz + Math.cos(a) * rz * r]; });
    A.add('cloth', brim(0), hex, B.head); A.add('cloth', brim(-0.0035), dark, B.head);
    A.add('cloth', sheet(40, 2, (u, v) => { const q = dome(1.006, u, 0); return [q[0], q[1] + (v - 0.35) * 0.012, q[2]]; }), dark, B.head);
    A.add('metal', new THREE.TorusGeometry(0.0135, 0.0032, 8, 22), sp.metal || '#fbbf24', B.head, T(0, y0 + 0.045, cz + rz * 0.93, -0.32)); // écusson
    return { y0: y0 - 0.004, rx: rx * 0.965, ry: ry * 0.95, rz: rz * 0.965, cz };
}
function headphones(A, M, sp) {
    const E = M.head.marks.eyeL, [, hi] = M.head.skull, z = E[2] - 0.098, yc = E[1] - 0.012, top = hi[1] + 0.010, w = Math.max(0.098, Math.min(0.14, hi[0] + 0.006)), hex = sp.hp || '#14161b', met = sp.metal || '#cbd5e1';
    const arc = (k) => new THREE.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => { const a = Math.PI * i / 20; return new THREE.Vector3(Math.cos(a) * (w + 0.004) * k, yc + 0.02 + Math.pow(Math.sin(a), 0.75) * (top - yc - 0.02) * k, z); }));
    const band = new THREE.TubeGeometry(arc(1.02), 48, 0.0075, 8); band.scale(1, 1, 1); A.add('gloss', band, hex, B.head, new THREE.Matrix4().makeTranslation(0, 0, z).multiply(new THREE.Matrix4().makeScale(1, 1, 2.2)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -z)));
    for (const s of [-1, 1]) {
        const x = s * 0.093, R = (geo, hx, mat, dx) => A.add(mat, geo, hx, B.head, T(x + s * dx, yc, z, 0, 0, Math.PI / 2, [1, 1, 0.86]));
        R(new THREE.CylinderGeometry(0.041, 0.043, 0.020, 28), '#0b0c0e', 'cloth', 0.002); R(new THREE.CylinderGeometry(0.036, 0.041, 0.024, 28), hex, 'gloss', 0.022); R(new THREE.CylinderGeometry(0.024, 0.024, 0.004, 28), met, 'metal', 0.036); R(new THREE.TorusGeometry(0.0365, 0.0022, 6, 30).rotateX(Math.PI / 2), met, 'metal', 0.034);
        A.add('metal', new THREE.BoxGeometry(0.005, 0.055, 0.012), met, B.head, T(s * (w + 0.007), yc + 0.045, z));
    }
}
function visor(A, M, sp) {
    const E = M.head.marks.eyeL, y = E[1] + 0.004, cz = E[2] - 0.082, glow = sp.glow || '#00e5ff';
    const arc = (r, h, dy) => sheet(40, 3, (u, v) => { const a = (u - 0.5) * 2.75; return [Math.sin(a) * 0.092 * r, y + dy + (v - 0.5) * h * (1 - 0.35 * Math.pow(Math.abs(u - 0.5) * 2, 3)), cz + Math.cos(a) * 0.112 * r]; });
    A.add('gloss', arc(1.0, 0.052, 0), '#07090d', B.head); A.add('glow', arc(1.012, 0.013, 0.004), glow, B.head); A.add('glow', arc(1.012, 0.0022, -0.017), glow, B.head); A.add('gloss', arc(0.985, 0.056, 0), '#07090d', B.head);
    for (const s of [-1, 1]) { A.add('gloss', new THREE.BoxGeometry(0.010, 0.026, 0.060), '#12161d', B.head, T(s * 0.090, y, cz - 0.004, 0, s * 0.06)); A.add('glow', new THREE.BoxGeometry(0.0035, 0.004, 0.034), glow, B.head, T(s * 0.0955, y, cz - 0.004)); }
}
function shades(A, M, sp) {
    const E = M.head.marks.eyeL, y = E[1] - 0.003, z = E[2] + 0.024, met = sp.metal || '#fbbf24', hex = sp.shades || '#090a0e';
    const lens = (s, k, dz) => sheet(18, 14, (u, v) => { const a = u * Math.PI * 2, r = Math.pow(v, 0.9), n = 3.2, c = Math.cos(a), d = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(d), n), -1 / n) * r, x = c * q * 0.0285 * k, yy = d * q * 0.0215 * k * (d > 0 ? 0.92 : 1.06); return [s * 0.0335 + x, y + yy, z + dz - Math.pow(Math.abs(s * 0.0335 + x) / 0.066, 2) * 0.014]; });
    for (const s of [-1, 1]) {
        A.add('gloss', lens(s, 1, 0.0012), hex, B.head); A.add('metal', lens(s, 1.09, -0.0004), met, B.head);
        A.add('metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.063, y + 0.008, z - 0.011), new THREE.Vector3(s * 0.079, y + 0.009, z - 0.040), new THREE.Vector3(s * 0.087, y + 0.006, z - 0.095), new THREE.Vector3(s * 0.086, y - 0.012, z - 0.122)]), 20, 0.0020, 6), met, B.head);
    }
    A.add('metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.009, y + 0.006, z), new THREE.Vector3(0, y + 0.010, z + 0.002), new THREE.Vector3(0.009, y + 0.006, z)]), 8, 0.0018, 6), met, B.head);
}
function chain(A, M, sp) {
    const k = M.head.marks, C = new THREE.Vector3(0, 0, k.neck[2] + 0.012), body = new THREE.Mesh(M.geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), rc = new THREE.Raycaster(), pts = [], met = sp.metal || '#fbbf24', yb = k.neck[1] - 0.012, N = 96;
    for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2, d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), t = Math.pow((1 + d.z) / 2, 2.8), y = yb - 0.175 * t;
        rc.set(new THREE.Vector3(C.x + d.x * 0.6, y, C.z + d.z * 0.6), d.clone().negate()); const h = rc.intersectObject(body, false).filter((q) => Math.hypot(q.point.x, q.point.z - C.z) < 0.17)[0], r = h ? Math.hypot(h.point.x - C.x, h.point.z - C.z) : 0.08;
        pts.push([d, y, r, t]);
    }
    const sm = pts.map((p, i) => { let r = 0; for (let j = -4; j <= 4; j++) r += pts[(i + j + N) % N][2]; return new THREE.Vector3(C.x + p[0].x * (Math.min(r / 9, 0.098 + 0.075 * p[3]) + 0.0055), p[1], C.z + p[0].z * (Math.max(Math.min(p[2], 0.098 + 0.10 * p[3]), Math.min(r / 9, 0.098 + 0.075 * p[3])) + 0.0055)); });
    const cv = new THREE.CatmullRomCurve3(sm, true), L = cv.getLength(), n = Math.round(L / 0.0105), up = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < n; i++) { const u = i / n, p = cv.getPointAt(u), tg = cv.getTangentAt(u), q = new THREE.Quaternion().setFromUnitVectors(up, tg), g = new THREE.TorusGeometry(0.0052, 0.0017, 6, 10), t = Math.min(1, Math.max(0, (yb - p.y) / 0.10)); A.add('metal', g, met, [[B.neck, 1 - t], [B.spine2, t]], new THREE.Matrix4().compose(p, q.multiply(new THREE.Quaternion().setFromAxisAngle(up, i % 2 ? Math.PI / 2 : 0.15)), new THREE.Vector3(1.35, 0.9, 1))); }
    const f = sm[0]; A.add('metal', new THREE.CylinderGeometry(0.0185, 0.0185, 0.004, 30), met, B.spine2, T(f.x, f.y - 0.024, f.z + 0.003, Math.PI / 2 - 0.18)); A.add('metal', new THREE.TorusGeometry(0.0185, 0.0024, 8, 30), met, B.spine2, T(f.x, f.y - 0.024, f.z + 0.004, -0.18));
}
function watch(A, M, sp) {
    const k = M.head.marks, a = new THREE.Vector3(...k.foreL), b = new THREE.Vector3(...k.handL), ax = b.clone().sub(a).normalize(), c = a.clone().lerp(b, M.female ? 0.90 : 0.91), met = sp.metal || '#fbbf24', q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax), r = M.female ? 0.0265 : 0.0315;
    const place = (g, hx, m, off = new THREE.Vector3()) => A.add(m, g, hx, B.foreL, new THREE.Matrix4().compose(c.clone().add(off), q, new THREE.Vector3(1, 1, 0.86)));
    place(new THREE.TorusGeometry(r, 0.0042, 8, 34).rotateX(Math.PI / 2).scale(1, 2.1, 1), met, 'metal');
    const out = new THREE.Vector3(0.75, 0.62, 0.1).projectOnPlane(ax).normalize(), dq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out), dp = c.clone().addScaledVector(out, r * 0.98), D = (g, hx, m, h) => A.add(m, g, hx, B.foreL, new THREE.Matrix4().compose(dp.clone().addScaledVector(out, h), dq, new THREE.Vector3(1, 1, 1)));
    D(new THREE.CylinderGeometry(0.0175, 0.0185, 0.008, 30), met, 'metal', 0.004); D(new THREE.CylinderGeometry(0.0145, 0.0145, 0.001, 30), '#07090c', 'gloss', 0.0086); D(new THREE.BoxGeometry(0.0014, 0.0008, 0.010), met, 'metal', 0.0096); D(new THREE.BoxGeometry(0.007, 0.0008, 0.0014), met, 'metal', 0.0096);
}
const MAKERS = { cap, headphones, visor, shades, chain, watch };
function accessories(M, kit, sp) {
    const key = kit.join() + JSON.stringify([sp.cap, sp.metal, sp.hp, sp.glow, sp.shades]); if (M.acc.has(key)) return M.acc.get(key);
    const A = new Acc(); let hat = null; for (const k of kit) if (MAKERS[k]) hat = MAKERS[k](A, M, sp) || hat;
    const out = { parts: A.build(), geo: M.geo };
    if (hat) { // les cheveux rentrent sous la casquette
        const g = M.geo.clone(), p = g.attributes.position; g.boundingSphere = M.geo.boundingSphere.clone();
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i) - hat.cz; if (y < hat.y0 - 0.006) continue; const e = Math.max(0, (y - hat.y0) / hat.ry), q = Math.sqrt(x * x / (hat.rx * hat.rx) + z * z / (hat.rz * hat.rz) + e * e * 1.0); if (q > 0.97) { const s = 0.97 / q; p.setXYZ(i, x * s, e > 0 ? hat.y0 + (y - hat.y0) * s : y, hat.cz + z * s); } }
        out.geo = g;
    }
    M.acc.set(key, out); return out;
}
const _prints = new Map();
function printTexture(hex) {
    if (_prints.has(hex)) return _prints.get(hex);
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.translate(256, 256); g.strokeStyle = g.fillStyle = hex; g.textAlign = 'center';
    g.lineWidth = 9; g.beginPath(); g.arc(0, -8, 150, 0, 7); g.stroke(); g.lineWidth = 3; g.beginPath(); g.arc(0, -8, 136, 0, 7); g.stroke(); g.font = '900 150px Outfit, Futura, sans-serif'; g.fillText('42', -4, 38); g.font = '800 46px Outfit, Futura, sans-serif'; g.fillText('e', 104, -28);
    g.font = '800 40px Outfit, Futura, sans-serif'; g.fillText('BOUNCE IT', 0, 208); for (let i = -4; i <= 4; i++) { const h = 14 + 26 * Math.abs(Math.cos(i * 1.3)); g.fillRect(i * 17 - 4, 72 - h / 2, 8, h); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; _prints.set(hex, t); return t;
}
let _env = null;

/**
 * @param {object} o tier, gender ('m'|'f'), spec (tenue), et pour les VIP : model, kit
 * @returns {THREE.Group|null} null tant que les modèles ne sont pas chargés
 */
export function createHero(o) {
    if (!_h.ready) return null;
    const cast = HERO_CAST[o.tier] || HERO_CAST[1], gender = o.gender === 'f' || o.gender === 'm' ? o.gender : cast.def, M = _h.models.get(o.model || cast[gender]); if (!M) return null;
    const sp = o.spec || {}, kit = (o.kit || KIT[o.tier] || []).filter((k) => !(M.female && (k === 'goatee' || k === 'beard'))), R = M.head.refs, mk = M.head.marks, col = (h, d) => ({ value: lin(h || d) }), acc = accessories(M, kit, sp);
    const U = {
        uBones: { value: M.bones }, uClip: { value: new THREE.Vector4(0, 0, 0, 0) }, uClipB: { value: new THREE.Vector4() }, uHead: { value: new THREE.Vector3() }, uPivot: { value: new THREE.Vector3(...mk.head) }, uBlink: { value: 0 },
        uSkin: { value: srgb(R.skin) }, uRT: { value: srgb(R.torso) }, uRS: { value: srgb(R.sleeve.reduce((a, v, i) => a + Math.abs(v - R.skin[i]), 0) < 0.3 ? R.torso : R.sleeve) }, uRP: { value: srgb(R.pants) }, uRF: { value: srgb(R.shoe) },
        uCT: col(sp.torso, '#3f3f46'), uCS: col(sp.sleeves || sp.torso, '#3f3f46'), uCP: col(sp.pants, '#1f2937'), uCF: col(sp.shoes, '#e5e7eb'), uTechCol: col(sp.techPanel, '#0e7490'), uGlow: col(sp.glow || sp.accent, '#00e5ff'),
        uEye: { value: new THREE.Vector3(...mk.eyeL) }, uMouth: { value: new THREE.Vector3((mk.lipT[0] + mk.lipB[0]) / 2, (mk.lipT[1] + mk.lipB[1]) / 2, (mk.lipT[2] + mk.lipB[2]) / 2) }, uRecolor: { value: o.recolor === false ? 0 : 1 }, uSeam: { value: M.female ? 0.155 : 0.192 }, uBodyK: { value: 1.80 / M.head.height },
        uKit: { value: new THREE.Vector4(kit.includes('tech') ? 1 : 0, kit.includes('print') ? 1 : 0, kit.includes('beard') ? 2 : (kit.includes('goatee') ? 1 : 0), o.tier === 2 && M.female && !o.model ? 1 : 0) }, uPrint: { value: printTexture(sp.shirt || '#fbbf24') }
    };
    const root = new THREE.Group(), inner = new THREE.Group(); root.name = 'HeroAvatar'; root.userData.dynamic = true; inner.userData.dynamic = true; root.add(inner);
    const h = M.head.height, k = LEGACY_H / h; inner.scale.setScalar(k);
    const depth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: M.map, alphaTest: 0.45 }), U, 'depth');
    const add = (g, m, alpha) => { const e = new THREE.Mesh(g, m); e.castShadow = e.receiveShadow = true; e.customDepthMaterial = alpha ? depth : depthPlain; inner.add(e); return e; };
    const depthPlain = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), U, 'depth-plain'); depthPlain.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = VERT + s.vertexShader.replace('#include <begin_vertex>', 'vRest = position; vZone = aZone.x; vec3 transformed = position, hn = vec3(0.0, 1.0, 0.0); heroSkin(transformed, hn);'); };
    const body = add(acc.geo, patch(new THREE.MeshStandardMaterial({ map: M.map, normalMap: M.nor, normalScale: new THREE.Vector2(0.9, 0.9), alphaTest: 0.45, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.7 }), U, 'std', bodyFrag), true);
    const mk2 = { cloth: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }), gloss: () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.1, clearcoat: 0.8, clearcoatRoughness: 0.06, side: THREE.DoubleSide }), metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 1, side: THREE.DoubleSide, envMapIntensity: 1.5 }), glow: () => { const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }); m.color.setScalar(2.6); return m; } };
    for (const [mat, g] of acc.parts) add(g, patch(mk2[mat](), U, `acc-${mat}`), false);

    const C = M.head.clips, st = { clip: 'idle', f: Math.random() * C.idle.frames, prev: null, pf: 0, fade: 0, rate: 1, last: 0, seed: Math.random() * 100, yaw: 0, pitch: 0, look: false };
    const hero = {
        realScale: 1 / k, clips: C, female: M.female, height: h,
        play(name, rate = 1) { st.rate = rate; if (name === st.clip || !C[name]) return; st.prev = st.clip; st.pf = st.f; st.fade = 1; st.clip = name; st.f = 0; },
        look(yaw, pitch) { st.yaw = yaw; st.pitch = pitch; st.look = true; }
    };
    const rows = (v, c, f) => { const i = Math.floor(f) % c.frames; v.x = c.row + i; v.y = c.row + (i + 1) % c.frames; v.z = f - Math.floor(f); };
    const tick = () => {
        const now = performance.now() / 1000; if (now - st.last < 0.004) return; const dt = Math.min(0.1, now - (st.last || now)); st.last = now;
        const c = C[st.clip]; st.f = (st.f + dt * c.frames / c.dur * st.rate) % c.frames; rows(U.uClip.value, c, st.f);
        if (st.fade > 0 && st.prev) { st.fade = Math.max(0, st.fade - dt / 0.25); rows(U.uClipB.value, C[st.prev], st.pf); } U.uClip.value.w = st.fade;
        const t = now + st.seed, cy = (t * 0.27) % 1; U.uBlink.value = cy < 0.035 ? Math.sin(cy / 0.035 * Math.PI) : (cy > 0.05 && cy < 0.08 && Math.sin(t * 0.7) > 0.4 ? Math.sin((cy - 0.05) / 0.03 * Math.PI) : 0);
        U.uHead.value.set(st.yaw + Math.sin(t * 0.43) * 0.05 + Math.sin(t * 0.91) * 0.02, st.pitch + Math.sin(t * 0.61) * 0.02, Math.sin(t * 0.37 + 1) * 0.02);
    };
    tick(); st.last = 0;
    inner.children.forEach((m) => { m.onBeforeRender = () => { tick(); m.material.uniformsNeedUpdate = true; }; });
    root.userData.hero = hero; root.userData.body = body;
    return root;
}
