/**
 * Mobilier renversable (potelets, poubelles, chaises, tables, parasols) : un choc le décroche, il vole,
 * rebondit, puis reprend sa place quand le joueur s'est éloigné.
 */
import { THREE } from '../core/libs.js';
import { addCircle, circlesNear } from './obstacles.js';
import { knockSound } from './crash-audio.js';

const MAX = 48, _k = { root: null, ground: null, debris: [], down: [] };
const _v = new THREE.Vector3();

export function initKnock(root, ground) { _k.root = root; _k.ground = ground; }

/**
 * Déclare un objet renversable. def : {x, z, r, h, sound, mass, spawn() -> Mesh posé à sa place, hide(), restore()}
 * Tant qu'il est debout il bloque le piéton ; un véhicule lancé le renverse.
 */
export function addKnockable(def) {
    const c = addCircle(def.x, def.z, def.r, def.h ?? 1.1);
    c.knock = def; def.down = false;
    return def;
}

function release(mesh) { _k.root.remove(mesh); if (mesh.userData.ownGeometry) mesh.geometry.dispose(); }

function knock(def, b, lift) {
    def.down = true; def.since = performance.now();
    const mesh = def.spawn();
    def.hide(); _k.down.push(def);
    if (!mesh) return;
    mesh.userData.dynamic = true; mesh.userData.lodRegistered = true; mesh.castShadow = true;
    mesh.geometry.computeBoundingBox();
    const size = mesh.geometry.boundingBox.getSize(_v), mid = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    // on fait tourner l'objet autour de son centre, pas de son pied
    mesh.geometry = mesh.geometry.clone().translate(-mid.x, -mid.y, -mid.z); mesh.userData.ownGeometry = true;
    mid.applyQuaternion(mesh.quaternion); mesh.position.add(mid);
    _k.root.add(mesh);
    const speed = Math.hypot(b.vx, b.vz), k = 1 / (def.mass || 1);
    _k.debris.push({
        def, mesh, rest: Math.max(0.04, Math.min(size.x, size.y, size.z) / 2),
        vx: b.vx * (0.75 + Math.random() * 0.35) * k + (Math.random() - 0.5) * 2.5,
        vz: b.vz * (0.75 + Math.random() * 0.35) * k + (Math.random() - 0.5) * 2.5,
        vy: (lift ?? (1.6 + speed * 0.16)) * k,
        wx: (Math.random() - 0.5) * 9, wy: (Math.random() - 0.5) * 6, wz: (Math.random() - 0.5) * 9, still: false
    });
    while (_k.debris.length > MAX) release(_k.debris.shift().mesh);
}

/** Renverse ce que le véhicule touche. Renvoie le nombre d'objets heurtés. */
export function knockAround(x, y, z, r, b) {
    if (!_k.root || Math.hypot(b.vx, b.vz) < 2.5) return 0;
    let n = 0;
    for (const c of circlesNear(x - r - 1, z - r - 1, x + r + 1, z + r + 1)) {
        const def = c.knock;
        if (!def || def.down || Math.hypot(c.x - x, c.z - z) > c.r + r || y - _k.ground(c.x, c.z) > c.h) continue;
        knock(def, b); knockSound(def.sound); n++;
    }
    return n;
}

export function tickKnock(dt, px, pz) {
    if (!_k.root) return;
    for (const d of _k.debris) {
        if (d.still) continue;
        const m = d.mesh;
        d.vy -= 9.81 * dt;
        m.position.x += d.vx * dt; m.position.y += d.vy * dt; m.position.z += d.vz * dt;
        m.rotation.x += d.wx * dt; m.rotation.y += d.wy * dt; m.rotation.z += d.wz * dt;
        const floor = _k.ground(m.position.x, m.position.z) + d.rest;
        if (m.position.y <= floor) {
            m.position.y = floor;
            if (d.vy < -1.2) { d.vy *= -0.32; knockSound(d.def.sound); } else d.vy = 0;
            const f = Math.exp(-5 * dt);
            d.vx *= f; d.vz *= f; d.wx *= f; d.wy *= f; d.wz *= f;
            // il finit couché à plat
            const flat = (a) => Math.round((a - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
            m.rotation.x += (flat(m.rotation.x) - m.rotation.x) * Math.min(1, dt * 6);
            if (d.vy === 0 && Math.hypot(d.vx, d.vz) < 0.15 && Math.abs(flat(m.rotation.x) - m.rotation.x) < 0.03) d.still = true;
        }
    }
    const now = performance.now();
    for (let i = _k.down.length - 1; i >= 0; i--) {
        const def = _k.down[i];
        if (now - def.since < 25000 || Math.hypot(def.x - px, def.z - pz) < 35) continue;
        def.down = false; def.restore(); _k.down.splice(i, 1);
        for (let j = _k.debris.length - 1; j >= 0; j--) if (_k.debris[j].def === def) { release(_k.debris[j].mesh); _k.debris.splice(j, 1); }
    }
}
window._debugKnock = () => ({ down: _k.down.length, debris: _k.debris.length });
