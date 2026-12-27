import { THREE } from '../core/libs.js';
import { renderCine } from '../core/cine-pipeline.js';
import { getQuality, onQualityChange, tickAdaptiveResolution } from '../core/quality.js';

/**
 * Éclairage + rendu de Bounce City.
 * - Ombres CSM 3 cascades (les deux plus lointaines sont rafraîchies une image sur deux)
 * - Cycle jour/nuit continu (plus de bascule brutale jour -> golden -> nuit)
 * - Reflets d'environnement générés depuis le ciel réel, régénérés quand l'heure change
 * - Image finale : pipeline cinéma partagé (js/core/cine-pipeline.js), repli direct si indisponible
 */

const _postState = {
    initialized: false,
    active: false,
    fallback: false,
    renderer: null,
    scene: null,
    camera: null,
    csmParent: null,
    csm: null,
    csmMats: new WeakSet(),
    frame: 0,
    look: {},
    sunDir: new THREE.Vector3(0.45, 0.72, 0.35),
    lightDir: new THREE.Vector3(-0.45, -0.72, -0.35),
    tmpCol: new THREE.Color(),
    tmpCol2: new THREE.Color(),
    interiorEnv: null,
    env: null,
    envKey: '',
    pmrem: null,
    envScene: null
};

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Poids continus jour / golden hour / nuit (somme = 1) pour une heure donnée. */
export function getDayWeights(hour) {
    const night = 1 - smooth(5.6, 6.8, hour) + smooth(20.0, 21.2, hour);
    const golden = smooth(5.6, 6.8, hour) * (1 - smooth(8.0, 9.2, hour)) + smooth(17.0, 18.8, hour) * (1 - smooth(20.0, 21.2, hour));
    return { night, golden, day: Math.max(0, 1 - night - golden) };
}

function isLowTierHardware(renderer) {
    try {
        return !getQuality().pipeline || (renderer?.capabilities?.maxTextureSize || 4096) < 2048 || !renderer?.capabilities?.isWebGL2;
    } catch (_) {
        return false;
    }
}

export async function initCityPostFx(renderer, scene, camera, cityRoot = null) {
    if (_postState.initialized || !renderer || !scene || !camera) return _postState;
    _postState.initialized = true;
    _postState.renderer = renderer;
    _postState.scene = scene;
    _postState.camera = camera;
    _postState.csmParent = cityRoot || scene;

    if (isLowTierHardware(renderer)) {
        _postState.fallback = true;
        return _postState;
    }

    try {
        const { CSM } = await import('three/addons/csm/CSM.js');
        const q = getQuality();
        const csm = new CSM({
            maxFar: q.shadowFar,
            cascades: 3,
            mode: 'practical',
            parent: _postState.csmParent,
            shadowMapSize: q.shadowMap,
            lightDirection: _postState.lightDir.clone(),
            lightIntensity: 1.9,
            lightNear: 1,
            lightFar: 900,
            lightMargin: 120,
            shadowBias: -0.00025,
            camera
        });
        csm.fade = true;
        for (let i = 0; i < csm.lights.length; i++) {
            const l = csm.lights[i];
            l.shadow.normalBias = 0.032;
            l.shadow.bias = i === 0 ? -0.00022 : -0.00038;
            l.shadow.radius = 2.0;
        }
        _postState.csm = csm;

        // Upgrade every existing city material in csmParent so cascades cover terrain + already streamed meshes
        _postState.csmParent.traverse((obj) => {
            if (obj.isMesh && obj.material) {
                setupMaterialForCsm(obj.material);
            }
        });

        _pending.forEach((m) => setupMaterialForCsm(m));
        _pending.clear();

        onQualityChange((nq) => {
            if (!_postState.csm) return;
            _postState.csm.maxFar = nq.shadowFar;
            _postState.csm.lights.forEach((l) => {
                l.shadow.mapSize.set(nq.shadowMap, nq.shadowMap);
                if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
                l.shadow.needsUpdate = true;
            });
            _postState.csm.updateFrustums();
        });

        setCityPostFxActive(_postState.active);
    } catch (err) {
        console.warn('city-postfx: Falling back to standard WebGLRenderer:', err?.message || err);
        _postState.fallback = true;
    }

    return _postState;
}

const _pending = new Set();
export function setupMaterialForCsm(material) {
    if (!material || _postState.fallback) return;
    // Les ombres arrivent en différé : on garde la main sur les matériaux créés avant, même hors de la scène
    if (!_postState.csm) { (Array.isArray(material) ? material : [material]).forEach((m) => _pending.add(m)); return; }
    if (Array.isArray(material)) {
        for (let i = 0; i < material.length; i++) setupMaterialForCsm(material[i]);
        return;
    }
    if (_postState.csmMats.has(material)) return;
    if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial && !material.isMeshLambertMaterial) return;
    if (material.transparent && !material.alphaTest) return;

    _postState.csmMats.add(material);
    const prevCompile = (typeof material.onBeforeCompile === 'function') ? material.onBeforeCompile : null;
    _postState.csm.setupMaterial(material);
    if (prevCompile) {
        const csmCompile = material.onBeforeCompile;
        material.onBeforeCompile = function (shader, renderer) {
            csmCompile.call(this, shader, renderer);
            prevCompile.call(this, shader, renderer);
        };
    }
    material.needsUpdate = true;
}

const INTERIOR_LIGHTS = ['ceilingLight', 'pcScreenLight', 'deskBiasLight', 'windowBounceLight'];

export function setCityPostFxActive(active) {
    const was = _postState.active;
    _postState.active = Boolean(active);
    const scene = _postState.scene || globalThis.scene;

    // Les lampes de la chambre coûtent un calcul par pixel même éteintes : on les retire en ville.
    if (was !== _postState.active) {
        INTERIOR_LIGHTS.forEach((k) => { if (globalThis[k]) globalThis[k].visible = !_postState.active; });
        if (scene) {
            if (_postState.active) {
                _postState.interiorEnv = scene.environment;
                if (_postState.env) scene.environment = _postState.env.texture;
                _postState.envKey = '';
            } else if (_postState.interiorEnv) {
                scene.environment = _postState.interiorEnv;
            }
        }
    }

    const su = window.exteriorSkyUniforms;
    if (su && su.uCitySky) { su.uCitySky.value = _postState.active ? 1 : 0; if (!_postState.active) su.uSunDisc.value = 0; }

    if (_postState.csm) {
        for (let i = 0; i < _postState.csm.lights.length; i++) {
            _postState.csm.lights[i].visible = _postState.active;
        }
        if (globalThis.dirLight) globalThis.dirLight.visible = !_postState.active;
    }
}

/** Conservé pour compatibilité (teaser / export) : le pipeline suit seul la taille du renderer. */
export function resizeCityPostFx() {
    if (_postState.csm) _postState.csm.updateFrustums();
}

/** Reflets : on photographie le ciel du moment pour que vitres, carrosseries et eau reflètent Bounce City. */
function refreshSkyEnvironment(hour, rain) {
    const { renderer, scene } = _postState;
    if (!renderer || !scene || !_postState.active || !window.skyDomeMesh || !window.exteriorSkyUniforms) return;
    const key = `${Math.round(hour * 4)}|${Math.round(rain * 4)}`; // un quart d'heure de jeu : écarts trop petits pour se voir
    if (key === _postState.envKey) return;
    _postState.envKey = key;
    try {
        if (!_postState.pmrem) {
            _postState.pmrem = new THREE.PMREMGenerator(renderer);
            const s = new THREE.Scene();
            s.add(new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), window.skyDomeMesh.material));
            const ground = new THREE.Mesh(new THREE.CircleGeometry(58, 24), new THREE.MeshBasicMaterial({ color: '#3a3a3c' }));
            ground.rotation.x = -Math.PI / 2; ground.position.y = -3;
            s.add(ground);
            _postState.envScene = s; _postState.envGround = ground.material;
        }
        const w = getDayWeights(hour);
        _postState.envGround.color.setRGB(0.20 * w.day + 0.17 * w.golden + 0.022 * w.night, 0.20 * w.day + 0.125 * w.golden + 0.024 * w.night, 0.21 * w.day + 0.11 * w.golden + 0.034 * w.night);
        // La lumière d'ambiance réelle est bien moins saturée que le bleu visible du ciel
        const su = window.exteriorSkyUniforms, z0 = su.uZenithColor.value.clone(), h0 = su.uHorizonColor.value.clone(), disc = su.uSunDisc ? su.uSunDisc.value : 0;
        const soften = (c, k) => { const l = c.r * 0.3 + c.g * 0.5 + c.b * 0.2; c.r += (l * 1.10 - c.r) * k; c.g += (l * 1.04 - c.g) * k; c.b += (l * 0.98 - c.b) * k; };
        soften(su.uZenithColor.value, 0.72 * w.day + 0.35 * w.golden + 0.2 * w.night); soften(su.uHorizonColor.value, 0.5 * w.day);
        su.uZenithColor.value.multiplyScalar(1 + w.day * 1.3 + w.golden * 0.3);
        if (su.uSunDisc) su.uSunDisc.value = 0;
        const next = _postState.pmrem.fromScene(_postState.envScene, 0.02, 0.1, 100);
        su.uZenithColor.value.copy(z0); su.uHorizonColor.value.copy(h0); if (su.uSunDisc) su.uSunDisc.value = disc;
        if (_postState.env) _postState.env.dispose();
        _postState.env = next;
        scene.environment = next.texture;
    } catch (err) {
        console.warn('city-postfx: reflets du ciel indisponibles :', err?.message || err);
    }
}

/** Mélange trois couleurs selon les poids jour / golden / nuit. */
function mixDay(out, w, day, golden, night) {
    const c = _postState.tmpCol2;
    out.setRGB(0, 0, 0);
    c.set(day); out.r += c.r * w.day; out.g += c.g * w.day; out.b += c.b * w.day;
    c.set(golden); out.r += c.r * w.golden; out.g += c.g * w.golden; out.b += c.b * w.golden;
    c.set(night); out.r += c.r * w.night; out.g += c.g * w.night; out.b += c.b * w.night;
    return out;
}
const mixNum = (w, d, g, n) => d * w.day + g * w.golden + n * w.night;
const mixArr = (w, d, g, n) => d.map((v, i) => mixNum(w, v, g[i], n[i]));

export function updateCityLightingAndPostFx(weatherState, scene, camera) {
    if (!weatherState) return;
    const hr = Number.isFinite(weatherState.hour) ? weatherState.hour : 10.0;
    const rain = Math.max(0, Math.min(1, Number(weatherState.rain) || 0));
    const w = getDayWeights(hr);
    // En jeu : couleurs de photo de rue. Le teaser garde l'étalonnage clip, plus chaud et contrasté.
    const film = window._teaserActive ? 1 : 0, pick = (photo, clip) => film ? clip : photo;

    // Course du soleil (E -> S -> O), puis lune. L'échange se fait quand les deux sont éteints.
    const sunUp = hr >= 6.0 && hr < 20.55;
    let elevRad, azimRad;
    if (!sunUp) {
        elevRad = 0.62;
        azimRad = -2.35;
    } else {
        const dayFrac = Math.max(0, Math.min(1, (hr - 6.0) / 14.5));
        elevRad = 0.13 + Math.sin(dayFrac * Math.PI) * 0.92;
        azimRad = (1.0 - dayFrac) * Math.PI * 0.92 - Math.PI * 0.42;
    }
    const cosE = Math.cos(elevRad);
    _postState.sunDir.set(Math.sin(azimRad) * cosE, Math.sin(elevRad), Math.cos(azimRad) * cosE).normalize();
    _postState.lightDir.copy(_postState.sunDir).negate();
    const swap = sunUp ? smooth(6.0, 6.6, hr) * (1 - smooth(19.9, 20.5, hr)) : Math.max(smooth(20.6, 21.3, hr), 1 - smooth(5.4, 5.95, hr));

    if (window.exteriorSkyUniforms) {
        const u = window.exteriorSkyUniforms;
        mixDay(u.uZenithColor.value, w, pick('#2c68b4', '#1f5bb0'), pick('#4d72ad', '#33406f'), '#050915');
        mixDay(u.uHorizonColor.value, w, pick('#bdd6ea', '#a9cdee'), pick('#f0c092', '#f2925c'), '#16203c');
        mixDay(u.uSunColor.value, w, '#fff4dc', pick('#ffcf98', '#ffae66'), '#a5c0ff');
        u.uNight.value = w.night + w.golden * 0.30;
        u.uSunPos.value.copy(_postState.sunDir);
        if (u.uSunDir3) { u.uSunDir3.value.copy(_postState.sunDir); u.uCitySky.value = 1; u.uSunDisc.value = sunUp ? swap * (1 - rain) : 0; }
        u.uStorm.value = rain * 0.85;
        if (rain > 0.02) {
            u.uZenithColor.value.lerp(_postState.tmpCol.set(w.night > 0.5 ? '#0d1420' : '#3c4b5c'), rain * 0.65);
            u.uHorizonColor.value.lerp(_postState.tmpCol.set(w.night > 0.5 ? '#1a2333' : '#7a8796'), rain * 0.65);
        }
    }

    if (scene && scene.fog) {
        mixDay(scene.fog.color, w, pick('#9db4cb', '#93b2d4'), pick('#c7b2a2', '#b9806a'), '#0c1326');
        scene.fog.color.lerp(_postState.tmpCol.set(w.night > 0.5 ? '#151b28' : '#737f8c'), rain * 0.68);
        scene.fog.density = mixNum(w, 0.00078, 0.00100, 0.0015) + rain * 0.0014;
    }

    const rainSunAtten = 1.0 - 0.72 * rain;
    const targetSunInt = mixNum(w, 3.1, 2.9, 0.55) * rainSunAtten * swap;
    const sunCol = mixDay(new THREE.Color(), w, pick('#fff3e2', '#fff0d6'), pick('#ffc48c', '#ff9d52'), '#8fb0ff');

    if (globalThis.hemiLight) {
        const h = globalThis.hemiLight;
        // L'essentiel de l'ambiance vient désormais du ciel (scene.environment) : l'hémisphère ne fait que déboucher.
        h.intensity = mixNum(w, 1.15, 1.00, 0.85) + rain * 0.16;
        mixDay(h.color, w, '#dbe6f4', pick('#cfd2e2', '#c9bfe0'), '#7f97cf');
        mixDay(h.groundColor, w, '#a89a86', pick('#a08a74', '#9a6a4a'), '#46342a');
        h.color.lerp(_postState.tmpCol.set(w.night > 0.5 ? '#4f5d75' : '#b7c4d1'), rain * 0.55);
    }

    if (_postState.csm && !_postState.fallback && _postState.active) {
        _postState.csm.lightDirection.copy(_postState.lightDir);
        if (globalThis.dirLight) globalThis.dirLight.visible = false;
        for (let i = 0; i < _postState.csm.lights.length; i++) {
            const l = _postState.csm.lights[i];
            l.visible = true;
            l.color.copy(sunCol);
            if (rain > 0.1) l.color.lerp(_postState.tmpCol.set('#c4cfdc'), rain * 0.45);
            l.intensity = targetSunInt;
        }
    } else if (globalThis.dirLight) {
        globalThis.dirLight.visible = true;
        globalThis.dirLight.position.copy(_postState.sunDir).multiplyScalar(280);
        globalThis.dirLight.color.copy(sunCol);
        globalThis.dirLight.intensity = targetSunInt;
    }

    refreshSkyEnvironment(hr, rain);

    const L = _postState.look;
    L.wet = rain;
    L.aoRadius = 1.5; L.aoIntensity = mixNum(w, 1.0, 0.95, 0.8); L.aoFar = 170;
    L.bloom = mixNum(w, 0.035, 0.065, 0.13) + rain * 0.03;
    L.bloomThreshold = mixNum(w, 1.5, 1.15, 0.85);
    L.shafts = sunUp ? mixNum(w, 0.30, 0.95, 0) * swap * (1 - rain) : 0;
    L.sunGlow = (sunUp ? mixNum(w, 0.22, pick(0.62, 0.95), 0.0) : 0.10) * swap * (1 - rain * 0.8);
    L.sunDir = _postState.sunDir;
    L.sunCol = [sunCol.r, sunCol.g, sunCol.b];
    L.haze = mixNum(w, 0.0006, pick(0.0010, 0.0016), 0.0014) + rain * 0.0030;
    L.hazeTop = 14;
    const hz = mixDay(_postState.tmpCol, w, pick('#b9cddf', '#a9c8e6'), pick('#cfb7a2', '#d08a66'), '#1a2442');
    L.hazeCol = [hz.r * (1 - rain * 0.35), hz.g * (1 - rain * 0.28), hz.b * (1 - rain * 0.16)];
    L.vignette = mixNum(w, pick(0.14, 0.20), pick(0.20, 0.34), 0.40);
    L.contrast = mixNum(w, pick(0.14, 0.16), pick(0.16, 0.24), 0.18);
    L.saturation = mixNum(w, pick(1.03, 1.12), pick(1.02, 1.10), 1.08) - rain * 0.10;
    L.shadowTint = mixArr(w, [0.000, 0.001, 0.008], pick([0.000, 0.000, 0.010], [-0.004, -0.004, 0.024]), [-0.008, 0.004, 0.026]);
    L.highTint = mixArr(w, pick([0.006, 0.003, -0.004], [0.016, 0.006, -0.014]), pick([0.014, 0.006, -0.010], [0.034, 0.010, -0.030]), [0.020, 0.008, -0.012]);
    L.grain = mixNum(w, 0.016, 0.022, 0.032);
}

export function renderCityFrame(renderer, scene, camera) {
    if (!renderer || !scene || !camera) return;
    tickAdaptiveResolution();
    if (_postState.csm && _postState.active && !_postState.fallback) {
        _postState.csm.update();
        // Cascade proche à chaque image, les deux autres en alternance : invisible à l'oeil, ~1/3 du coût en moins.
        const n = _postState.frame++, lights = _postState.csm.lights, every = Boolean(window._teaserActive) || n < 4;
        for (let i = 1; i < lights.length; i++) {
            lights[i].shadow.autoUpdate = every;
            if (!every) lights[i].shadow.needsUpdate = (n % 2) === (i % 2);
        }
    }
    if (_postState.active && renderCine(renderer, scene, camera, _postState.look)) return;
    renderer.render(scene, camera);
}

export function disposeCityPostFx() {
    setCityPostFxActive(false);
    try {
        if (_postState.csm) {
            _postState.csm.remove();
            _postState.csm.dispose();
        }
        if (_postState.env) _postState.env.dispose();
        if (_postState.pmrem) _postState.pmrem.dispose();
    } catch (_) {}
    _postState.csm = null;
    _postState.env = null;
    _postState.pmrem = null;
    _postState.initialized = false;
}
