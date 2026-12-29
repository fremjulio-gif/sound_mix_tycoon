import { THREE } from '../core/libs.js';
import { CITY_BOUNDS, getCityColliders, getCityGroundHeight, getCityWeatherState, isPointInWater } from './city-world.js';
import { makeBeamMaterial } from '../core/cine-pipeline.js';
import { applyShake, emit, shake, tickJuice, tickParticles } from '../core/juice.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';
import { buildPlayerCar } from './player-car.js';
import { liftAboveTram, pushOutOfTrams } from './tram.js';
import { pushOutOfElephant } from './ile-de-nantes.js';
import { pushOutOfParked } from './vehicles.js';
import { getRenderDpr } from '../core/quality.js';
import { constrainToBridgeDeck, getMonumentColliders } from './nantes-monuments.js';
import { buildingObstaclesReady, buildingsNear, circlesNear } from './obstacles.js';
import { bindOrbit, resetFollowCamera, updateFollowCamera } from './follow-camera.js';
import { DRIVE, driveVehicle, impact, jump, makeBody, resetBody, vertical, walk } from './drive-physics.js';
import { addCarDamage, clearCarDamage, tickCarDamage } from './player-car.js';
import { reactToBump } from './vehicles.js';
import { knockAround, tickKnock } from './knock.js';
import { crashSound, knockSound, landSound } from './crash-audio.js';
import { pushOutOfRamps, rampHeight } from './ramps.js';

export const VEHICLE_ORDER = ['foot', 'scooter', 'bike', 'car'];

export const VEHICLE_SPECS = {
    foot: {
        id: 'foot',
        icon: '🚶',
        label: 'À pied',
        maxSpeed: 6.6,
        camDist: 4.8,
        camHeight: 2.3,
        fov: 62,
        radius: 0.55
    },
    scooter: {
        id: 'scooter',
        icon: '🛴',
        label: 'Trottinette',
        maxSpeed: DRIVE.scooter.vMax,
        camDist: 5.6,
        camHeight: 2.55,
        fov: 65,
        radius: 0.65
    },
    bike: {
        id: 'bike',
        icon: '🚲',
        label: 'Vélo BMX',
        maxSpeed: DRIVE.bike.vMax,
        camDist: 6.4,
        camHeight: 2.85,
        fov: 68,
        radius: 0.78
    },
    car: {
        id: 'car',
        icon: '🏎️',
        label: 'Coupé 42e',
        maxSpeed: DRIVE.car.vMax,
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
let _playerCar = null, _carSteer = 0;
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

const _keys = { fwd: false, back: false, left: false, right: false, boost: false, hand: false };
const _body = makeBody();
/** Sol roulable du joueur : relief, trottoirs, ponts et tremplins. */
const driveGround = (x, z) => getCityGroundHeight(x, z) + rampHeight(x, z);
let _jumpAsked = false;
let _touchJoy = { active: false, ptrId: null, x: 0, y: 0, cx: 0, cy: 0 };
let _touchThrottle = false;
let _lastFrameMs = 0;
const _feel = { slip: 0, roll: 0, pitch: 0, lean: 0, prevSpeed: 0, blocked: false, acc: 0 };
let _listenersBound = false;

export function clearCityKeys() {
    _keys.fwd = false;
    _keys.back = false;
    _keys.left = false;
    _keys.right = false;
    _keys.boost = false;
    _keys.hand = false;
    _jumpAsked = false;
    _touchThrottle = false;
    _touchJoy.active = false;
    _touchJoy.ptrId = null;
    _touchJoy.x = 0;
    _touchJoy.y = 0;
    const knob = document.getElementById('city-touch-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
    for (const id of ['city-btn-boost', 'city-btn-jump']) document.getElementById(id)?.classList.remove('is-down');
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
    _playerCar = buildPlayerCar();
    const car = _playerCar.grp;
    _spinWheels.push(..._playerCar.wheels);

    // Dynamic vehicle headlights & additive road projection cone (+Z forward)
    _headlightConeMat = makeBeamMaterial('#fff0c4', 0);
    const beamGeo = new THREE.ConeGeometry(1.45, 13.0, 24, 1, true);
    beamGeo.translate(0, -6.5, 0);
    beamGeo.rotateX(-Math.PI * 0.485);
    const beamL = new THREE.Mesh(beamGeo, _headlightConeMat);
    beamL.position.set(-0.64, 0.58, 2.24);
    const beamR = new THREE.Mesh(beamGeo, _headlightConeMat);
    beamR.position.set(0.64, 0.58, 2.24);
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
    if (_pose.vehicle !== mode) { const slow = mode === 'foot' ? 3 : DRIVE[mode].vMax; const k = Math.min(1, slow / Math.max(0.1, Math.hypot(_body.vx, _body.vz))); _body.vx *= k; _body.vz *= k; _body.steer = 0; }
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

/** Marge des murs : les façades, vitrines et appuis dépassent de l'emprise relevée. */
const WALL = 0.32;

/** Emprises voisines : relevé exact, ou boîtes des tuiles en secours, plus les monuments. */
function solidsNear(x0, z0, x1, z1) {
    const exact = buildingObstaclesReady(), out = exact ? buildingsNear(x0, z0, x1, z1) : [];
    for (const c of exact ? getMonumentColliders() : getCityColliders()) {
        if (x1 < c.minX || x0 > c.maxX || z1 < c.minZ || z0 > c.maxZ) continue;
        const p = Array.isArray(c.p) && c.p.length >= 6 ? c.p : (c.quad ||= [c.minX, c.minZ, c.maxX, c.minZ, c.maxX, c.maxZ, c.minX, c.maxZ]);
        out.push({ p, top: c.top ?? 1e4, minX: c.minX, minZ: c.minZ, maxX: c.maxX, maxZ: c.maxZ });
    }
    return out;
}

/** Longueur libre du bras de caméra : trois rayons (centre et bords de l'image) contre les murs, avec leur hauteur. */
function cameraRoom(ox, oy, oz, dx, dy, dz, D) {
    const h = Math.hypot(dx, dz) || 1, sx = -dz / h * 0.5, sz = dx / h * 0.5, ex = ox + dx * D, ez = oz + dz * D;
    const walls = solidsNear(Math.min(ox, ex) - 1, Math.min(oz, ez) - 1, Math.max(ox, ex) + 1, Math.max(oz, ez) + 1);
    let best = 1;
    for (const side of [0, 1, -1]) {
        const px = ox + sx * side, pz = oz + sz * side, rx = dx * D, rz = dz * D;
        for (const w of walls) {
            const P = w.p;
            for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
                const wx = P[i] - P[j], wz = P[i + 1] - P[j + 1], den = rx * wz - rz * wx; if (Math.abs(den) < 1e-9) continue;
                const ax = P[j] - px, az = P[j + 1] - pz, t = (ax * wz - az * wx) / den, u = (ax * rz - az * rx) / den;
                if (t > 0 && t < best && u >= 0 && u <= 1 && oy + dy * D * t < w.top + 0.4) best = t;
            }
        }
    }
    return best >= 1 ? D : best * D - 0.45;
}

const insideBuilding = (x, z) => solidsNear(x - 0.1, z - 0.1, x + 0.1, z + 0.1).some((c) => pointInFlatPolyXZ(x, z, c.p));

/** Retrouve l'air libre au plus près (ancienne sauvegarde ou téléportation tombée dans un pâté de maisons). */
function unstick() {
    if (!insideBuilding(_pose.x, _pose.z)) return false;
    for (let r = 2; r <= 60; r += 2) for (let a = 0; a < 24; a++) {
        const x = _pose.x + Math.cos(a / 24 * 6.2832) * r, z = _pose.z + Math.sin(a / 24 * 6.2832) * r;
        if (!isPointInWater(x, z) && !insideBuilding(x, z) && !insideBuilding(x + 1.2, z) && !insideBuilding(x - 1.2, z) && !insideBuilding(x, z + 1.2) && !insideBuilding(x, z - 1.2)) { _pose.x = x; _pose.z = z; _pose.speed = 0; _pose.y = driveGround(x, z); resetBody(_body, _pose.y); return true; }
    }
    return false;
}

function resolveColliders(nx, nz, radius, prevX = nx, prevZ = nz) {
    let x = Math.max(CITY_BOUNDS.minX, Math.min(CITY_BOUNDS.maxX, nx));
    let z = Math.max(CITY_BOUNDS.minZ, Math.min(CITY_BOUNDS.maxZ, nz));
    const r = radius + WALL, reach = r + 1;
    const cols = solidsNear(x - reach, z - reach, x + reach, z + reach), posts = circlesNear(x - reach, z - reach, x + reach, z + reach);
    // en l'air, on passe au-dessus de ce qui est plus bas que soi
    const lift = _pose.y - getCityGroundHeight(x, z);
    const fast = _pose.vehicle !== 'foot' && Math.hypot(_body.vx, _body.vz) > 2.5;

    for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (const c of cols) {
            if (!(x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) || _pose.y > c.top - 0.15) continue;
            const inside = pointInFlatPolyXZ(x, z, c.p);
            const { qx, qz, d2 } = closestPointOnFlatPoly(x, z, c.p);
            if (!inside && d2 >= r * r) continue;
            const d = Math.sqrt(d2);
            // dedans : on ressort par le mur le plus proche ; dehors : on s'en écarte
            if (d > 1e-4) { const k = (inside ? -r : r) / d; x = qx + (x - qx) * k; z = qz + (z - qz) * k; moved = true; }
        }
        for (const c of posts) {
            if (c.knock ? (c.knock.down || fast) : lift > c.h - 0.1) continue;
            const dx = x - c.x, dz = z - c.z, min = c.r + radius * 0.75, d = Math.hypot(dx, dz);
            if (d < min && d > 1e-4) { x = c.x + dx / d * min; z = c.z + dz / d * min; moved = true; }
        }
        if (!moved) break;
    }

    const brClamped = constrainToBridgeDeck(x, z, radius);
    x = brClamped.x;
    z = brClamped.z;

    const ramp = pushOutOfRamps(x, z, radius, lift);
    if (ramp) { x = ramp.x; z = ramp.z; }
    const parked = pushOutOfParked(x, z, radius * 0.8, lift);
    if (parked) { x = parked.x; z = parked.z; }
    const tram = lift < 3.4 ? pushOutOfTrams(x, z, radius * 0.9) : null;
    if (tram) { x = tram.x; z = tram.z; }
    const beast = pushOutOfElephant(x, z, radius);
    if (beast) { x = beast.x; z = beast.z; }

    if (isPointInWater(x, z)) {
        if (!isPointInWater(x, prevZ)) {
            z = prevZ;
        } else if (!isPointInWater(prevX, z)) {
            x = prevX;
        } else {
            x = prevX;
            z = prevZ;
        }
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
        else if (e.code === 'Space') { e.preventDefault(); if (_pose.vehicle === 'foot') { if (!e.repeat) _jumpAsked = true; } else _keys.hand = true; }
        else if (e.key === 'Shift') _keys.boost = true;
        else if (k === 'v') { e.preventDefault(); cycleCityVehicle(); }
    });

    window.addEventListener('keyup', (e) => {
        const k = e.key.toLowerCase();
        if (k === 'w' || k === 'z' || e.key === 'ArrowUp') _keys.fwd = false;
        else if (k === 's' || e.key === 'ArrowDown') _keys.back = false;
        else if (k === 'a' || k === 'q' || e.key === 'ArrowLeft') _keys.left = false;
        else if (k === 'd' || e.key === 'ArrowRight') _keys.right = false;
        else if (e.code === 'Space') _keys.hand = false;
        else if (e.key === 'Shift') _keys.boost = false;
    });

    window.addEventListener('blur', clearCityKeys);

    bindOrbit(globalThis.renderer?.domElement, isCityInputActive);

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

    const jumpBtn = document.getElementById('city-btn-jump');
    if (jumpBtn) {
        jumpBtn.addEventListener('pointerdown', (e) => {
            if (!isCityInputActive()) return;
            if (_pose.vehicle === 'foot') _jumpAsked = true; else _keys.hand = true;
            jumpBtn.classList.add('is-down');
            e.preventDefault();
        });
        const stopJump = () => { _keys.hand = false; jumpBtn.classList.remove('is-down'); };
        window.addEventListener('pointerup', stopJump);
        window.addEventListener('pointercancel', stopJump);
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
    _pose.y = driveGround(_pose.x, _pose.z);
    resetBody(_body, _pose.y);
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
    _lastFrameMs = performance.now();

    // La caméra se place d'emblée derrière le joueur
    const spec = VEHICLE_SPECS[_pose.vehicle];
    resetFollowCamera();
    if (globalThis.camera) {
        updateFollowCamera(globalThis.camera, _pose, spec, 0.016, 0, cameraRoom, getCityGroundHeight);
        globalThis.camera.fov = spec.fov;
        globalThis.camera.updateProjectionMatrix();
    }
}

export function onExitCity() {
    clearCityKeys();
    clearCarDamage();
    if (typeof globalThis.state === 'object' && globalThis.state) {
        globalThis.state.cityPos = { x: _pose.x, z: _pose.z, rot: _pose.yaw };
        globalThis.state.vehicleMode = _pose.vehicle;
    }
}

/** Traduit la direction d'un choc (monde) en un point de la carrosserie. */
function damageAt(dx, dz, force) {
    const fx = Math.sin(_pose.yaw), fz = Math.cos(_pose.yaw), ahead = dx * fx + dz * fz, side = dx * fz - dz * fx;
    const front = Math.abs(ahead) > 0.6;
    const x = front ? THREE.MathUtils.clamp(side * 1.3, -0.8, 0.8) + (Math.random() - 0.5) * 0.5 : Math.sign(side || 1) * 0.92;
    const z = front ? Math.sign(ahead || 1) * 2.2 : THREE.MathUtils.clamp(ahead * 2.6, -1.7, 1.7) + (Math.random() - 0.5) * 0.5;
    addCarDamage(x, 0.55 + Math.random() * 0.2, z, force);
}

/** Sensations de conduite : assiette, suspensions, fumée, embruns, étincelles. */
function tickDrivingFeel(dt, spec, steer, throttle, boosting, hit) {
    const f = _feel, foot = _pose.vehicle === 'foot', isCar = _pose.vehicle === 'car';
    const sp = Math.abs(_pose.speed), frac = Math.min(1, sp / spec.maxSpeed), ease = (r) => 1 - Math.exp(-r * dt);
    // les deux-roues se penchent dans les virages
    f.roll += ((foot || isCar ? 0 : -_body.steer * frac * 0.34) - f.roll) * ease(7);
    f.slip = foot || sp < 4 ? 0 : THREE.MathUtils.clamp(Math.atan2(_body.lat, sp), -0.6, 0.6);
    f.lean += ((foot ? 0 : -steer * frac * 0.028) - f.lean) * ease(4);
    for (const n of [_rigs.car, _rigs.bike, _rigs.scooter, _avatarHolder]) if (n) {
        const off = foot || (n === _avatarHolder && isCar);
        n.rotation.set(off ? 0 : _body.pitch, 0, off ? 0 : _body.roll + f.roll);
        if (n !== _avatarHolder) n.position.y = _body.spring;
    }

    const jdt = tickJuice(foot ? 0 : Math.max(0, frac - 0.45) * (boosting ? 1.7 : 0.9));
    if (hit) shake(0.35 + hit * 0.6);
    const root = _playerGroup?.parent;
    if (!root || window._teaserActive) return;
    const w = getCityWeatherState(), d = getDayWeights(w.hour), lum = 0.07 + d.golden * 0.30 + d.day * 0.48;
    const sx = Math.sin(_pose.yaw), cz = Math.cos(_pose.yaw), vx = _body.vx, vz = _body.vz;
    const rnd = (a) => (Math.random() - 0.5) * a;
    const at = (side, back, up, o) => emit(root, _pose.x - sx * back + cz * side, _pose.y + up, _pose.z - cz * back - sx * side, o);
    if (hit) for (let i = 0; i < 10 + hit * 26; i++) at(rnd(1.4), -2 * Math.sign(_pose.speed || 1), 0.45, { vx: rnd(9), vy: 1.5 + Math.random() * 4, vz: rnd(9), life: 0.3 + Math.random() * 0.4, size: 0.07, grow: -0.05, col: [6, 3, 0.9], a: 1, glow: true, grav: 11, drag: 0.6 });
    f.acc = Math.min(4, f.acc + jdt * 60);
    while (f.acc >= 1) {
        f.acc -= 1;
        if (foot || sp < 3 || _body.air) continue;
        const wet = w.rain > 0.3;
        const slide = isCar && (_body.skid > 0.15 || (throttle > 0.5 && sp < 6) || (throttle < 0 && _pose.speed > 12));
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

    const kind = _pose.vehicle, foot = kind === 'foot';
    const boost = canDrive && _keys.boost && throttle > 0;
    const boostMult = boost ? 1.22 : 1.0;
    unstick();

    if (foot) {
        walk(_body, _pose, { throttle, steer, boost }, dt);
        if (_jumpAsked && canDrive) jump(_body);
    } else {
        const fx = Math.sin(_pose.yaw), fz = Math.cos(_pose.yaw), half = DRIVE[kind].wb / 2;
        const slope = (driveGround(_pose.x + fx * half, _pose.z + fz * half) - driveGround(_pose.x - fx * half, _pose.z - fz * half)) / (half * 2);
        driveVehicle(_body, _pose, kind, { throttle, steer, boost, hand: canDrive && _keys.hand }, { slope, wet: Math.min(1, getCityWeatherState().rain * 1.3) }, dt);
    }
    _jumpAsked = false;

    // Avance par petits pas : à pleine vitesse on ne saute pas un mur ni un poteau
    const steps = Math.max(1, Math.ceil(Math.hypot(_body.vx, _body.vz) * dt / 0.35));
    let hit = 0;
    for (let i = 0; i < steps; i++) {
        const wx = _pose.x + _body.vx * dt / steps, wz = _pose.z + _body.vz * dt / steps;
        const safe = resolveColliders(wx, wz, spec.radius, _pose.x, _pose.z);
        _pose.x = safe.x;
        _pose.z = safe.z;
        // l'écart entre le déplacement voulu et obtenu donne la direction de l'obstacle
        const cx = safe.x - wx, cz = safe.z - wz, c = Math.hypot(cx, cz);
        if (c < 0.002) continue;
        const force = impact(_body, cx / c, cz / c, foot ? 0 : 0.22);
        if (foot || force < 1.5) continue;
        reactToBump(force, _pose.x, _pose.z);
        hit = Math.max(hit, Math.min(1, force / 18));
        crashSound(force / 18);
        if (kind === 'car' && force > 3.5) damageAt(-cx / c, -cz / c, Math.min(1, (force - 2.5) / 14));
    }

    if (!foot) {
        const n = knockAround(_pose.x, _pose.y, _pose.z, spec.radius * 1.15, _body);
        if (n) { _body.vx *= Math.pow(0.95, n); _body.vz *= Math.pow(0.95, n); shake(0.12); }
    }

    const air = vertical(_body, _pose, foot ? null : kind, driveGround, dt);
    if (air.landed > 2.2) {
        landSound(air.landed / 9);
        shake(Math.min(0.8, air.landed * 0.085));
        const keep = 1 - Math.min(0.2, Math.max(0, air.landed - 4) * 0.035);
        _body.vx *= keep; _body.vz *= keep;
    }
    if (air.bump && Math.abs(air.bump) > 0.07) { shake(Math.min(0.22, Math.abs(_body.fwd) * 0.007)); if (Math.abs(_body.fwd) > 5) knockSound('plastic'); }
    _pose.speed = _body.fwd;
    tickKnock(dt, _pose.x, _pose.z);
    tickCarDamage(dt);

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
            if (_body.air) hero.play(c.run ? 'run' : 'walk', 0.35);
            else if (v < 0.35) hero.play('idle');
            else if (v < 3.6 || !c.run) hero.play('walk', Math.min(2.2, v / c.walk.speed) * Math.sign(_pose.speed || 1));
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
    if (_playerCar && _pose.vehicle === 'car') {
        const braking = ((throttle < 0 && _body.fwd > 0.4) || _keys.hand) && canDrive;
        _playerCar.setLights(1 - getDayWeights(getCityWeatherState().hour).day, braking);
        _carSteer += (steer * 0.42 * (1 - 0.55 * Math.min(1, Math.abs(_pose.speed) / spec.maxSpeed)) - _carSteer) * (1 - Math.exp(-9 * dt));
        _playerCar.setSteer(_carSteer);
        _playerCar.setBoost(boosting && Math.abs(_pose.speed) > 4, tSec);
    }
    if (_headlightPoint && _headlightConeMat) {
        const hrNow = getCityWeatherState().hour;
        const lit = 1 - getDayWeights(hrNow).day;
        const lightsOn = (_pose.vehicle !== 'foot') && (hrNow >= 17.0 || hrNow < 7.5);
        _headlightPoint.intensity = lightsOn ? (hrNow >= 20.0 || hrNow < 6.5 ? 26 : 14) * (1 - 0.55 * getCityWeatherState().rain) : 0;
        _headlightConeMat.opacity = lightsOn && _pose.vehicle === 'car' ? (hrNow >= 20.0 || hrNow < 6.5 ? 0.42 : 0.16) : 0;
    }

    // Chase Camera Smooth Follow (yielded cleanly during scripted POV captures)
    if (globalThis.camera && !window._nantesCaptureActive) {
        const cam = globalThis.camera;
        const speedFrac = Math.min(1, Math.abs(_pose.speed) / spec.maxSpeed);
        updateFollowCamera(cam, _pose, spec, dt, speedFrac, cameraRoom, getCityGroundHeight);
        liftAboveTram(cam.position);
        cam.rotateZ(_feel.lean);
        applyShake(cam, _pose.vehicle === 'foot' ? 0 : speedFrac * speedFrac * (boosting ? 0.045 : 0.015));

        const targetFov = spec.fov + (_pose.vehicle === 'foot' ? 0 : speedFrac * speedFrac * 6) + (boosting ? 5.5 : 0);
        if (Math.abs(cam.fov - targetFov) > 0.15) {
            cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-6 * dt));
            cam.updateProjectionMatrix();
        }
    }

    return {
        x: _pose.x,
        z: _pose.z,
        yaw: _pose.yaw,
        speedKmh: Math.abs(_pose.speed) * 3.6,
        vehicle: _pose.vehicle,
        stunt: _body.air && _body.airTime > 0.4
    };
}

export function getCityPlayerPose() {
    return { ..._pose };
}
