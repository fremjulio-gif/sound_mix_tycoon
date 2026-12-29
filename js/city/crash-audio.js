/**
 * Bruits de chocs et klaxons, synthétisés (aucun fichier). Suivent le volume des effets du jeu.
 */
let _ctx = null, _noise = null, _last = {};

function ctx() {
    if (window._teaserActive) return null;
    const vol = (window.sfxVolume ?? 1) * (window.masterVolume ?? 1);
    if (vol <= 0.001) return null;
    if (!_ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        _ctx = new AC();
        _noise = _ctx.createBuffer(1, _ctx.sampleRate, _ctx.sampleRate);
        const d = _noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (_ctx.state === 'suspended') _ctx.resume().catch(() => {});
    return { ac: _ctx, vol };
}
/** Pas deux fois le même bruit dans un intervalle trop court. */
function throttled(name, ms) { const t = performance.now(); if (t - (_last[name] || 0) < ms) return true; _last[name] = t; return false; }

function burst(c, { type = 'lowpass', freq = 800, q = 0.8, gain = 0.3, dur = 0.2, rate = 1 }) {
    const { ac, vol } = c, t = ac.currentTime, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = _noise; src.playbackRate.value = rate; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(Math.max(0.0001, gain * vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(ac.destination); src.start(t, Math.random() * 0.5, dur + 0.05);
}
function tone(c, { freq = 90, to = 40, gain = 0.4, dur = 0.18, type = 'sine', delay = 0, hold = 0 }) {
    const { ac, vol } = c, t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(Math.max(0.0001, gain * vol), t); if (hold) g.gain.setValueAtTime(Math.max(0.0001, gain * vol), t + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}

/** Choc de carrosserie ; force de 0 à 1. */
export function crashSound(force) {
    const c = ctx(); if (!c || throttled('crash', 140)) return;
    const k = Math.max(0.15, Math.min(1, force));
    tone(c, { freq: 130, to: 38, gain: 0.5 * k, dur: 0.22 });
    burst(c, { freq: 500 + 1800 * k, gain: 0.45 * k, dur: 0.14 + 0.22 * k });
    if (k > 0.35) burst(c, { type: 'bandpass', freq: 3200, q: 5, gain: 0.22 * k, dur: 0.35 }); // tôle et plastique
    if (k > 0.7) burst(c, { type: 'highpass', freq: 5200, gain: 0.16 * k, dur: 0.6 }); // éclats
}
/** Mobilier renversé : potelet métallique ou chaise de terrasse. */
export function knockSound(kind = 'metal') {
    const c = ctx(); if (!c || throttled('knock', 70)) return;
    if (kind === 'metal') { tone(c, { freq: 620, to: 500, gain: 0.14, dur: 0.28, type: 'triangle' }); tone(c, { freq: 1490, to: 1420, gain: 0.07, dur: 0.18 }); }
    else burst(c, { type: 'bandpass', freq: kind === 'plastic' ? 900 : 1700, q: 2.5, gain: 0.3, dur: 0.13, rate: 0.8 });
    burst(c, { freq: 700, gain: 0.16, dur: 0.09 });
}
/** Réception d'un saut. */
export function landSound(force) {
    const c = ctx(); if (!c || throttled('land', 180)) return;
    const k = Math.max(0.1, Math.min(1, force));
    tone(c, { freq: 95, to: 34, gain: 0.55 * k, dur: 0.24 });
    burst(c, { freq: 320, gain: 0.35 * k, dur: 0.16 });
}
/** Klaxon à deux tons ; proximité de 0 à 1. */
export function hornSound(near = 1, long = false) {
    const c = ctx(); if (!c || throttled('horn', 900)) return;
    const dur = long ? 0.75 : 0.34, g = 0.10 * Math.max(0.2, Math.min(1, near));
    for (const f of [392, 494]) tone(c, { freq: f, to: f * 0.998, gain: g, dur, type: 'square', hold: dur * 0.85 });
}
/** Sonnette de vélo. */
export function bellSound() {
    const c = ctx(); if (!c || throttled('bell', 1200)) return;
    for (const d of [0, 0.11]) tone(c, { freq: 2350, to: 2300, gain: 0.08, dur: 0.22, delay: d });
}
