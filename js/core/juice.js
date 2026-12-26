import { THREE } from './libs.js';
import { fxState } from './cine-pipeline.js';

/**
 * Sensations de jeu : secousses, pulsation sur le beat, flashs, traînées et particules de conduite.
 * Purement visuel : n'écrit jamais dans l'état de la partie.
 */
const reduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const _j = { trauma: 0, pulse: 0, flash: 0, flashCol: [1, 0.8, 0.5], last: 0, bins: null, avg: 0 };

export function shake(amount) { _j.trauma = Math.min(1, _j.trauma + amount * (reduced() ? 0.2 : 1)); }
export function pulse(amount = 1) { _j.pulse = Math.min(1.4, Math.max(_j.pulse, amount)); }
export function flash(hex = '#ffd28a', amount = 0.35) {
    const c = new THREE.Color(hex);
    _j.flashCol = [c.r, c.g, c.b];
    _j.flash = Math.min(0.6, amount * (reduced() ? 0.3 : 1));
}

/** Kick détecté dans la musique réellement jouée (aucun effet si rien ne joue). */
function readBeat(dt) {
    const an = window._musicAnalyser;
    if (!an) return;
    if (!_j.bins || _j.bins.length !== an.frequencyBinCount) _j.bins = new Uint8Array(an.frequencyBinCount);
    an.getByteFrequencyData(_j.bins);
    let e = 0;
    for (let i = 1; i < 5; i++) e += _j.bins[i];
    e /= 4 * 255;
    if (e > 0.25 && e > _j.avg * 1.18) pulse(Math.min(0.8, (e - _j.avg) * 3));
    _j.avg += (e - _j.avg) * Math.min(1, dt * 4);
}

/** À appeler une fois par image, avant le rendu. `speed` : 0..1, flou radial de vitesse. */
export function tickJuice(speed = 0) {
    const now = performance.now(), dt = Math.min(0.05, Math.max(0.001, (now - (_j.last || now - 16)) / 1000));
    _j.last = now;
    if (_pts) _pts.visible = !window._teaserActive;
    if (window._teaserActive) { fxState.speed = 0; fxState.pulse = 0; fxState.flash = [0, 0, 0]; return dt; }
    readBeat(dt);
    _j.trauma = Math.max(0, _j.trauma - dt * 1.7);
    _j.pulse *= Math.exp(-6.5 * dt);
    _j.flash *= Math.exp(-5.5 * dt);
    fxState.pulse = _j.pulse;
    fxState.speed += ((reduced() ? 0 : speed) - fxState.speed) * Math.min(1, dt * 5);
    fxState.flash = _j.flashCol.map((v) => v * _j.flash);
    return dt;
}

/** Décale la caméra sans dérive : à appeler APRÈS son placement, elle est replacée à l'image suivante. */
export function applyShake(camera, base = 0) {
    const t = performance.now() * 0.001, a = _j.trauma * _j.trauma + (reduced() ? 0 : base);
    if (a < 0.0005) return;
    const n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 2.17 + p * 1.7) * 0.4;
    camera.rotateX(n(31, 0) * a * 0.030);
    camera.rotateY(n(27, 2) * a * 0.030);
    camera.rotateZ(n(23, 5) * a * 0.045);
}

// --- Particules de conduite ---------------------------------------------------
const MAX = 260;
let _pts = null, _cursor = 0;
const _live = [];

function ensureParticles(root) {
    if (_pts) return _pts;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3).fill(-999), 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(MAX * 4), 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX), 1));
    const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { uH: { value: 900 } },
        vertexShader: 'attribute vec4 aCol; attribute float aSize; varying vec4 vC; uniform float uH; void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(420.0, aSize * uH / max(0.5, -mv.z)); gl_Position = projectionMatrix * mv; }',
        // alpha prémultiplié ; vC.a négatif = particule lumineuse (étincelle, flamme)
        fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float k = pow(max(0.0, 1.0 - d), 1.6); float a = abs(vC.a) * k; gl_FragColor = vec4(vC.rgb * a, vC.a < 0.0 ? 0.0 : a); }'
    });
    _pts = new THREE.Points(g, m);
    _pts.frustumCulled = false;
    _pts.name = 'JuiceParticles';
    root.add(_pts);
    for (let i = 0; i < MAX; i++) _live.push({ life: 0 });
    return _pts;
}

export function emit(root, x, y, z, o = {}) {
    ensureParticles(root);
    const p = _live[_cursor];
    Object.assign(p, { x, y, z, i: _cursor, vx: 0, vy: 0.4, vz: 0, life: 0.7, size: 0.5, grow: 1.5, col: [0.6, 0.6, 0.62], a: 0.3, glow: false, grav: 0, drag: 1.5 }, o);
    p.max = p.life;
    _cursor = (_cursor + 1) % MAX;
}

export function tickParticles(dt, camera, height) {
    if (!_pts) return;
    const pos = _pts.geometry.attributes.position, col = _pts.geometry.attributes.aCol, size = _pts.geometry.attributes.aSize;
    let any = false;
    for (let i = 0; i < MAX; i++) {
        const p = _live[i];
        if (p.life <= 0) { if (size.array[i] !== 0) { size.array[i] = 0; any = true; } continue; }
        any = true;
        p.life -= dt;
        const k = Math.max(0, p.life / p.max), dr = Math.exp(-p.drag * dt);
        p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt;
        pos.setXYZ(i, p.x, p.y, p.z);
        col.setXYZW(i, p.col[0], p.col[1], p.col[2], (p.glow ? -1 : 1) * p.a * k);
        size.array[i] = p.life > 0 ? p.size : 0;
    }
    if (any) { pos.needsUpdate = col.needsUpdate = size.needsUpdate = true; }
    if (camera) _pts.material.uniforms.uH.value = height / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 0.5;
}

Object.assign(globalThis, { juiceShake: shake, juicePulse: pulse, juiceFlash: flash });
