/**
 * Niveaux de qualité graphique + résolution adaptative.
 * - 'auto' : mobile / GPU faible -> low, sinon high, puis la résolution interne s'ajuste au FPS réel.
 * - Persisté hors sauvegarde de partie (clé dédiée) : ne touche jamais DEFAULT_STATE.
 */
const STORAGE_KEY = 'bounce_gfx_quality';

export const QUALITY_TIERS = Object.freeze({
    low:    { label: 'Bas',   pipeline: false, maxDpr: 1.0,  msaa: 0, ao: 0,  bloom: false, reflections: 0,  shafts: false, sharpen: 0,    shadowMap: 1024, shadowFar: 140, dist: 0.55 },
    medium: { label: 'Moyen', pipeline: true,  maxDpr: 1.0,  msaa: 2, ao: 6,  bloom: true,  reflections: 0,  shafts: false, sharpen: 0.45, shadowMap: 1024, shadowFar: 180, dist: 0.75 },
    high:   { label: 'Élevé', pipeline: true,  maxDpr: 1.5,  msaa: 4, ao: 8,  bloom: true,  reflections: 14, shafts: true,  sharpen: 0.35, shadowMap: 2048, shadowFar: 240, dist: 1.0 },
    ultra:  { label: 'Ultra', pipeline: true,  maxDpr: 2.0,  msaa: 4, ao: 14, bloom: true,  reflections: 28, shafts: true,  sharpen: 0.2,  shadowMap: 2048, shadowFar: 320, dist: 1.5 }
});

const SCALE_STEPS = [1.0, 0.88, 0.76, 0.66];
const _q = { choice: 'auto', tier: 'high', scaleIdx: 0, frames: 0, t0: 0, slow: 0, fast: 0, listeners: [] };

function detectTier() {
    try {
        const r = globalThis.renderer;
        const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
        if (coarse || window.isMobile) return 'low';
        if (r && (!r.capabilities.isWebGL2 || r.capabilities.maxTextureSize < 8192)) return 'low';
        const gl = r && r.getContext();
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
        if (/swiftshader|llvmpipe|software/i.test(gpu)) return 'low';
        if (/intel/i.test(gpu) && !/arc/i.test(gpu)) return 'medium';
        return 'high';
    } catch (_) {
        return 'medium';
    }
}

function resolve() {
    const prev = _q.tier;
    _q.tier = QUALITY_TIERS[_q.choice] ? _q.choice : detectTier();
    _q.scaleIdx = 0;
    if (prev !== _q.tier) _q.listeners.forEach(fn => { try { fn(getQuality()); } catch (e) { console.warn('quality listener:', e); } });
}

export function initQuality() {
    try { _q.choice = localStorage.getItem(STORAGE_KEY) || 'auto'; } catch (_) {}
    resolve();
    syncButtons();
}

export function getQuality() { return QUALITY_TIERS[_q.tier]; }
export function getQualityTier() { return _q.tier; }
export function getQualityChoice() { return _q.choice; }
export function onQualityChange(fn) { _q.listeners.push(fn); }

export function setQuality(choice) {
    _q.choice = (choice === 'auto' || QUALITY_TIERS[choice]) ? choice : 'auto';
    try { localStorage.setItem(STORAGE_KEY, _q.choice); } catch (_) {}
    resolve();
    syncButtons();
}

function syncButtons() {
    document.querySelectorAll('[data-gfx-quality]').forEach(b => {
        b.classList.toggle('active', b.dataset.gfxQuality === _q.choice);
    });
}

/** Densité du canvas : sans pipeline, elle EST la résolution de rendu, donc plafonnée par le niveau. */
export function getCanvasDpr() {
    const cap = window.isMobile ? 1.25 : 2;
    return Math.min(window.devicePixelRatio || 1, getQuality().pipeline || window.isMobile ? cap : Math.min(cap, getQuality().maxDpr));
}

/** Densité de pixels interne visée, indépendante de la taille CSS du canvas. */
export function getRenderDpr(canvasDpr) {
    // Teaser / export vidéo : résolution fixe, jamais d'adaptation en cours de plan.
    if (window._teaserActive) return Math.min(canvasDpr, getQuality().maxDpr);
    return Math.max(0.6, Math.min(canvasDpr, getQuality().maxDpr) * SCALE_STEPS[_q.scaleIdx]);
}

/** À appeler une fois par image affichée : baisse vite la résolution si ça rame, la remonte prudemment. */
export function tickAdaptiveResolution() {
    if (_q.choice !== 'auto' || window._teaserActive || document.hidden) { _q.frames = 0; return; }
    const now = performance.now();
    if (_q.frames === 0) { _q.t0 = now; _q.frames = 1; return; }
    _q.frames++;
    const span = now - _q.t0;
    if (span < 1500) return;
    const fps = ((_q.frames - 1) * 1000) / span;
    _q.frames = 0;
    if (fps < 8) return; // onglet en arrière-plan ou chargement : mesure sans valeur
    if (fps < 57) { _q.slow++; _q.fast = 0; } else if (fps > 58) { _q.fast++; _q.slow = 0; } else { _q.slow = 0; _q.fast = 0; }
    if (_q.slow >= 2 && _q.scaleIdx < SCALE_STEPS.length - 1) { _q.scaleIdx++; _q.slow = 0; _q.fast = 0; _q.hold = now + 60000; } // évite l'oscillation netteté / fluidité
    else if (_q.fast >= 6 && _q.scaleIdx > 0 && now > (_q.hold || 0)) { _q.scaleIdx--; _q.fast = 0; }
}

Object.assign(globalThis, { getCanvasDpr, setGraphicsQuality: setQuality, getGraphicsQuality: getQualityTier });
