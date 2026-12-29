/**
 * Ce que certains passants emportent : un sac à dos, ou un chien en laisse dont les pattes trottinent.
 * Et le téléphone de celles et ceux qui pianotent. Tout est instancié : cinq appels de dessin pour toute la foule.
 */
import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { plainDepth, whiteMap } from './white-map.js';

const MAX_BAG = 48, MAX_DOG = 12, MAX_PHONE = 32;
const BAGS = ['#17191d', '#243a52', '#52241f', '#3a472d', '#6a5434', '#55585c'].map((h) => new THREE.Color(h));
const COATS = ['#8a5a2e', '#1c1a19', '#d9d2c3', '#b98d4f', '#6b6259'].map((h) => new THREE.Color(h));
const SCREEN = new THREE.Color('#141820');
const _p = { bags: null, dogs: null, legs: null, leash: null, phones: null, nb: 0, nd: 0, nl: 0, np: 0 };
const _d = new THREE.Object3D(), _leg = new THREE.Object3D(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

function merge(list) {
    const p = [], n = [], c = [], ix = [];
    for (const [g, tone = 1] of list) { const o = p.length / 3, P = g.attributes.position; p.push(...P.array); n.push(...g.attributes.normal.array); for (let i = 0; i < P.count; i++) c.push(tone, tone, tone); if (g.index) for (const i of g.index.array) ix.push(o + i); else for (let i = 0; i < P.count; i++) ix.push(o + i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); return g;
}
const ball = (rx, ry, rz, x, y, z) => new THREE.SphereGeometry(1, 12, 8).scale(rx, ry, rz).translate(x, y, z);

export function initCrowdProps(root) {
    if (_p.bags) return;
    const make = (name, geo, max, o = {}) => {
        const mat = new THREE.MeshStandardMaterial({ map: whiteMap(), vertexColors: true, roughness: o.rough ?? 0.8, metalness: 0 }); setupMaterialForCsm(mat);
        const m = new THREE.InstancedMesh(geo, mat, max); m.name = name; m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = Boolean(o.shadow); m.receiveShadow = true;
        if (m.castShadow) m.customDepthMaterial = plainDepth(); m.userData.lodRegistered = true; m.userData.dynamic = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, new THREE.Color('#ffffff')); root.add(m); return m;
    };
    // sac à dos : corps bombé, poche, bretelles
    _p.bags = make('Sacs', merge([[ball(0.155, 0.205, 0.095, 0, 0, 0)], [ball(0.11, 0.10, 0.05, 0, -0.07, -0.075), 0.7], [new THREE.BoxGeometry(0.035, 0.36, 0.02).translate(-0.10, 0.04, 0.085), 0.35], [new THREE.BoxGeometry(0.035, 0.36, 0.02).translate(0.10, 0.04, 0.085), 0.35]]), MAX_BAG);
    // chien de taille moyenne : corps, poitrail, tête, museau, oreilles, queue
    _p.dogs = make('Chiens', merge([[ball(0.13, 0.135, 0.29, 0, 0.40, 0)], [ball(0.125, 0.15, 0.13, 0, 0.42, 0.17)], [ball(0.095, 0.095, 0.10, 0, 0.60, 0.32)], [ball(0.052, 0.045, 0.085, 0, 0.57, 0.42), 0.85], [ball(0.022, 0.018, 0.018, 0, 0.585, 0.50), 0.08],
        [ball(0.028, 0.07, 0.035, -0.082, 0.62, 0.29), 0.65], [ball(0.028, 0.07, 0.035, 0.082, 0.62, 0.29), 0.65], [ball(0.012, 0.012, 0.012, -0.042, 0.625, 0.405), 0.05], [ball(0.012, 0.012, 0.012, 0.042, 0.625, 0.405), 0.05],
        [new THREE.CylinderGeometry(0.014, 0.032, 0.28, 8).rotateX(-0.75).translate(0, 0.54, -0.34)], [new THREE.TorusGeometry(0.075, 0.014, 6, 16).rotateX(1.15).translate(0, 0.52, 0.25), 0.12]]), MAX_DOG, { shadow: true, rough: 0.92 });
    // une patte, articulée à la hanche (origine en haut)
    _p.legs = make('Pattes', merge([[new THREE.CylinderGeometry(0.038, 0.026, 0.33, 8).translate(0, -0.165, 0)], [ball(0.036, 0.022, 0.048, 0, -0.33, 0.012), 0.8]]), MAX_DOG * 4, { rough: 0.92 });
    _p.leash = make('Laisses', new THREE.BoxGeometry(0.012, 0.012, 1).translate(0, 0, 0.5), MAX_DOG);
    _p.phones = make('Telephones', merge([[new THREE.BoxGeometry(0.074, 0.011, 0.15)], [new THREE.BoxGeometry(0.066, 0.002, 0.138).translate(0, 0.0065, 0), 9]]), MAX_PHONE, { rough: 0.25 });
    const c = _p.leash.geometry.attributes.position.count; _p.leash.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(c * 3).fill(0.06), 3));
}

export function beginCrowdProps() { _p.nb = _p.nd = _p.nl = _p.np = 0; }

/** h : habitant (bag, dog, k, moving, clip) ; (x, y, z) ses pieds. */
export function addCrowdProps(h, x, y, z, t) {
    if (!_p.bags) return;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    if (h.bag && h.clip !== 'sit' && _p.nb < MAX_BAG) {
        const bob = h.moving ? Math.abs(Math.sin(t * 5.4 + h.phase)) * 0.022 : 0, k = h.k * (h.model.female ? 0.95 : 1);
        _d.position.set(x - fx * 0.17 * k, y + (1.24 + bob) * k, z - fz * 0.17 * k); _d.rotation.set(h.moving ? 0.07 : 0, h.yaw, 0); _d.scale.setScalar(k); _d.updateMatrix();
        _p.bags.setMatrixAt(_p.nb, _d.matrix); _p.bags.setColorAt(_p.nb++, BAGS[h.bag % BAGS.length]);
    }
    if ((h.clip === 'phone' || h.clip === 'walkphone') && _p.np < MAX_PHONE) {
        // dans la main droite, l'écran tourné vers le visage (position relevée sur l'animation)
        const fem = h.model.female, lx = fem ? -0.045 : -0.155, ly = fem ? 1.29 : 1.27, lz = fem ? 0.30 : 0.33;
        _d.position.set(x + (lx * fz + lz * fx) * h.k, y + ly * h.k, z + (-lx * fx + lz * fz) * h.k); _d.rotation.set(-0.75, h.yaw, 0, 'YXZ'); _d.scale.setScalar(1); _d.updateMatrix(); _d.rotation.order = 'XYZ';
        _p.phones.setMatrixAt(_p.np, _d.matrix); _p.phones.setColorAt(_p.np++, SCREEN);
    }
    if (h.dog && h.clip !== 'sit' && _p.nd < MAX_DOG) {
        // le chien marche à gauche, un peu devant
        const side = 0.62, dx = x + fz * side + fx * 0.35, dz = z - fx * side + fz * 0.35, s = 0.85 + (h.dog % 3) * 0.14, swing = h.moving ? Math.sin(t * 11 + h.phase) * 0.55 : 0, color = COATS[h.dog % COATS.length];
        _d.position.set(dx, y, dz); _d.rotation.set(0, h.yaw + (h.moving ? 0 : 0.7), 0); _d.scale.setScalar(s); _d.updateMatrix();
        _p.dogs.setMatrixAt(_p.nd, _d.matrix); _p.dogs.setColorAt(_p.nd++, color);
        for (const [lx, lz, dir] of [[-0.075, 0.18, 1], [0.075, 0.18, -1], [-0.075, -0.18, -1], [0.075, -0.18, 1]]) {
            _leg.position.set(lx, 0.34, lz); _leg.rotation.set(swing * dir, 0, 0); _leg.updateMatrix(); _leg.matrix.premultiply(_d.matrix);
            _p.legs.setMatrixAt(_p.nl, _leg.matrix); _p.legs.setColorAt(_p.nl++, color);
        }
        // laisse : de la main au collier
        _a.set(x + fz * 0.27, y + 0.84 * h.k, z - fx * 0.27); _b.set(0, 0.52, 0.25).applyMatrix4(_d.matrix); _b.sub(_a);
        _d.position.copy(_a); _d.quaternion.setFromUnitVectors(_z, _a.copy(_b).normalize()); _d.scale.set(1, 1, _b.length()); _d.updateMatrix();
        _p.leash.setMatrixAt(_p.nd - 1, _d.matrix); _d.scale.setScalar(1);
    }
}

export function endCrowdProps() {
    if (!_p.bags) return;
    for (const [m, n] of [[_p.bags, _p.nb], [_p.dogs, _p.nd], [_p.legs, _p.nl], [_p.leash, _p.nd], [_p.phones, _p.np]]) {
        m.count = n; m.visible = n > 0;
        if (n) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
}
