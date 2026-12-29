/**
 * Tremplins de chantier cachés dans la ville : une rampe en platelage, chevrons jaunes et noirs.
 * Ils ajoutent leur hauteur au sol roulable du joueur ; par les côtés ou l'arrière, ce sont des murs.
 */
import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

export const RAMP_LEN = 6.5, RAMP_W = 3.6, RAMP_H = 1.15;
/** x, z du pied de la rampe, yaw du sens de montée. */
export const RAMPS = [ // [x, z, yaw] : emplacements dégagés sur 30 m avant et après
    [-930, 690, 0], [-540, 877, 1.57], [-308, 818, 0], [-453, 237, 5.5], [681, -357, 3.14], [108, -951, 0.79]
];
const _r = { list: [] };

function local(r, x, z) { const dx = x - r.x, dz = z - r.z; return [dx * r.fx + dz * r.fz, dx * r.fz - dz * r.fx]; }

/** Hauteur ajoutée au sol par un tremplin. */
export function rampHeight(x, z) {
    for (const r of _r.list) {
        if (Math.abs(x - r.x) > 8 || Math.abs(z - r.z) > 8) continue;
        const [u, v] = local(r, x, z);
        if (u >= 0 && u <= RAMP_LEN && Math.abs(v) <= RAMP_W / 2) return u / RAMP_LEN * RAMP_H;
    }
    return 0;
}

/** Repousse ce qui heurte le flanc ou le dos d'un tremplin ; lift = hauteur au-dessus du sol naturel. */
export function pushOutOfRamps(x, z, radius, lift) {
    for (const r of _r.list) {
        if (Math.abs(x - r.x) > 10 || Math.abs(z - r.z) > 10) continue;
        const [u, v] = local(r, x, z), rad = radius * 0.6;
        if (u < -rad || u > RAMP_LEN + rad || Math.abs(v) > RAMP_W / 2 + rad) continue;
        const height = Math.max(0, Math.min(1, u / RAMP_LEN)) * RAMP_H;
        if (height - lift < 0.34) continue;
        const eu = RAMP_LEN + rad - u, ev = RAMP_W / 2 + rad - Math.abs(v);
        const nu = eu < ev ? u + eu : u, nv = eu < ev ? v : v + Math.sign(v || 1) * ev;
        return { x: r.x + r.fx * nu + r.fz * nv, z: r.z + r.fz * nu - r.fx * nv };
    }
    return null;
}

function chevrons() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#8d8f91'; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 2600; i++) { g.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.07)'; g.fillRect(Math.random() * 256, Math.random() * 512, 2, 5); }
    g.fillStyle = '#e8b81a';
    for (const y of [90, 230, 370]) { g.beginPath(); g.moveTo(40, y + 70); g.lineTo(128, y); g.lineTo(216, y + 70); g.lineTo(216, y + 108); g.lineTo(128, y + 40); g.lineTo(40, y + 108); g.closePath(); g.fill(); }
    for (let y = 0; y < 512; y += 44) for (const x of [0, 236]) { g.fillStyle = '#e8b81a'; g.fillRect(x, y, 20, 22); g.fillStyle = '#16181a'; g.fillRect(x, y + 22, 20, 22); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildRamps(root, ground) {
    const top = new THREE.MeshStandardMaterial({ map: chevrons(), roughness: 0.62, metalness: 0.35 });
    const side = new THREE.MeshStandardMaterial({ color: '#c9551f', roughness: 0.55, metalness: 0.4 });
    [top, side].forEach(setupMaterialForCsm);
    const hw = RAMP_W / 2, L = RAMP_LEN, H = RAMP_H;
    for (const [x, z, yaw] of RAMPS) {
        const r = { x, z, yaw, fx: Math.sin(yaw), fz: Math.cos(yaw) };
        _r.list.push(r);
        // platelage : le sol naturel est suivi à chaque extrémité
        const y0 = ground(x, z), y1 = ground(x + r.fx * L, z + r.fz * L);
        const T = new THREE.BufferGeometry();
        T.setAttribute('position', new THREE.Float32BufferAttribute([-hw, 0.015, 0, hw, 0.015, 0, hw, y1 - y0 + H, L, -hw, y1 - y0 + H, L], 3));
        T.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        T.setIndex([0, 2, 1, 0, 3, 2]); T.computeVertexNormals();
        const S = new THREE.BufferGeometry(), d = y1 - y0;
        S.setAttribute('position', new THREE.Float32BufferAttribute([
            -hw, 0, 0, -hw, d - 0.1, L, -hw, d + H, L, // flancs
            hw, 0, 0, hw, d + H, L, hw, d - 0.1, L,
            -hw, d - 0.1, L, hw, d + H, L, -hw, d + H, L, -hw, d - 0.1, L, hw, d - 0.1, L, hw, d + H, L // dos
        ], 3));
        S.computeVertexNormals();
        const g = new THREE.Group(); g.name = 'Tremplin'; g.position.set(x, y0, z); g.rotation.y = yaw; g.userData.dynamic = true;
        for (const [geo, mat] of [[T, top], [S, side]]) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; m.userData.dynamic = true; g.add(m); }
        root.add(g);
    }
}
