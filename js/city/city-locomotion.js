import { THREE } from '../core/libs.js';
import { CITY_BOUNDS, getCityColliders, getCityGroundHeight, getCityWeatherState, isPointInWater } from './city-world.js';
import { makeBeamMaterial } from '../core/cine-pipeline.js';
import { applyShake, emit, shake, tickJuice, tickParticles } from '../core/juice.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';
import { buildCarBody, buildCarGlass, buildCarRoof, buildWheel } from './car-geometry.js';
import { liftAboveTram, pushOutOfTrams } from './tram.js';
import { pushOutOfParked } from './vehicles.js';
import { getRenderDpr } from '../core/quality.js';
import { constrainToBridgeDeck } from './nantes-monuments.js';

export const VEHICLE_ORDER = ['foot', 'scooter', 'bike', 'car'];

export const VEHICLE_SPECS = {
    foot: {
        id: 'foot',
        icon: '🚶',
        label: 'À pied',
        maxSpeed: 8.2,
        accel: 30,
        drag: 10,
        turnSpeed: 3.6,
        boostMult: 1.45,
        camDist: 4.8,
        camHeight: 2.3,
        fov: 62,
        radius: 0.55
    },
    scooter: {
        id: 'scooter',
        icon: '🛴',
        label: 'Trottinette',
        maxSpeed: 16.5,
        accel: 26,
        drag: 6,
        turnSpeed: 3.1,
        boostMult: 1.28,
        camDist: 5.6,
        camHeight: 2.55,
        fov: 65,
        radius: 0.65
    },
    bike: {
        id: 'bike',
        icon: '🚲',
        label: 'Vélo BMX',
        maxSpeed: 24.0,
        accel: 24,
        drag: 5,
        turnSpeed: 2.8,
        boostMult: 1.28,
        camDist: 6.4,
        camHeight: 2.85,
        fov: 68,
        radius: 0.78
    },
    car: {
        id: 'car',
        icon: '🏎️',
        label: 'Coupé 42e',
        maxSpeed: 38.0,
        accel: 28,
        drag: 4.2,
        turnSpeed: 2.35,
        boostMult: 1.32,
        camDist: 8.6,
        camHeight: 3.55,
        fov: 72,
        radius: 1.05
    }
};

let _playerGroup = null;
let _avatarHolder = null;
let _avatarMesh = null;
let _avatarSignature = '';
const _rigs = { scooter: null, bike: null, car: null };
const _spinWheels = [];
let _carBrakeMat = null;
let _headlightPoint = null;
let _headlightConeMat = null;

const _pose = {
    x: 0,
    y: 0,
    z: 14,
    yaw: Math.PI / 2,
    speed: 0,
    vehicle: 'foot'
};

const _keys = { fwd: false, back: false, left: false, right: false, boost: false };
let _touchJoy = { active: false, ptrId: null, x: 0, y: 0, cx: 0, cy: 0 };
let _touchThrottle = false;
let _camOrbitYaw = 0;
let _dragOrbitPtr = null;
let _dragLastX = 0;
let _lastFrameMs = 0;
let _carHeadMat = null;
const _feel = { slip: 0, roll: 0, pitch: 0, lean: 0, prevSpeed: 0, blocked: false, acc: 0 };
let _listenersBound = false;

export function clearCityKeys() {
    _keys.fwd = false;
    _keys.back = false;
    _keys.left = false;
    _keys.right = false;
    _keys.boost = false;
    _touchThrottle = false;
    _touchJoy.active = false;
    _touchJoy.ptrId = null;
    _touchJoy.x = 0;
    _touchJoy.y = 0;
    const knob = document.getElementById('city-touch-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
    const boostBtn = document.getElementById('city-btn-boost');
    if (boostBtn) boostBtn.classList.remove('is-down');
}

export function isCityInputActive() {
    if (window.activeStudioLocation !== 'city') return false;
    const pcUi = document.getElementById('pc-ui-layer');
    const loginUi = document.getElementById('login-screen');
    const gpsModal = document.getElementById('city-gps-modal');
    const sampleDigger = document.getElementById('sample-digger-window');
    const showcase = document.getElementById('showcase-overlay');
    const ceremony = document.getElementById('ceremony-overlay');
    const randEvt = document.getElementById('random-event-overlay');
    if (document.body.classList.contains('os-active')) return false;
    if (loginUi && loginUi.style.display !== 'none') return false;
    if (pcUi && pcUi.style.display === 'flex') return false;
    if (gpsModal && !gpsModal.classList.contains('hidden')) return false;
    if (sampleDigger && sampleDigger.style.display && sampleDigger.style.display !== 'none') return false;
    if (showcase && !showcase.classList.contains('hidden')) return false;
    if (ceremony && !ceremony.classList.contains('hidden')) return false;
    if (randEvt && !randEvt.classList.contains('hidden')) return false;
    if (typeof globalThis.state === 'object' && globalThis.state && globalThis.state.isEventActive) return false;
    return true;
}

export function getUnlockedVehicles() {
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    const roomTier = Number(st.roomTier) || 1;
    const lvlInfo = (typeof globalThis.calculateLevelData === 'function') ? globalThis.calculateLevelData(true) : { level: 1 };
    const lvl = Number(lvlInfo && lvlInfo.level) || 1;
    const pro = Boolean(st.studioUnlocked);
    return {
        foot: true,
        scooter: true,
        bike: roomTier >= 2 || lvl >= 38 || pro,
        car: roomTier >= 3 || lvl >= 72 || pro
    };
}

function getBestUnlockedVehicle() {
    const u = getUnlockedVehicles();
    if (u.car) return 'car';
    if (u.bike) return 'bike';
    if (u.scooter) return 'scooter';
    return 'foot';
}

function buildVehicleRigs(root) {
    const darkMetal = new THREE.MeshStandardMaterial({ color: '#161b26', roughness: 0.3, metalness: 0.85 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.15, metalness: 0.95 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#090b10', roughness: 0.85 });
    const neonCyan = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    const neonGold = new THREE.MeshBasicMaterial({ color: '#fbbf24' });

    // 1. SCOOTER RIG (Trottinette électrique)
    const sc = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.96), darkMetal);
    deck.position.set(0, 0.14, 0);
    const scUnder = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.82), neonCyan);
    scUnder.position.set(0, 0.105, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.95, 8), darkMetal);
    stem.position.set(0, 0.62, 0.36);
    stem.rotation.x = -0.14;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48, 8), chromeMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 1.07, 0.29);
    const wGeoSc = new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12);
    wGeoSc.rotateZ(Math.PI / 2);
    const wScF = new THREE.Mesh(wGeoSc, tireMat); wScF.position.set(0, 0.11, 0.43);
    const wScB = new THREE.Mesh(wGeoSc, tireMat); wScB.position.set(0, 0.11, -0.43);
    _spinWheels.push(wScF, wScB);
    sc.add(deck, scUnder, stem, bar, wScF, wScB);
    sc.visible = false;
    root.add(sc);
    _rigs.scooter = sc;

    // 2. BIKE RIG (BMX / Fixie)
    const bk = new THREE.Group();
    const wGeoBk = new THREE.TorusGeometry(0.32, 0.045, 8, 18);
    wGeoBk.rotateY(Math.PI / 2);
    const wBkF = new THREE.Mesh(wGeoBk, tireMat); wBkF.position.set(0, 0.34, 0.62);
    const wBkB = new THREE.Mesh(wGeoBk, tireMat); wBkB.position.set(0, 0.34, -0.62);
    _spinWheels.push(wBkF, wBkB);
    const bkFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.15), neonGold);
    bkFrame.position.set(0, 0.56, 0);
    const bkPost = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 8), darkMetal);
    bkPost.position.set(0, 0.68, 0.48);
    bkPost.rotation.x = -0.22;
    const bkBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.58, 8), chromeMat);
    bkBar.rotation.z = Math.PI / 2;
    bkBar.position.set(0, 1.0, 0.39);
    bk.add(wBkF, wBkB, bkFrame, bkPost, bkBar);
    bk.visible = false;
    root.add(bk);
    _rigs.bike = bk;

    // 3. SUPERCAR COUPE 42E RIG
    const car = new THREE.Group();
    const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#141a2b', roughness: 0.34, metalness: 0.7, clearcoat: 1, clearcoatRoughness: 0.06 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0b172a', roughness: 0.08, metalness: 0.65, transparent: true, opacity: 0.82 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.4, metalness: 0.45 });
    [bodyMat, glassMat, wheelMat].forEach((m) => setupMaterialForCsm(m));
    const chassis = new THREE.Mesh(buildCarBody('coupe'), bodyMat);
    const cabin = new THREE.Mesh(buildCarGlass('coupe'), glassMat);
    const roof = new THREE.Mesh(buildCarRoof('coupe'), bodyMat);
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.06, 0.34), bodyMat);
    spoiler.position.set(0, 1.02, -1.98);
    const spoilerLegs = [-0.62, 0.62].map((x) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.16), bodyMat); l.position.set(x, 0.92, -1.95); return l; });
    const underNeon = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.03, 1.7), neonGold);
    underNeon.position.set(0, 0.15, 0);

    // Headlights (+Z front) & Brake lights (-Z rear)
    const headMat = _carHeadMat = new THREE.MeshBasicMaterial({ color: '#f0f9ff' });
    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.10, 0.06), headMat); hlL.position.set(-0.60, 0.52, 1.99); hlL.rotation.y = -0.35;
    const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.10, 0.06), headMat); hlR.position.set(0.60, 0.52, 1.99); hlR.rotation.y = 0.35;
    _carBrakeMat = new THREE.MeshBasicMaterial({ color: '#e11d48' });
    const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.06), _carBrakeMat); tlL.position.set(-0.54, 0.68, -2.13);
    const tlR = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.06), _carBrakeMat); tlR.position.set(0.54, 0.68, -2.13);

    const wCarGeo = buildWheel(0.34, 0.26, 7);
    [[-0.84, 0.34, 1.34], [0.84, 0.34, 1.34], [-0.86, 0.34, -1.34], [0.86, 0.34, -1.34]].forEach(([wx, wy, wz]) => {
        const w = new THREE.Mesh(wCarGeo, wheelMat);
        w.position.set(wx, wy, wz);
        _spinWheels.push(w);
        car.add(w);
    });
    [chassis, cabin, roof, spoiler].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    car.add(chassis, cabin, roof, spoiler, ...spoilerLegs, underNeon, hlL, hlR, tlL, tlR);

    // Dynamic vehicle headlights & additive road projection cone (+Z forward)
    _headlightConeMat = makeBeamMaterial('#fff0c4', 0);
    const beamGeo = new THREE.ConeGeometry(1.45, 13.0, 24, 1, true);
    beamGeo.translate(0, -6.5, 0);
    beamGeo.rotateX(-Math.PI * 0.485);
    const beamL = new THREE.Mesh(beamGeo, _headlightConeMat);
    beamL.position.set(-0.68, 0.52, 2.08);
    const beamR = new THREE.Mesh(beamGeo, _headlightConeMat);
    beamR.position.set(0.68, 0.52, 2.08);
    car.add(beamL, beamR);

    car.visible = false;
    root.add(car);
    _rigs.car = car;

    _headlightPoint = new THREE.PointLight('#fff4d2', 0, 28, 1.6);
    _headlightPoint.position.set(0, 0.85, 4.2);
    root.add(_headlightPoint);
}

function syncCityAvatarAppearance() {
    if (!_avatarHolder || typeof globalThis.createAvatarGroup !== 'function') return;
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    const tier = Math.max(1, Number(st.avatarTier) || Number(st.roomTier) || 1);
    const variant = Number(st.avatarVariant) || 0;
    const styleIdx = (typeof globalThis.getModelIndexForTier === 'function')
        ? globalThis.getModelIndexForTier(tier)
        : (Number(st.activeCharacter) || 2);
    const sig = `${styleIdx}:${tier}:${variant}:${globalThis.getAvatarGender ? globalThis.getAvatarGender(tier) : ''}`;
    if (_avatarSignature === sig && _avatarMesh) return;

    if (_avatarMesh) _avatarHolder.remove(_avatarMesh);
    _avatarMesh = globalThis.createAvatarGroup(styleIdx, tier, variant);
    const hero = _avatarMesh.userData.hero;
    if (hero) { _avatarMesh.scale.setScalar(hero.realScale); _avatarMesh.traverse((o) => { if (o.isMesh) setupMaterialForCsm(o.material); }); }
    _avatarHolder.add(_avatarMesh);
    _avatarSignature = sig;
}

function updateMountedRigVisibility() {
    const m = _pose.vehicle;
    if (_rigs.scooter) _rigs.scooter.visible = (m === 'scooter');
    if (_rigs.bike) _rigs.bike.visible = (m === 'bike');
    if (_rigs.car) _rigs.car.visible = (m === 'car');
    if (_avatarHolder) {
        _avatarHolder.visible = m !== 'car'; // vitres teintées : sinon la tête traverse le toit
        if (m === 'car') _avatarHolder.position.set(0, -0.05, -0.15);
        else if (m === 'bike') _avatarHolder.position.set(0, _avatarMesh?.userData.hero ? 0.42 : 0.24, _avatarMesh?.userData.hero ? -0.22 : -0.04);
        else if (m === 'scooter') _avatarHolder.position.set(0, 0.16, -0.06);
        else _avatarHolder.position.set(0, 0, 0);
    }
}

export function setCityVehicleMode(mode, silent = false) {
    const unlocked = getUnlockedVehicles();
    if (!unlocked[mode]) {
        if (!silent && typeof globalThis.showToast === 'function') {
            const req = mode === 'car' ? 'Palier 3 / Niv. 72 requis' : 'Palier 2 / Niv. 38 requis';
            globalThis.showToast(`🔒 ${VEHICLE_SPECS[mode].label} verrouillé (${req}).`, 'warning');
        }
        return false;
    }
    _pose.vehicle = mode;
    if (typeof globalThis.state === 'object' && globalThis.state) {
        globalThis.state.vehicleMode = mode;
        if (!silent) globalThis.state.vehicleManual = true;
    }
    updateMountedRigVisibility();
    if (!silent && typeof globalThis.playBleep === 'function') globalThis.playBleep();
    return true;
}

export function cycleCityVehicle() {
    const unlocked = getUnlockedVehicles();
    const list = VEHICLE_ORDER.filter(v => unlocked[v]);
    const idx = Math.max(0, list.indexOf(_pose.vehicle));
    const next = list[(idx + 1) % list.length];
    setCityVehicleMode(next, false);
}

function pointInFlatPolyXZ(px, pz, p) {
    let inside = false;
    const n = p.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        const xi = p[i], zi = p[i + 1];
        const xj = p[j], zj = p[j + 1];
        if (((zi > pz) !== (zj > pz)) && (px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi)) {
            inside = !inside;
        }
    }
    return inside;
}

function closestPointOnFlatPoly(px, pz, p) {
    let bestD2 = Infinity;
    let bestX = px;
    let bestZ = pz;
    const n = p.length;
    for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n;
        const ax = p[i], az = p[i + 1];
        const bx = p[j], bz = p[j + 1];
        const vx = bx - ax, vz = bz - az;
        const len2 = vx * vx + vz * vz;
        const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / len2)) : 0;
        const qx = ax + vx * t, qz = az + vz * t;
        const d2 = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
        if (d2 < bestD2) {
            bestD2 = d2;
            bestX = qx;
            bestZ = qz;
        }
    }
    return { qx: bestX, qz: bestZ, d2: bestD2 };
}

let _camClear = 1;
/** Part du segment joueur -> caméra libre de tout mur (1 = dégagé) : la caméra n'entre plus dans les immeubles. */
function clearSight(px, pz, cx, cz) {
    let best = 1; const dx = cx - px, dz = cz - pz, x0 = Math.min(px, cx), x1 = Math.max(px, cx), z0 = Math.min(pz, cz), z1 = Math.max(pz, cz);
    for (const c of getCityColliders()) {
        if (x1 < c.minX || x0 > c.maxX || z1 < c.minZ || z0 > c.maxZ) continue;
        const P = Array.isArray(c.p) && c.p.length >= 6 ? c.p : [c.minX, c.minZ, c.maxX, c.minZ, c.maxX, c.maxZ, c.minX, c.maxZ];
        for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
            const ex = P[i] - P[j], ez = P[i + 1] - P[j + 1], D = dx * ez - dz * ex; if (Math.abs(D) < 1e-9) continue;
            const wx = P[j] - px, wz = P[j + 1] - pz, t = (wx * ez - wz * ex) / D, u = (wx * dz - wz * dx) / D; if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
        }
    }
    return best;
}

function resolveColliders(nx, nz, radius, prevX = nx, prevZ = nz) {
    let x = Math.max(CITY_BOUNDS.minX, Math.min(CITY_BOUNDS.maxX, nx));
    let z = Math.max(CITY_BOUNDS.minZ, Math.min(CITY_BOUNDS.maxZ, nz));
    const cols = getCityColliders();
    const r2 = radius * radius;

    for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < cols.length; i++) {
            const c = cols[i];
            if (!(x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ)) continue;

            if (Array.isArray(c.p) && c.p.length >= 6) {
                const inside = pointInFlatPolyXZ(x, z, c.p);
                const { qx, qz, d2 } = closestPointOnFlatPoly(x, z, c.p);
                if (!inside && d2 >= r2) continue;

                const d = Math.sqrt(d2);
                if (inside) {
                    if (d > 1e-4) {
                        x = qx + ((qx - x) / d) * radius;
                        z = qz + ((qz - z) / d) * radius;
                    } else {
                        const penLeft = (x + radius) - c.minX;
                        const penRight = c.maxX - (x - radius);
                        const penTop = (z + radius) - c.minZ;
                        const penBot = c.maxZ - (z - radius);
                        const minPen = Math.min(penLeft, penRight, penTop, penBot);
                        if (minPen === penLeft) x = c.minX - radius;
                        else if (minPen === penRight) x = c.maxX + radius;
                        else if (minPen === penTop) z = c.minZ - radius;
                        else z = c.maxZ + radius;
                    }
                } else if (d > 1e-4) {
                    x = qx + ((x - qx) / d) * radius;
                    z = qz + ((z - qz) / d) * radius;
                }
            } else {
                const penLeft = (x + radius) - c.minX;
                const penRight = c.maxX - (x - radius);
                const penTop = (z + radius) - c.minZ;
                const penBot = c.maxZ - (z - radius);
                const minPen = Math.min(penLeft, penRight, penTop, penBot);
                if (minPen === penLeft) x = c.minX - radius;
                else if (minPen === penRight) x = c.maxX + radius;
                else if (minPen === penTop) z = c.minZ - radius;
                else z = c.maxZ + radius;
            }
        }
    }

    const brClamped = constrainToBridgeDeck(x, z, radius);
    x = brClamped.x;
    z = brClamped.z;

    const parked = pushOutOfParked(x, z, radius * 0.8);
    if (parked) { x = parked.x; z = parked.z; }
    const tram = pushOutOfTrams(x, z, radius * 0.9);
    if (tram) { x = tram.x; z = tram.z; }

    if (isPointInWater(x, z)) {
        if (!isPointInWater(x, prevZ)) {
            z = prevZ;
        } else if (!isPointInWater(prevX, z)) {
            x = prevX;
        } else {
            x = prevX;
            z = prevZ;
        }
        if (Math.abs(_pose.speed) > 4) _pose.speed *= 0.65;
    }

    return { x, z };
}

function bindCityControlsOnce() {
    if (_listenersBound) return;
    _listenersBound = true;

    window.addEventListener('keydown', (e) => {
        if (!isCityInputActive()) return;
        const k = e.key.toLowerCase();
        if (k === 'w' || k === 'z' || e.key === 'ArrowUp') { _keys.fwd = true; e.preventDefault(); }
        else if (k === 's' || e.key === 'ArrowDown') { _keys.back = true; e.preventDefault(); }
        else if (k === 'a' || k === 'q' || e.key === 'ArrowLeft') { _keys.left = true; e.preventDefault(); }
        else if (k === 'd' || e.key === 'ArrowRight') { _keys.right = true; e.preventDefault(); }
        else if (e.code === 'Space') { _keys.boost = true; e.preventDefault(); }
        else if (k === 'v') { e.preventDefault(); cycleCityVehicle(); }
    });

    window.addEventListener('keyup', (e) => {
        const k = e.key.toLowerCase();
        if (k === 'w' || k === 'z' || e.key === 'ArrowUp') _keys.fwd = false;
        else if (k === 's' || e.key === 'ArrowDown') _keys.back = false;
        else if (k === 'a' || k === 'q' || e.key === 'ArrowLeft') _keys.left = false;
        else if (k === 'd' || e.key === 'ArrowRight') _keys.right = false;
        else if (e.code === 'Space') _keys.boost = false;
    });

    window.addEventListener('blur', clearCityKeys);

    // Optional camera orbit drag on canvas while driving
    const dom = globalThis.renderer ? globalThis.renderer.domElement : null;
    if (dom) {
        dom.addEventListener('pointerdown', (e) => {
            if (!isCityInputActive() || e.pointerType === 'touch') return;
            _dragOrbitPtr = e.pointerId;
            _dragLastX = e.clientX;
        });
        window.addEventListener('pointermove', (e) => {
            if (_dragOrbitPtr === e.pointerId && isCityInputActive()) {
                const dx = e.clientX - _dragLastX;
                _dragLastX = e.clientX;
                _camOrbitYaw = Math.max(-1.6, Math.min(1.6, _camOrbitYaw - dx * 0.005));
            }
        });
        window.addEventListener('pointerup', (e) => {
            if (_dragOrbitPtr === e.pointerId) _dragOrbitPtr = null;
        });
    }

    // Mobile Touch Joystick & Buttons
    const joy = document.getElementById('city-touch-joy');
    const knob = document.getElementById('city-touch-knob');
    if (joy) {
        joy.addEventListener('pointerdown', (e) => {
            if (!isCityInputActive()) return;
            const rect = joy.getBoundingClientRect();
            _touchJoy.active = true;
            _touchJoy.ptrId = e.pointerId;
            _touchJoy.cx = rect.left + rect.width / 2;
            _touchJoy.cy = rect.top + rect.height / 2;
            e.preventDefault();
        });
        window.addEventListener('pointermove', (e) => {
            if (!_touchJoy.active || e.pointerId !== _touchJoy.ptrId) return;
            const maxR = 38;
            let dx = e.clientX - _touchJoy.cx;
            let dy = e.clientY - _touchJoy.cy;
            const dist = Math.hypot(dx, dy);
            if (dist > maxR) {
                dx = (dx / dist) * maxR;
                dy = (dy / dist) * maxR;
            }
            _touchJoy.x = dx / maxR;
            _touchJoy.y = dy / maxR;
            if (knob) knob.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
        });
        const stopJoy = (e) => {
            if (_touchJoy.active && (e.pointerId === undefined || e.pointerId === _touchJoy.ptrId)) {
                _touchJoy.active = false;
                _touchJoy.ptrId = null;
                _touchJoy.x = 0;
                _touchJoy.y = 0;
                if (knob) knob.style.transform = 'translate(0, 0)';
            }
        };
        window.addEventListener('pointerup', stopJoy);
        window.addEventListener('pointercancel', stopJoy);
    }

    const boostBtn = document.getElementById('city-btn-boost');
    if (boostBtn) {
        boostBtn.addEventListener('pointerdown', (e) => {
            if (!isCityInputActive()) return;
            _touchThrottle = true;
            _keys.boost = true;
            boostBtn.classList.add('is-down');
            e.preventDefault();
        });
        const stopBoost = () => {
            _touchThrottle = false;
            _keys.boost = false;
            boostBtn.classList.remove('is-down');
        };
        window.addEventListener('pointerup', stopBoost);
        window.addEventListener('pointercancel', stopBoost);
    }
}

export function initCityLocomotion(cityRootGroup) {
    if (_playerGroup) return;
    window.addEventListener('avatar-models-changed', () => { _avatarSignature = ''; if (window.activeStudioLocation === 'city') syncCityAvatarAppearance(); });
    _playerGroup = new THREE.Group();
    _playerGroup.name = 'CityPlayerRig';
    _avatarHolder = new THREE.Group();
    _playerGroup.add(_avatarHolder);
    buildVehicleRigs(_playerGroup);
    cityRootGroup.add(_playerGroup);
    bindCityControlsOnce();
}

export function setCityPlayerPosition(x, z, yaw = Math.PI / 2) {
    const safe = resolveColliders(x, z, VEHICLE_SPECS[_pose.vehicle]?.radius || 0.8);
    _pose.x = safe.x;
    _pose.z = safe.z;
    _pose.y = getCityGroundHeight(_pose.x, _pose.z);
    _pose.yaw = yaw;
    _pose.speed = 0;
    if (_playerGroup) {
        _playerGroup.position.set(_pose.x, _pose.y, _pose.z);
        _playerGroup.rotation.y = _pose.yaw;
    }
    if (typeof globalThis.state === 'object' && globalThis.state) {
        globalThis.state.cityPos = { x: _pose.x, z: _pose.z, rot: _pose.yaw };
    }
}

export function onEnterCity(spawnPos = null) {
    syncCityAvatarAppearance();
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    const unlocked = getUnlockedVehicles();
    const desired = (st.vehicleManual && st.vehicleMode && unlocked[st.vehicleMode]) ? st.vehicleMode : getBestUnlockedVehicle();
    setCityVehicleMode(desired, true);

    const sx = spawnPos ? spawnPos.x : ((st.cityPos && typeof st.cityPos.x === 'number') ? st.cityPos.x : 0);
    const sz = spawnPos ? spawnPos.z : ((st.cityPos && typeof st.cityPos.z === 'number') ? st.cityPos.z : 14);
    const sy = (spawnPos && typeof spawnPos.rot === 'number') ? spawnPos.rot : ((st.cityPos && typeof st.cityPos.rot === 'number') ? st.cityPos.rot : Math.PI / 2);
    setCityPlayerPosition(sx, sz, sy);
    _camOrbitYaw = 0;
    _lastFrameMs = performance.now();

    // Snap camera immediately behind player so first frame has zero swoop artifact
    const spec = VEHICLE_SPECS[_pose.vehicle];
    if (globalThis.camera) {
        globalThis.camera.position.set(
            _pose.x - Math.sin(_pose.yaw) * spec.camDist,
            spec.camHeight + _pose.y + 0.6,
            _pose.z - Math.cos(_pose.yaw) * spec.camDist
        );
        globalThis.camera.lookAt(_pose.x, _pose.y + 1.3, _pose.z);
        globalThis.camera.fov = spec.fov;
        globalThis.camera.updateProjectionMatrix();
    }
}

export function onExitCity() {
    clearCityKeys();
    if (typeof globalThis.state === 'object' && globalThis.state) {
        globalThis.state.cityPos = { x: _pose.x, z: _pose.z, rot: _pose.yaw };
        globalThis.state.vehicleMode = _pose.vehicle;
    }
}

/** Sensations de conduite : roulis, tangage, dérive visuelle, fumée, embruns, étincelles. */
function tickDrivingFeel(dt, spec, steer, throttle, boosting, hit) {
    const f = _feel, foot = _pose.vehicle === 'foot', isCar = _pose.vehicle === 'car';
    const sp = Math.abs(_pose.speed), frac = Math.min(1, sp / spec.maxSpeed), ease = (r) => 1 - Math.exp(-r * dt);
    const accel = (_pose.speed - f.prevSpeed) / Math.max(dt, 0.004);
    f.prevSpeed = _pose.speed;
    f.roll += ((foot ? 0 : steer * frac * (isCar ? 0.045 : -0.30)) - f.roll) * ease(7);
    f.pitch += ((foot ? 0 : THREE.MathUtils.clamp(-accel * 0.0011, -0.035, 0.045)) - f.pitch) * ease(6);
    f.slip += ((isCar ? steer * frac * frac * 0.24 : 0) - f.slip) * ease(4.5);
    f.lean += ((foot ? 0 : -steer * frac * 0.028) - f.lean) * ease(4);
    for (const n of [_rigs.car, _rigs.bike, _rigs.scooter, _avatarHolder]) if (n) n.rotation.set(f.pitch, f.slip, f.roll);

    const jdt = tickJuice(foot ? 0 : Math.max(0, frac - 0.45) * (boosting ? 1.7 : 0.9));
    if (hit) shake(0.35 + hit * 0.6);
    const root = _playerGroup?.parent;
    if (!root || window._teaserActive) return;
    const w = getCityWeatherState(), d = getDayWeights(w.hour), lum = 0.07 + d.golden * 0.30 + d.day * 0.48;
    const sx = Math.sin(_pose.yaw + f.slip), cz = Math.cos(_pose.yaw + f.slip), vx = Math.sin(_pose.yaw) * _pose.speed, vz = Math.cos(_pose.yaw) * _pose.speed;
    const rnd = (a) => (Math.random() - 0.5) * a;
    const at = (side, back, up, o) => emit(root, _pose.x - sx * back + cz * side, _pose.y + up, _pose.z - cz * back - sx * side, o);
    if (hit) for (let i = 0; i < 10 + hit * 26; i++) at(rnd(1.4), -2 * Math.sign(_pose.speed || 1), 0.45, { vx: rnd(9), vy: 1.5 + Math.random() * 4, vz: rnd(9), life: 0.3 + Math.random() * 0.4, size: 0.07, grow: -0.05, col: [6, 3, 0.9], a: 1, glow: true, grav: 11, drag: 0.6 });
    f.acc = Math.min(4, f.acc + jdt * 60);
    while (f.acc >= 1) {
        f.acc -= 1;
        if (foot || sp < 3) continue;
        const wet = w.rain > 0.3;
        const slide = isCar && (Math.abs(f.slip) > 0.09 || (throttle > 0.5 && sp < 9) || (throttle < 0 && _pose.speed > 8));
        for (const s of isCar ? [-0.84, 0.84] : [0]) {
            if (wet) at(s, isCar ? 1.7 : 0.6, 0.16, { vx: vx * 0.35 + rnd(1.6), vy: 0.8 + frac * 1.9, vz: vz * 0.35 + rnd(1.6), life: 0.5, size: 0.18, grow: 2.3, col: [lum * 0.95 + 0.05, lum + 0.05, lum * 1.05 + 0.06], a: 0.20 + frac * 0.22, grav: 2.4 });
            else if (slide) at(s, 1.6, 0.15, { vx: vx * 0.12 + rnd(1.2), vy: 0.5 + Math.random() * 0.5, vz: vz * 0.12 + rnd(1.2), life: 1.0, size: 0.35, grow: 2.4, col: [lum * (1 + d.golden * 0.35), lum * 0.98, lum * (0.96 - d.golden * 0.2)], a: 0.26 });
        }
        if (boosting && isCar) for (const s of [-0.38, 0.38]) at(s, 2.2, 0.32, { vx: vx * 0.82, vy: 0.1, vz: vz * 0.82, life: 0.13, size: 0.26, grow: -1.2, col: Math.random() > 0.4 ? [1.2, 2.4, 6] : [6, 2.6, 0.8], a: 0.9, glow: true, drag: 0.5 });
    }
    tickParticles(jdt, globalThis.camera, window.innerHeight * getRenderDpr(globalThis.renderer?.getPixelRatio?.() || 1));
}

export function tickCityLocomotion(tSec) {
    const now = performance.now();
    const dt = _lastFrameMs ? Math.min(0.05, Math.max(0.004, (now - _lastFrameMs) / 1000)) : 0.016;
    _lastFrameMs = now;

    const spec = VEHICLE_SPECS[_pose.vehicle] || VEHICLE_SPECS.foot;
    const canDrive = isCityInputActive();

    let throttle = 0;
    let steer = 0;
    if (canDrive) {
        if (_keys.fwd || _touchThrottle) throttle += 1;
        if (_keys.back) throttle -= 0.7;
        if (_keys.left) steer += 1;
        if (_keys.right) steer -= 1;
        if (_touchJoy.active) {
            if (Math.abs(_touchJoy.y) > 0.14) throttle = Math.max(-0.7, Math.min(1, -_touchJoy.y));
            if (Math.abs(_touchJoy.x) > 0.14) steer = Math.max(-1, Math.min(1, -_touchJoy.x));
        }
    }

    const boostMult = (canDrive && _keys.boost && throttle > 0) ? spec.boostMult : 1.0;
    const targetMax = spec.maxSpeed * boostMult;

    if (Math.abs(throttle) > 0.02) {
        _pose.speed += throttle * spec.accel * dt;
    } else {
        const decay = Math.exp(-spec.drag * dt);
        _pose.speed *= decay;
        if (Math.abs(_pose.speed) < 0.08) _pose.speed = 0;
    }
    _pose.speed = Math.max(-spec.maxSpeed * 0.42, Math.min(targetMax, _pose.speed));

    // Steering works smoothly on foot/scooter and speeds up cleanly while rolling
    const steerScale = _pose.vehicle === 'car'
        ? (0.35 + Math.min(0.65, Math.abs(_pose.speed) / 12)) * (_pose.speed < -0.5 ? -1 : 1)
        : 1.0;
    _pose.yaw += steer * spec.turnSpeed * steerScale * dt;

    // Gentle camera re-center when moving
    if (Math.abs(_pose.speed) > 1.0 && _dragOrbitPtr === null) {
        _camOrbitYaw *= Math.exp(-3.2 * dt);
    }

    const nextX = _pose.x + Math.sin(_pose.yaw) * _pose.speed * dt;
    const nextZ = _pose.z + Math.cos(_pose.yaw) * _pose.speed * dt;
    const safe = resolveColliders(nextX, nextZ, spec.radius, _pose.x, _pose.z);
    // Choc franc : la vitesse tombe d'un coup au lieu de patiner contre le mur
    const wanted = Math.abs(_pose.speed) * dt;
    const done = wanted > 0.02 ? Math.hypot(safe.x - _pose.x, safe.z - _pose.z) / wanted : 1;
    const hit = done < 0.55 && Math.abs(_pose.speed) > 6 && !_feel.blocked ? Math.min(1, Math.abs(_pose.speed) / 34) : 0;
    _feel.blocked = done < 0.55;
    if (hit) _pose.speed *= 0.3;
    _pose.x = safe.x;
    _pose.z = safe.z;
    const targetGroundY = getCityGroundHeight(_pose.x, _pose.z);
    _pose.y += (targetGroundY - _pose.y) * (1 - Math.exp(-14 * dt));

    if (_playerGroup) {
        _playerGroup.position.set(_pose.x, _pose.y, _pose.z);
        _playerGroup.rotation.y = _pose.yaw;
    }
    const boosting = boostMult > 1.05;
    tickDrivingFeel(dt, spec, steer, throttle, boosting, hit);

    // Subtle procedural animation on avatar & wheels
    const hero = _avatarMesh && _avatarMesh.userData.hero;
    if (hero) {
        const v = Math.abs(_pose.speed), c = hero.clips;
        if (_pose.vehicle === 'foot') {
            if (v < 0.35) hero.play('idle');
            else if (v < 2.4 || !c.run) hero.play('walk', Math.min(2.2, v / c.walk.speed) * Math.sign(_pose.speed || 1));
            else hero.play('run', Math.min(1.9, v / c.run.speed));
        } else hero.play(_pose.vehicle === 'scooter' ? 'idle' : 'sit', _pose.vehicle === 'scooter' ? 0.4 : 0.2);
        hero.look(steer * 0.28, 0);
    } else if (_avatarMesh) {
        if (_pose.vehicle === 'foot' && Math.abs(_pose.speed) > 0.4) {
            _avatarMesh.position.y = Math.abs(Math.sin(tSec * 14)) * 0.06;
            _avatarMesh.rotation.z = Math.sin(tSec * 7) * 0.035;
        } else {
            _avatarMesh.position.y = 0;
            _avatarMesh.rotation.z = steer * -0.08 * Math.min(1, Math.abs(_pose.speed) / 12);
        }
    }

    const wheelSpin = (_pose.speed * dt) / 0.28;
    for (let i = 0; i < _spinWheels.length; i++) {
        _spinWheels[i].rotation.x += wheelSpin;
    }
    if (_carBrakeMat) {
        _carBrakeMat.color.set((throttle < 0 || (_keys.back && canDrive)) ? '#ff1f3a' : '#881322').multiplyScalar((throttle < 0 || (_keys.back && canDrive)) ? 3.6 : 1 + (1 - getDayWeights(getCityWeatherState().hour).day) * 1.1);
    }
    if (_headlightPoint && _headlightConeMat) {
        const hrNow = getCityWeatherState().hour;
        const lit = 1 - getDayWeights(hrNow).day;
        if (_carHeadMat) _carHeadMat.color.set('#eaf4ff').multiplyScalar(0.9 + lit * 4.5);
        const lightsOn = (_pose.vehicle !== 'foot') && (hrNow >= 17.0 || hrNow < 7.5);
        _headlightPoint.intensity = lightsOn ? (hrNow >= 20.0 || hrNow < 6.5 ? 26 : 14) * (1 - 0.55 * getCityWeatherState().rain) : 0;
        _headlightConeMat.opacity = lightsOn && _pose.vehicle === 'car' ? (hrNow >= 20.0 || hrNow < 6.5 ? 0.42 : 0.16) : 0;
    }

    // Chase Camera Smooth Follow (yielded cleanly during scripted POV captures)
    if (globalThis.camera && !window._nantesCaptureActive) {
        const cam = globalThis.camera;
        const viewYaw = _pose.yaw + _camOrbitYaw;
        const speedFrac = Math.min(1, Math.abs(_pose.speed) / spec.maxSpeed);
        const targetDist = spec.camDist + speedFrac * 1.1;
        const cx = _pose.x - Math.sin(viewYaw) * targetDist;
        const cz = _pose.z - Math.cos(viewYaw) * targetDist;
        const cy = spec.camHeight + _pose.y + (1 - _camClear) * 1.6;

        const smooth = 1 - Math.exp(-8.5 * dt);
        cam.position.x += (cx - cam.position.x) * smooth;
        cam.position.y += (cy - cam.position.y) * smooth;
        cam.position.z += (cz - cam.position.z) * smooth;

        const sight = clearSight(_pose.x, _pose.z, cam.position.x, cam.position.z), away = Math.hypot(cam.position.x - _pose.x, cam.position.z - _pose.z) || 1;
        _camClear = sight < 1 ? Math.max(0.16, sight - 0.5 / away) : 1;
        if (_camClear < 1) { cam.position.x = _pose.x + (cam.position.x - _pose.x) * _camClear; cam.position.z = _pose.z + (cam.position.z - _pose.z) * _camClear; }

        liftAboveTram(cam.position);

        const lookX = _pose.x + Math.sin(_pose.yaw) * 2.2;
        const lookZ = _pose.z + Math.cos(_pose.yaw) * 2.2;
        cam.lookAt(lookX, _pose.y + 1.35, lookZ);
        cam.rotateZ(_feel.lean);
        applyShake(cam, _pose.vehicle === 'foot' ? 0 : speedFrac * speedFrac * (boosting ? 0.16 : 0.07));

        const targetFov = spec.fov + (_pose.vehicle === 'foot' ? 0 : speedFrac * speedFrac * 6) + (boosting ? 5.5 : 0);
        if (Math.abs(cam.fov - targetFov) > 0.15) {
            cam.fov += (targetFov - cam.fov) * smooth;
            cam.updateProjectionMatrix();
        }
    }

    return {
        x: _pose.x,
        z: _pose.z,
        yaw: _pose.yaw,
        speedKmh: Math.abs(_pose.speed) * 3.6,
        vehicle: _pose.vehicle
    };
}

export function getCityPlayerPose() {
    return { ..._pose };
}
