import { registerStateNormalizer } from '../core/state.js';
import {
    buildCityWorld,
    forceStreamTilesAt,
    getCityGroundHeight,
    getCityWeatherState,
    isCityStreamingIdle,
    refreshCityDynamicSigns,
    setCityWeatherOverride,
    toggleCityRain,
    updateCityEnvironment
} from './city-world.js';
import {
    initCityPostFx,
    renderCityFrame,
    setCityPostFxActive,
    updateCityLightingAndPostFx
} from './city-postfx.js';
import {
    cycleCityVehicle,
    getCityPlayerPose,
    initCityLocomotion,
    onEnterCity,
    onExitCity,
    setCityPlayerPosition,
    setCityVehicleMode,
    tickCityLocomotion
} from './city-locomotion.js';
import {
    closeCityGpsModal,
    initCityTriggers,
    openCityGpsModal,
    tickCityTriggers,
    triggerActiveCityLandmark,
    fastTravelToLandmark
} from './city-triggers.js';
import {
    initCityNpcs,
    onNantesManifestApplied,
    syncCityVipNpcs,
    refreshCityBillboards,
    tickCityNpcs
} from './city-npcs.js';

/**
 * Palier 1 — Open-World City Controller & Adapter Bridge.
 */
const _cityState = {
    active: false,
    built: false,
    root: null,
    lastInteriorLoc: 'bedroom',
    postFxPromise: null
};

export function normalizeCityState(targetState) {
    if (!targetState || typeof targetState !== 'object') return targetState;
    if (!targetState.cityPos || typeof targetState.cityPos !== 'object') {
        targetState.cityPos = { x: -24, z: -18, rot: Math.PI * 0.25 };
    }
    if (!targetState.vehicleMode) {
        targetState.vehicleMode = null;
    }
    targetState.vehicleManual = Boolean(targetState.vehicleManual);
    targetState.heatLevel = Math.max(0, Math.min(5, Number(targetState.heatLevel) || 0));
    targetState.heatReasons = Array.isArray(targetState.heatReasons) ? targetState.heatReasons : [];
    if (targetState.activeStreetMission === undefined) {
        targetState.activeStreetMission = null;
    }
    targetState.cityNpcMetDay = (targetState.cityNpcMetDay && typeof targetState.cityNpcMetDay === 'object')
        ? targetState.cityNpcMetDay
        : {};
    return targetState;
}

function ensureCityWorldBuilt() {
    if (_cityState.built && _cityState.root) return _cityState.root;
    if (!globalThis.scene) return null;
    const root = buildCityWorld(globalThis.scene);
    initCityLocomotion(root);
    initCityNpcs(root);
    initCityTriggers();
    _cityState.root = root;
    _cityState.built = true;
    return root;
}

export function getCityRoot() {
    return _cityState.root || null;
}

export async function prepareCityForTeaser() {
    const root = ensureCityWorldBuilt();
    if (!root) return null;
    syncCityVipNpcs();
    refreshCityDynamicSigns();
    refreshCityBillboards();
    if (globalThis.renderer && globalThis.scene && globalThis.camera) {
        if (!_cityState.postFxPromise) {
            _cityState.postFxPromise = initCityPostFx(globalThis.renderer, globalThis.scene, globalThis.camera, root);
        }
        await _cityState.postFxPromise;
    }
    return root;
}

export function enterCityWorld(fromLoc = null) {
    if (typeof window.exitFpsPointerLock === 'function') window.exitFpsPointerLock();
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : null;
    const prev = fromLoc || (window.activeStudioLocation === 'pro_studio' ? 'pro_studio' : 'bedroom');
    if (prev === 'bedroom' || prev === 'pro_studio') {
        _cityState.lastInteriorLoc = prev;
    }

    const root = ensureCityWorldBuilt();
    if (!root) return;

    syncCityVipNpcs();
    refreshCityDynamicSigns();
    refreshCityBillboards();

    const spawnOverride = prev === 'pro_studio'
        ? { x: -20.3, z: -512.0, rot: Math.PI }
        : { x: 680.8, z: 102.0, rot: Math.PI };

    document.body.classList.add('city-active');
    const hud = document.getElementById('city-hud');
    if (hud) hud.classList.remove('hidden');

    if (typeof window.applyStudioLocation === 'function') {
        window.applyStudioLocation('city');
    }
    onEnterCity(spawnOverride);
    if (globalThis.camera) {
        globalThis.camera.near = 0.25;
        globalThis.camera.far = 1600;
        globalThis.camera.updateProjectionMatrix();
    }
    if (window.skyDomeMesh) window.skyDomeMesh.scale.setScalar(9.5);
    if (globalThis.renderer && globalThis.scene && globalThis.camera) {
        if (!_cityState.postFxPromise) {
            _cityState.postFxPromise = initCityPostFx(globalThis.renderer, globalThis.scene, globalThis.camera, root);
        }
        setCityPostFxActive(true);
        _cityState.postFxPromise.then(() => {
            if (_cityState.active) {
                setCityPostFxActive(true);
                updateCityLightingAndPostFx(getCityWeatherState(), globalThis.scene, globalThis.camera);
            }
        });
    }
    if (typeof globalThis.playBleep === 'function') globalThis.playBleep();
    if (typeof globalThis.showToast === 'function' && st) {
        const veh = st.vehicleMode || 'scooter';
        globalThis.showToast(`🌆 Sortie en ville (${veh.toUpperCase()}) · [G] pour rentrer au Studio`, 'info');
    }
}

export function exitCityToInterior(targetLoc = null) {
    const resolved = targetLoc || _cityState.lastInteriorLoc || 'bedroom';
    closeCityGpsModal();
    onExitCity();
    setCityPostFxActive(false);

    document.body.classList.remove('city-active', 'city-modal-open');
    const hud = document.getElementById('city-hud');
    if (hud) hud.classList.add('hidden');

    // Restore sky dome origin, indoor fog & base FPS camera before indoor switch
    if (window.skyDomeMesh) window.skyDomeMesh.position.set(0, 0, 0);
    if (globalThis.scene) {
        globalThis.scene.fog = new THREE.FogExp2('#162033', 0.008);
    }
    if (globalThis.camera && typeof window.getBaseFpsFov === 'function') {
        globalThis.camera.fov = window.getBaseFpsFov();
        globalThis.camera.near = 0.08;
        globalThis.camera.far = 280;
        globalThis.camera.updateProjectionMatrix();
    }
    if (window.skyDomeMesh) window.skyDomeMesh.scale.setScalar(1);

    if (typeof window.applyStudioLocation === 'function') {
        window.applyStudioLocation(resolved);
    }
    if (globalThis.currentRoomAvatar) {
        if (resolved === 'pro_studio') {
            globalThis.currentRoomAvatar.position.set(-0.9, -1.0, 0.1);
            if (window.fps) { window.fps.yaw = -1.52; window.fps.pitch = -0.02; }
        } else {
            globalThis.currentRoomAvatar.position.set(0.2, -1.0, 2.4);
            if (window.fps) { window.fps.yaw = 0.42; window.fps.pitch = -0.04; }
        }
    }
    if (typeof globalThis.saveGame === 'function') globalThis.saveGame();
}

export function dispatchCityLocation(loc) {
    const enteringCity = (loc === 'city');
    _cityState.active = enteringCity;
    if (enteringCity) {
        const root = ensureCityWorldBuilt();
        if (root) root.visible = true;
        setCityPostFxActive(true);
    } else {
        setCityPostFxActive(false);
        if (_cityState.root) _cityState.root.visible = false;
        document.body.classList.remove('city-active', 'city-modal-open');
        const hud = document.getElementById('city-hud');
        if (hud) hud.classList.add('hidden');
    }
}

export function tickCity(tSec) {
    if (!_cityState.active || !_cityState.built) return;
    const pose = tickCityLocomotion(tSec);
    updateCityEnvironment(tSec, pose);
    updateCityLightingAndPostFx(getCityWeatherState(), globalThis.scene, globalThis.camera);
    tickCityNpcs(tSec, pose);
    tickCityTriggers(pose);
}

export const NANTES_POV_CHECKPOINTS = [
    { id: '01_place_royale', label: 'Place du Trône & Fontaine', cam: [-78.0, -196.0], look: [-54.0, -201.0], lookYOff: 5.5 },
    { id: '01b_place_commerce', label: 'Place du Mix & Bourse', cam: [14.0, -68.0], look: [-60.0, -35.0], lookYOff: 7.0 },
    { id: '02_graslin_pommeraye', label: 'Opéra Basslin & Pommerey', cam: [-356.0, -72.9], look: [-360.3, -128.8], lookYOff: 8.5 },
    { id: '02b_pommeraye', label: 'Galerie Pommerey', cam: [-186.0, -132.0], look: [-157.0, -118.0], lookYOff: 7.5 },
    { id: '03_cours_50_otages', label: 'Cours des 50-BPM', cam: [109.7, -390.9], look: [87.2, -525.7], lookYOff: 7.0 },
    { id: '04_bouffay', label: 'Quartier Buffay', cam: [356.2, -220.0], look: [312.3, -223.5], lookYOff: 5.5 },
    { id: '05_cathedrale', label: 'Cathédrale Saint-Paul', cam: [500.9, -602.0], look: [576.5, -597.6], lookYOff: 22.0 },
    { id: '06_chateau_ducs', label: 'Fort des Ducs & Esplanade du Miroir', cam: [546.0, -330.0], look: [612.0, -360.0], lookYOff: 10.0 },
    { id: '07_quai_fosse', label: 'Quai de la Basse & Loyre', cam: [-488.0, 288.0], look: [-300.0, 345.0], lookYOff: 7.5 },
    { id: '07b_feydeau', label: 'Île Fade-Out', cam: [151.5, 67.7], look: [276.8, -3.0], lookYOff: 8.0 },
    { id: '08_ile_nantes_machines', label: 'Les Grandes Nefs & Le Colosse de Bois', cam: [-495.9, 642.2], look: [-566.5, 682.6], lookYOff: 6.5 },
    { id: '09_tour_bretagne', label: "Tour 44 & L'Erde", cam: [59.0, -694.3], look: [-17.3, -554.0], lookYOff: 28.0 },
    { id: '10_olivettes_jardin', label: "Les Oliv'Beats & Jardin des Samples", cam: [686.0, 105.0], look: [625.0, 52.0], lookYOff: 7.0 },
    { id: '10b_jardin_plantes', label: 'Jardin des Samples', cam: [1135.0, -700.0], look: [1205.0, -685.0], lookYOff: 6.5 }
];

window._nantesPovCheckpoints = NANTES_POV_CHECKPOINTS;

async function runScriptedNantesCapture(tag) {
    window._nantesCaptureActive = true;
    const hideSelectors = ['#city-hud', '#top-bar', '#city-interact-banner', '#toast-container', '#city-gps-modal', '#audio-settings-gear'];
    hideSelectors.forEach(sel => {
        const el = document.querySelector(sel);
        if (el) el.style.visibility = 'hidden';
    });

    if (_cityState.postFxPromise) {
        try { await _cityState.postFxPromise; } catch (_) {}
    }

    const moods = [
        { name: 'matin', hour: 9.5, rain: 0.0 },
        { name: 'soir', hour: 18.5, rain: 0.0 },
        { name: 'nuit', hour: 22.5, rain: 0.0 },
        { name: 'pluie', hour: 18.5, rain: 1.0 }
    ];

    const waitFrames = (n = 3) => new Promise(resolve => {
        let left = n;
        const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
    });

    const waitStreaming = async () => {
        const deadline = performance.now() + 9000;
        while (!isCityStreamingIdle() && performance.now() < deadline) {
            await new Promise(r => setTimeout(r, 80));
        }
        await waitFrames(4);
    };

    const captureFramePng = () => new Promise((resolve, reject) => {
        window._pendingShotCallback = (dataUrl, err) => {
            if (err || !dataUrl) return reject(err || new Error('Empty shot'));
            resolve(dataUrl);
        };
    });

    const captured = [];
    const rigObj = globalThis.scene ? globalThis.scene.getObjectByName('CityPlayerRig') : null;
    if (rigObj) rigObj.visible = false;
    try {
        if (globalThis.camera) {
            globalThis.camera.fov = 60;
            globalThis.camera.near = 0.25;
            globalThis.camera.far = 1600;
            globalThis.camera.updateProjectionMatrix();
        }
        if (window.skyDomeMesh) window.skyDomeMesh.scale.setScalar(9.5);

        for (const cp of NANTES_POV_CHECKPOINTS) {
            const cx = cp.cam[0], cz = cp.cam[1];
            const tx = cp.look[0], tz = cp.look[1];
            setCityPlayerPosition(cx, cz, Math.atan2(tx - cx, tz - cz));
            forceStreamTilesAt(cx, cz);
            await waitStreaming();

            const eyeY = getCityGroundHeight(cx, cz) + 1.72;
            const lookY = getCityGroundHeight(tx, tz) + (cp.lookYOff || 6.0);
            if (globalThis.camera) {
                globalThis.camera.position.set(cx, eyeY, cz);
                globalThis.camera.lookAt(tx, lookY, tz);
            }

            for (const mood of moods) {
                setCityWeatherOverride({ hour: mood.hour, rain: mood.rain });
                if (typeof globalThis.state === 'object' && globalThis.state) {
                    globalThis.state.timeMins = Math.round(mood.hour * 60);
                }
                updateCityEnvironment(performance.now() * 0.001, { x: cx, z: cz, yaw: Math.atan2(tx - cx, tz - cz) });
                updateCityLightingAndPostFx(getCityWeatherState(), globalThis.scene, globalThis.camera);
                await waitFrames(3);
                const dataUrl = await captureFramePng();
                const binStr = atob(dataUrl.split(',')[1]);
                const bytes = new Uint8Array(binStr.length);
                for (let bi = 0; bi < binStr.length; bi++) bytes[bi] = binStr.charCodeAt(bi);
                const relName = `${tag}/${cp.id}_${mood.name}.png`;
                await fetch(`/__save_shot?name=${encodeURIComponent(relName)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'image/png' },
                    body: bytes
                });
                captured.push(relName);
            }
        }
    } finally {
        if (rigObj) rigObj.visible = true;
        setCityWeatherOverride(null);
        window._nantesCaptureActive = false;
        hideSelectors.forEach(sel => {
            const el = document.querySelector(sel);
            if (el) el.style.visibility = '';
        });
        document.body.dataset.nantesCaptureDone = JSON.stringify({ tag, count: captured.length, files: captured });
    }
}

export function initCityBridge() {
    registerStateNormalizer(normalizeCityState);
    if (typeof globalThis.state === 'object' && globalThis.state) {
        normalizeCityState(globalThis.state);
    }
    window._cityBridge = {
        dispatchLocation: dispatchCityLocation,
        refreshDynamicSigns: refreshCityDynamicSigns
    };
    window._refreshCityBillboards = refreshCityBillboards;
    window._onNantesManifestReady = (manifest) => {
        onNantesManifestApplied(manifest);
    };
    window._cityTick = tickCity;
    window._cityRenderFrame = (renderer, scene, camera) => {
        if (typeof window._cityCustomPostRender === 'function') {
            window._cityCustomPostRender(renderer, scene, camera);
        } else {
            renderCityFrame(renderer, scene, camera);
        }
        if (window._pendingShotCallback) {
            const cb = window._pendingShotCallback;
            window._pendingShotCallback = null;
            try {
                cb(renderer.domElement.toDataURL('image/png'));
            } catch (e) {
                cb(null, e);
            }
        }
    };
    window._getCityPose = getCityPlayerPose;

    window.addEventListener('keydown', (e) => {
        if (window.activeStudioLocation === 'city' && !document.body.classList.contains('os-active')) {
            if (e.key && e.key.toLowerCase() === 'p' && !e.repeat) {
                const on = toggleCityRain();
                if (typeof globalThis.showToast === 'function') {
                    globalThis.showToast(on ? '🌧️ Averse sur Bounce City' : '⛅ Éclaircie sur Bounce City', 'info');
                }
            }
        }
    });

    const params = new URLSearchParams(window.location.search);
    const captureTag = params.get('nantesCapture');
    if (captureTag) {
        const bootTimer = setInterval(() => {
            const devBtn = document.querySelector('[data-dev-preset="DEV_STUDIO"]');
            const loginBtn = document.getElementById('btn-login');
            const loginScreen = document.getElementById('login-screen');
            if (loginScreen && loginScreen.style.display !== 'none') {
                if (devBtn) devBtn.click();
                if (loginBtn) loginBtn.click();
                return;
            }
            if (globalThis.scene && typeof window.applyStudioLocation === 'function') {
                clearInterval(bootTimer);
                enterCityWorld('pro_studio');
                runScriptedNantesCapture(captureTag);
            }
        }, 250);
    }
}

Object.assign(globalThis, {
    normalizeCityState,
    dispatchCityLocation,
    initCityBridge,
    enterCityWorld,
    exitCityToInterior,
    setCityVehicleMode,
    cycleCityVehicle,
    triggerActiveCityLandmark,
    openCityGpsModal,
    closeCityGpsModal,
    fastTravelToLandmark,
    refreshCityDynamicSigns
});
