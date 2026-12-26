import { THREE } from './libs.js';
import { getQuality, getRenderDpr } from './quality.js';

/**
 * Pipeline cinéma partagé (ville + intérieurs).
 * Scène HDR + MSAA -> occlusion ambiante -> reflets au sol -> bloom -> rayons -> étalonnage.
 * L'AO et les reflets sont reconstruits depuis la profondeur : la scène n'est dessinée qu'UNE fois.
 */

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const DEPTH_FN = /* glsl */`
uniform highp sampler2D tDepth;
uniform vec2 uProj;      // tan(fov/2) * aspect, tan(fov/2)
uniform vec2 uNearFar;
uniform vec2 uRes;       // taille réelle du tampon de profondeur
float viewZ(float d){ return (uNearFar.x * uNearFar.y) / ((uNearFar.y - uNearFar.x) * d - uNearFar.y); }
// Recalé au centre du texel : sans ça, position et profondeur se décalent et strient les sols rasants
vec3 viewPos(vec2 uv0){ vec2 uv = (floor(uv0 * uRes + 0.25) + 0.5) / uRes; float z = viewZ(texture2D(tDepth, uv).x); return vec3((uv * 2.0 - 1.0) * uProj * -z, z); }
vec3 viewNormal(vec2 uv, vec3 p, vec2 px){
    vec3 r = viewPos(uv + vec2(px.x, 0.0)) - p, l = p - viewPos(uv - vec2(px.x, 0.0));
    vec3 t = viewPos(uv + vec2(0.0, px.y)) - p, b = p - viewPos(uv - vec2(0.0, px.y));
    vec3 dx = abs(r.z) < abs(l.z) ? r : l, dy = abs(t.z) < abs(b.z) ? t : b;
    return normalize(cross(dx, dy));
}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

const AO_FRAG = /* glsl */`
varying vec2 vUv; ${DEPTH_FN}
uniform vec2 uPx; uniform float uRadius, uIntensity, uFar;
void main(){
    float d0 = texture2D(tDepth, vUv).x;
    if (d0 >= 0.99999) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewPos(vUv);
    float fade = 1.0 - smoothstep(uFar * 0.6, uFar, -p.z);
    if (fade <= 0.0) { gl_FragColor = vec4(1.0); return; }
    vec3 n = viewNormal(vUv, p, uPx);
    float rs = clamp(uRadius / (uProj.y * -p.z) * 0.5, uPx.y * 2.0, 0.22);
    float a0 = ign(gl_FragCoord.xy) * 6.2831853, sum = 0.0, r2 = uRadius * uRadius;
    for (int i = 0; i < AO_SAMPLES; i++) {
        float t = (float(i) + 0.5) / float(AO_SAMPLES), a = a0 + t * 6.2831853 * 3.0;
        vec2 q = vUv + vec2(cos(a) * uProj.y / uProj.x, sin(a)) * rs * t;
        vec3 v = viewPos(q) - p;
        float vv = dot(v, v), vn = dot(v, n) - 0.012 * uRadius - 0.0012 * -p.z;
        float f = max(r2 - vv, 0.0);
        sum += f * f * f * max(vn / (0.0001 + vv), 0.0);
    }
    float ao = max(0.0, 1.0 - sum * uIntensity * 5.0 * uRadius / (r2 * r2 * r2 * float(AO_SAMPLES)));
    gl_FragColor = vec4(vec3(mix(1.0, ao, fade)), 1.0);
}`;

const AO_BLUR_FRAG = /* glsl */`
varying vec2 vUv; ${DEPTH_FN}
uniform sampler2D tAo; uniform vec2 uDir;
void main(){
    float z0 = viewZ(texture2D(tDepth, vUv).x), s = 0.0, w = 0.0;
    for (int i = -3; i <= 3; i++) {
        vec2 q = vUv + uDir * float(i);
        float dz = abs(viewZ(texture2D(tDepth, q).x) - z0);
        float k = exp(-float(i * i) * 0.12) * exp(-dz * 14.0 / max(1.0, -z0 * 0.12));
        s += texture2D(tAo, q).r * k; w += k;
    }
    gl_FragColor = vec4(vec3(s / max(w, 1e-4)), 1.0);
}`;

const SSR_FRAG = /* glsl */`
varying vec2 vUv; ${DEPTH_FN}
uniform sampler2D tScene; uniform vec2 uPx; uniform mat4 uCamWorld; uniform mat3 uViewRot;
uniform float uWet, uGloss, uFloorY, uFloorTol, uTime;
float h2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
void main(){
    gl_FragColor = vec4(0.0);
    float d0 = texture2D(tDepth, vUv).x;
    if (d0 >= 0.99999) return;
    vec3 p = viewPos(vUv);
    if (-p.z > 140.0) return;
    vec3 n = viewNormal(vUv, p, uPx);
    vec3 wn = normalize((uCamWorld * vec4(n, 0.0)).xyz);
    if (wn.y < 0.86) return;
    vec3 wp = (uCamWorld * vec4(p, 1.0)).xyz;
    float base = uGloss;
    if (uFloorTol > 0.0) { if (abs(wp.y - uFloorY) > uFloorTol) return; }
    // Flaques : grandes nappes + usure fine, plus réfléchissantes que la chaussée simplement humide
    float puddle = smoothstep(0.50, 0.66, vn(wp.xz * 0.22) * 0.68 + vn(wp.xz * 0.9) * 0.32);
    float refl = max(base, uWet * mix(0.34, 1.0, puddle));
    if (refl < 0.01) return;
    vec2 rip = vec2(vn(wp.xz * 9.0 + uTime * 1.7), vn(wp.xz * 9.0 - uTime * 1.5 + 31.0)) - 0.5;
    float rough = mix(0.075, 0.018, puddle) * step(0.001, uWet) + 0.012 * base;
    vec3 wN = normalize(vec3(rip.x * rough, 1.0, rip.y * rough));
    vec3 vN = normalize(uViewRot * wN), V = normalize(p), R = reflect(V, vN);
    float fres = 0.05 + 0.95 * pow(1.0 - clamp(dot(-V, vN), 0.0, 1.0), 3.6);
    float t = 0.12 + 0.02 * -p.z, jit = ign(gl_FragCoord.xy), conf = 0.0, tPrev = 0.0; vec2 hit = vec2(0.0);
    for (int i = 0; i < SSR_STEPS; i++) {
        vec3 q = p + R * (t * (1.0 + 0.25 * jit));
        if (q.z > -uNearFar.x) break;
        vec2 uv = (q.xy / (uProj * -q.z)) * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
        float sz = viewZ(texture2D(tDepth, uv).x), dz = sz - q.z;
        if (dz > 0.02 && dz < 0.6 + t * 0.55) {
            float lo = tPrev, hi = t * (1.0 + 0.25 * jit);
            for (int k = 0; k < 5; k++) {
                float m = 0.5 * (lo + hi); vec3 qm = p + R * m; vec2 um = (qm.xy / (uProj * -qm.z)) * 0.5 + 0.5;
                if (viewZ(texture2D(tDepth, um).x) > qm.z) hi = m; else lo = m;
                uv = um;
            }
            hit = uv; conf = 1.0; break;
        }
        // Ciel atteint en haut d'écran : la nappe reflète le ciel visible
        hit = uv; tPrev = t * (1.0 + 0.25 * jit); t *= STEP_GROW; 
    }
    vec2 e = smoothstep(vec2(0.0), vec2(0.10), hit) * smoothstep(vec2(0.0), vec2(0.10), 1.0 - hit);
    if (conf < 0.5) { if (texture2D(tDepth, hit).x < 0.99999) return; conf = 0.7; }
    float a = conf * e.x * e.y * refl * fres * (1.0 - smoothstep(90.0, 140.0, -p.z));
    gl_FragColor = vec4(min(texture2D(tScene, hit).rgb, vec3(12.0)), a);
}`;

const BRIGHT_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uThreshold;
vec3 f(vec2 o){ vec3 c = min(max(texture2D(tSrc, vUv + o * uPx).rgb, 0.0), vec3(40.0)); return c / (1.0 + max(c.r, max(c.g, c.b))); }
void main(){
    vec3 c = (f(vec2(-1.0,-1.0)) + f(vec2(1.0,-1.0)) + f(vec2(-1.0,1.0)) + f(vec2(1.0,1.0))) * 0.25;
    c = c / max(1e-3, 1.0 - max(c.r, max(c.g, c.b)));
    float l = max(c.r, max(c.g, c.b)), k = uThreshold * 0.5;
    float s = clamp(l - uThreshold + k, 0.0, 2.0 * k); s = s * s / (4.0 * k + 1e-4);
    gl_FragColor = vec4(c * max(s, l - uThreshold) / max(l, 1e-4), 1.0);
}`;

const DOWN_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx;
void main(){
    vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
    c += texture2D(tSrc, vUv + vec2(-1.0,-1.0) * uPx).rgb + texture2D(tSrc, vUv + vec2(1.0,-1.0) * uPx).rgb;
    c += texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uPx).rgb + texture2D(tSrc, vUv + vec2(1.0, 1.0) * uPx).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uGain;
void main(){
    vec3 c = vec3(0.0);
    c += texture2D(tSrc, vUv + vec2(-2.0, 0.0) * uPx).rgb + texture2D(tSrc, vUv + vec2(2.0, 0.0) * uPx).rgb;
    c += texture2D(tSrc, vUv + vec2(0.0, -2.0) * uPx).rgb + texture2D(tSrc, vUv + vec2(0.0, 2.0) * uPx).rgb;
    c += 2.0 * (texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uPx).rgb + texture2D(tSrc, vUv + vec2(1.0, 1.0) * uPx).rgb);
    c += 2.0 * (texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uPx).rgb + texture2D(tSrc, vUv + vec2(1.0, -1.0) * uPx).rgb);
    gl_FragColor = vec4(c / 12.0 * uGain, 1.0);
}`;

const SHAFT_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tScene; uniform highp sampler2D tDepth; uniform vec2 uSun; uniform float uAspect;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
    vec2 dir = (uSun - vUv) / 22.0, q = vUv + dir * ign(gl_FragCoord.xy); vec3 s = vec3(0.0); float w = 1.0;
    for (int i = 0; i < 22; i++) {
        if (texture2D(tDepth, q).x >= 0.99999) {
            vec2 d = (q - uSun) * vec2(uAspect, 1.0);
            s += min(texture2D(tScene, q).rgb, vec3(4.0)) * w * exp(-dot(d, d) * 5.0);
        }
        w *= 0.94; q += dir;
    }
    gl_FragColor = vec4(s / 22.0, 1.0);
}`;

const FINAL_FRAG = /* glsl */`
varying vec2 vUv; ${DEPTH_FN}
uniform sampler2D tScene, tAo, tSsr, tBloom, tShafts;
uniform vec2 uPx, uHalfPx; uniform mat4 uCamWorld;
uniform float uExposure, uAo, uSsr, uWet, uBloom, uShafts, uVignette, uGrain, uCa, uSharpen, uContrast, uSat, uTime, uSpeed, uPulse, uHaze, uHazeTop, uSunGlow;
uniform vec3 uShadowTint, uHighTint, uHazeCol, uSunCol, uSunDirV, uFlash;
vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
    const mat3 A = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 B = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    c *= uExposure / 0.6; return clamp(B * RRTAndODTFit(A * c), 0.0, 1.0);
}
vec3 toSrgb(vec3 c){ return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
vec3 scene(vec2 uv){ return max(texture2D(tScene, uv).rgb, 0.0); }
void main(){
    vec2 c0 = vUv - 0.5; float rr = dot(c0, c0);
    vec3 col = scene(vUv);
    if (uSharpen > 0.0) {
        vec3 a = scene(vUv + vec2(uPx.x, 0.0)), b = scene(vUv - vec2(uPx.x, 0.0)), c = scene(vUv + vec2(0.0, uPx.y)), d = scene(vUv - vec2(0.0, uPx.y));
        vec3 mn = min(col, min(min(a, b), min(c, d))), mx = max(col, max(max(a, b), max(c, d)));
        col = clamp(col + (col - (a + b + c + d) * 0.25) * uSharpen, mn, mx);
    }
    float ca = uCa * rr + uSpeed * rr * 0.010;
    if (ca > 0.00002) { col.r = mix(col.r, scene(vUv - c0 * ca).r, 0.85); col.b = mix(col.b, scene(vUv + c0 * ca).b, 0.85); }
    if (uSpeed > 0.01) {
        vec3 s = col; float n = fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453), amt = uSpeed * smoothstep(0.03, 0.42, rr) * 0.085;
        for (int i = 1; i <= 6; i++) s += scene(vUv - c0 * amt * (float(i) - n) / 6.0);
        col = s / 7.0;
    }
    float d = texture2D(tDepth, vUv).x; bool sky = d >= 0.99999;
    vec3 vp = viewPos(vUv); float dist = length(vp); vec3 vd = vp / max(dist, 1e-4);
    if (!sky) {
        float ao = mix(1.0, texture2D(tAo, vUv).r, uAo);
        col *= mix(vec3(ao), vec3(1.0), clamp(col * 0.22, 0.0, 0.5));
        if (uSsr > 0.0) {
            vec4 r = texture2D(tSsr, vUv) * 0.34;
            r += (texture2D(tSsr, vUv + vec2(0.0, uHalfPx.y * 1.5)) + texture2D(tSsr, vUv - vec2(0.0, uHalfPx.y * 1.5))) * 0.22;
            r += (texture2D(tSsr, vUv + vec2(uHalfPx.x, uHalfPx.y * 3.5)) + texture2D(tSsr, vUv - vec2(uHalfPx.x, uHalfPx.y * 3.5))) * 0.11;
            float a = clamp(r.a * uSsr, 0.0, 0.92);
            col = mix(col, r.rgb, a);
        }
        if (uHaze > 0.0) {
            float wy = (uCamWorld * vec4(vp, 1.0)).y;
            float f = (1.0 - exp(-dist * uHaze)) * exp(-max(0.0, wy - uHazeTop) * 0.035);
            float g = pow(max(dot(vd, uSunDirV), 0.0), 6.0) * uSunGlow;
            col = mix(col, uHazeCol + uSunCol * g, clamp(f, 0.0, 0.85));
        }
    }
    col += texture2D(tBloom, vUv).rgb * uBloom * (1.0 + uPulse * 0.9);
    col += texture2D(tShafts, vUv).rgb * uSunCol * uShafts;
    col += uFlash;
    vec3 g = toSrgb(aces(col));
    float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
    g += uShadowTint * (1.0 - l) * (1.0 - l) + uHighTint * l * l;
    g = mix(vec3(l), g, uSat);
    g = mix(g, g * g * (3.0 - 2.0 * g), uContrast);
    g *= 1.0 - uVignette * smoothstep(0.10, 0.62, rr) * (1.0 - uPulse * 0.25);
    float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    g += n * (uGrain * (1.0 - l * 0.7) + 1.0 / 255.0);
    gl_FragColor = vec4(g, 1.0);
}`;

export const LOOK_DEFAULT = Object.freeze({
    aoRadius: 1.1, aoIntensity: 1.0, aoFar: 160,
    wet: 0, gloss: 0, floorY: 0, floorTol: 0,
    bloom: 0.06, bloomThreshold: 1.0, shafts: 0,
    vignette: 0.34, grain: 0.022, ca: 0.0035, contrast: 0.22, saturation: 1.06,
    shadowTint: [0, 0, 0], highTint: [0, 0, 0],
    haze: 0, hazeTop: 0, hazeCol: [0.5, 0.6, 0.7], sunGlow: 0, sunCol: [1, 0.8, 0.6], sunDir: null
});

/** Effets momentanés pilotés par le gameplay (juice.js). */
export const fxState = { speed: 0, pulse: 0, flash: [0, 0, 0] };

const BLOOM_MIPS = 5;
let _p = null;

function mat(frag, uniforms, extra = {}) {
    return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
}
const U = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));

function build() {
    const v2 = () => new THREE.Vector2(), v3 = () => new THREE.Vector3();
    const depthU = () => ({ tDepth: null, uProj: v2(), uNearFar: v2(), uRes: v2() });
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); black.needsUpdate = true;
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
    const quad = new THREE.Mesh(new THREE.BufferGeometry(), null);
    quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    quad.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    quad.frustumCulled = false;
    const qScene = new THREE.Scene(); qScene.add(quad);
    return {
        w: 0, h: 0, msaa: -1, quad, qScene, qCam: new THREE.Camera(), black, white,
        size: v2(), viewRot: new THREE.Matrix3(), sun: v3(),
        rt: null, ao: [], ssr: null, bloom: [], shafts: null,
        m: {
            ao: mat(AO_FRAG, U({ ...depthU(), uPx: v2(), uRadius: 1, uIntensity: 1, uFar: 100 }), { defines: { AO_SAMPLES: 8 } }),
            aoBlur: mat(AO_BLUR_FRAG, U({ ...depthU(), tAo: null, uDir: v2() })),
            ssr: mat(SSR_FRAG, U({ ...depthU(), tScene: null, uPx: v2(), uCamWorld: new THREE.Matrix4(), uViewRot: new THREE.Matrix3(), uWet: 0, uGloss: 0, uFloorY: 0, uFloorTol: 0, uTime: 0 }), { defines: { SSR_STEPS: 14, STEP_GROW: '1.42' } }),
            bright: mat(BRIGHT_FRAG, U({ tSrc: null, uPx: v2(), uThreshold: 1 })),
            down: mat(DOWN_FRAG, U({ tSrc: null, uPx: v2() })),
            up: mat(UP_FRAG, U({ tSrc: null, uPx: v2(), uGain: 1 }), { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
            shafts: mat(SHAFT_FRAG, U({ tScene: null, tDepth: null, uSun: v2(), uAspect: 1 })),
            final: mat(FINAL_FRAG, U({
                ...depthU(), tScene: null, tAo: null, tSsr: null, tBloom: null, tShafts: null, uPx: v2(), uHalfPx: v2(), uCamWorld: new THREE.Matrix4(),
                uExposure: 1, uAo: 1, uSsr: 1, uWet: 0, uBloom: 0, uShafts: 0, uVignette: 0, uGrain: 0, uCa: 0, uSharpen: 0, uContrast: 0, uSat: 1, uTime: 0,
                uSpeed: 0, uPulse: 0, uHaze: 0, uHazeTop: 0, uSunGlow: 0, uShadowTint: v3(), uHighTint: v3(), uHazeCol: v3(), uSunCol: v3(), uSunDirV: v3(), uFlash: v3()
            }))
        }
    };
}

function target(w, h, type = THREE.HalfFloatType) {
    return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
}

function disposeTargets(p) {
    [p.rt, ...p.ao, p.ssr, ...p.bloom, p.shafts].forEach(t => { if (t) { t.depthTexture?.dispose(); t.dispose(); } });
    p.rt = p.ssr = p.shafts = null; p.ao = []; p.bloom = [];
}

function ensureTargets(p, w, h, msaa) {
    if (p.w === w && p.h === h && p.msaa === msaa && p.rt) return;
    disposeTargets(p);
    p.w = w; p.h = h; p.msaa = msaa;
    p.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: msaa });
    p.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    p.rt.depthTexture.minFilter = p.rt.depthTexture.magFilter = THREE.NearestFilter;
    p.ao = [target(w / 2, h / 2, THREE.UnsignedByteType), target(w / 2, h / 2, THREE.UnsignedByteType)];
    p.ssr = target(w / 2, h / 2);
    p.shafts = target(w / 4, h / 4);
    for (let i = 0, bw = w / 2, bh = h / 2; i < BLOOM_MIPS; i++, bw /= 2, bh /= 2) p.bloom.push(target(bw, bh));
}

function pass(renderer, p, material, out) {
    p.quad.material = material;
    renderer.setRenderTarget(out);
    renderer.render(p.qScene, p.qCam);
}

function setDepth(u, p, camera) {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) / camera.zoom;
    u.tDepth.value = p.rt.depthTexture;
    u.uProj.value.set(t * camera.aspect, t);
    u.uNearFar.value.set(camera.near, camera.far);
    if (u.uRes) u.uRes.value.set(p.w, p.h);
}

export function isCinePipelineAvailable() {
    return Boolean(getQuality().pipeline) && !_failed;
}
let _failed = false;

/** Rend `scene` avec le look donné. Renvoie false si le pipeline est indisponible (l'appelant fait alors un rendu direct). */
export function renderCine(renderer, scene, camera, lookIn = {}) {
    if (!isCinePipelineAvailable() || !camera.isPerspectiveCamera) return false;
    const q = getQuality();
    const L = { ...LOOK_DEFAULT, ...lookIn };
    const autoClear = renderer.autoClear, shadowAuto = renderer.shadowMap.autoUpdate;
    try {
        if (!_p) _p = build();
        const p = _p, m = p.m;
        renderer.getSize(p.size);
        const dpr = getRenderDpr(renderer.getPixelRatio());
        ensureTargets(p, Math.max(16, Math.round(p.size.x * dpr * 0.5) * 2), Math.max(16, Math.round(p.size.y * dpr * 0.5) * 2), q.msaa);
        const { w, h } = p, now = (performance.now() * 0.001) % 1000;

        renderer.setRenderTarget(p.rt);
        renderer.render(scene, camera);
        renderer.shadowMap.autoUpdate = false;
        renderer.autoClear = false;

        // Occlusion ambiante (demi-résolution)
        const useAo = q.ao > 0 && L.aoIntensity > 0;
        if (useAo) {
            if (m.ao.defines.AO_SAMPLES !== q.ao) { m.ao.defines.AO_SAMPLES = q.ao; m.ao.needsUpdate = true; }
            const u = m.ao.uniforms; setDepth(u, p, camera);
            u.uPx.value.set(1 / w, 1 / h); u.uRadius.value = L.aoRadius; u.uIntensity.value = L.aoIntensity; u.uFar.value = L.aoFar;
            pass(renderer, p, m.ao, p.ao[0]);
            const b = m.aoBlur.uniforms; setDepth(b, p, camera);
            b.tAo.value = p.ao[0].texture; b.uDir.value.set(2 / w, 0); pass(renderer, p, m.aoBlur, p.ao[1]);
            b.tAo.value = p.ao[1].texture; b.uDir.value.set(0, 2 / h); pass(renderer, p, m.aoBlur, p.ao[0]);
        }

        // Reflets du sol (mouillé en ville, parquet ciré en intérieur)
        const useSsr = q.reflections > 0 && (L.wet > 0.02 || L.gloss > 0.01);
        if (useSsr) {
            if (m.ssr.defines.SSR_STEPS !== q.reflections) { m.ssr.defines.SSR_STEPS = q.reflections; m.ssr.defines.STEP_GROW = q.reflections > 20 ? '1.22' : '1.42'; m.ssr.needsUpdate = true; }
            const u = m.ssr.uniforms; setDepth(u, p, camera);
            u.tScene.value = p.rt.texture; u.uPx.value.set(1 / w, 1 / h);
            u.uCamWorld.value.copy(camera.matrixWorld); u.uViewRot.value.setFromMatrix4(camera.matrixWorldInverse);
            u.uWet.value = L.wet; u.uGloss.value = L.gloss; u.uFloorY.value = L.floorY; u.uFloorTol.value = L.floorTol; u.uTime.value = L.wet > 0.02 ? now : 0;
            pass(renderer, p, m.ssr, p.ssr);
        }

        // Bloom (chaîne de réductions / agrandissements)
        const useBloom = q.bloom && L.bloom > 0;
        if (useBloom) {
            m.bright.uniforms.tSrc.value = p.rt.texture; m.bright.uniforms.uPx.value.set(1 / w, 1 / h); m.bright.uniforms.uThreshold.value = L.bloomThreshold;
            pass(renderer, p, m.bright, p.bloom[0]);
            for (let i = 1; i < BLOOM_MIPS; i++) {
                const s = p.bloom[i - 1]; m.down.uniforms.tSrc.value = s.texture; m.down.uniforms.uPx.value.set(1 / s.width, 1 / s.height);
                pass(renderer, p, m.down, p.bloom[i]);
            }
            for (let i = BLOOM_MIPS - 1; i > 0; i--) {
                const s = p.bloom[i]; m.up.uniforms.tSrc.value = s.texture; m.up.uniforms.uPx.value.set(1 / s.width, 1 / s.height); m.up.uniforms.uGain.value = 1.0;
                pass(renderer, p, m.up, p.bloom[i - 1]);
            }
        }

        // Rayons de soleil
        let shaftAmt = 0;
        if (L.sunDir) {
            m.final.uniforms.uSunDirV.value.copy(L.sunDir).transformDirection(camera.matrixWorldInverse);
            if (q.shafts && L.shafts > 0) {
                const sv = m.final.uniforms.uSunDirV.value;
                if (sv.z < -0.05) {
                    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)), sx = (sv.x / -sv.z) / (t * camera.aspect) * 0.5 + 0.5, sy = (sv.y / -sv.z) / t * 0.5 + 0.5;
                    const off = Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5));
                    shaftAmt = L.shafts * THREE.MathUtils.clamp(1 - (off - 0.5) / 0.6, 0, 1);
                    if (shaftAmt > 0.01) {
                        const u = m.shafts.uniforms; u.tScene.value = p.rt.texture; u.tDepth.value = p.rt.depthTexture; u.uSun.value.set(sx, sy); u.uAspect.value = camera.aspect;
                        pass(renderer, p, m.shafts, p.shafts);
                    }
                }
            }
        }

        const u = m.final.uniforms; setDepth(u, p, camera);
        u.tScene.value = p.rt.texture;
        u.tAo.value = useAo ? p.ao[0].texture : p.white;
        u.tSsr.value = useSsr ? p.ssr.texture : p.black;
        u.tBloom.value = useBloom ? p.bloom[0].texture : p.black;
        u.tShafts.value = shaftAmt > 0.01 ? p.shafts.texture : p.black;
        u.uPx.value.set(1 / w, 1 / h); u.uHalfPx.value.set(2 / w, 2 / h); u.uCamWorld.value.copy(camera.matrixWorld);
        u.uExposure.value = renderer.toneMappingExposure; u.uSsr.value = useSsr ? 1 : 0;
        u.uBloom.value = L.bloom; u.uShafts.value = shaftAmt; u.uVignette.value = L.vignette; u.uGrain.value = L.grain; u.uCa.value = L.ca;
        u.uSharpen.value = q.sharpen; u.uContrast.value = L.contrast; u.uSat.value = L.saturation; u.uTime.value = now;
        u.uSpeed.value = fxState.speed; u.uPulse.value = fxState.pulse; u.uFlash.value.fromArray(fxState.flash);
        u.uHaze.value = L.haze; u.uHazeTop.value = L.hazeTop; u.uSunGlow.value = L.sunGlow;
        u.uShadowTint.value.fromArray(L.shadowTint); u.uHighTint.value.fromArray(L.highTint); u.uHazeCol.value.fromArray(L.hazeCol); u.uSunCol.value.fromArray(L.sunCol);
        pass(renderer, p, m.final, null);
        return true;
    } catch (err) {
        console.warn('cine-pipeline: repli sur le rendu direct :', err?.message || err);
        _failed = true;
        return false;
    } finally {
        renderer.setRenderTarget(null);
        renderer.autoClear = autoClear;
        renderer.shadowMap.autoUpdate = shadowAuto;
    }
}

/** Cible HDR courante, pour précompiler les matériaux dans la bonne variante de shader. */
export function getCineTarget() { return _p ? _p.rt : null; }

/** Faisceau volumétrique doux (phares, lampadaires, projecteurs) : s'estompe vers le bout et sur les bords. */
export function makeBeamMaterial(color, opacity = 0.2) {
    const m = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
        vertexShader: `varying float vT; varying vec3 vN; varying vec3 vV;
            void main(){ vT = uv.y; vec4 p = vec4(position, 1.0); mat3 r = mat3(1.0);
            #ifdef USE_INSTANCING
                p = instanceMatrix * p; r = mat3(instanceMatrix);
            #endif
            vec4 mv = modelViewMatrix * p; vN = normalize(normalMatrix * r * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vT; varying vec3 vN; varying vec3 vV;
            void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); float len = vT * vT * smoothstep(0.0, 0.25, vT);
            gl_FragColor = vec4(uColor * edge * len * uOpacity, 1.0); }`
    });
    // Même interface que MeshBasicMaterial pour le code existant (mat.opacity = x)
    Object.defineProperty(m, 'opacity', { get() { return m.uniforms.uOpacity.value; }, set(v) { if (m.uniforms) m.uniforms.uOpacity.value = v; } });
    return m;
}
