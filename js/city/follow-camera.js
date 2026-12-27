/**
 * Caméra de poursuite de Bounce City : 360° et haut/bas à la souris ou au doigt, et elle n'entre jamais dans un mur.
 * Le bras de caméra est recalculé à partir du joueur à chaque image (pas de double lissage, donc pas de tremblement) :
 * il se raccourcit d'un coup devant un mur, s'allonge en douceur, et se relève quand la place manque.
 */
const S = { yaw: 0, pitch: 0, boomYaw: null, dist: 8, lift: 0, y: 0, ptr: null, lx: 0, ly: 0, touched: -1e9 };
const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let _bound = false;

export function bindOrbit(dom, isActive) {
    if (_bound || !dom) return; _bound = true;
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', (e) => { if (!isActive() || S.ptr !== null) return; S.ptr = e.pointerId; S.lx = e.clientX; S.ly = e.clientY; S.touched = performance.now(); });
    window.addEventListener('pointermove', (e) => {
        if (S.ptr !== e.pointerId || !isActive()) return;
        S.yaw = wrap(S.yaw - (e.clientX - S.lx) * 0.0055); S.pitch = clamp(S.pitch + (e.clientY - S.ly) * 0.0045, -1.25, 1.1);
        S.lx = e.clientX; S.ly = e.clientY; S.touched = performance.now();
    });
    const up = (e) => { if (S.ptr === e.pointerId) { S.ptr = null; S.touched = performance.now(); } };
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    window.addEventListener('blur', () => { S.ptr = null; });
    dom.addEventListener('contextmenu', (e) => { if (isActive()) e.preventDefault(); });
}

export function resetFollowCamera() { S.yaw = 0; S.pitch = 0; S.boomYaw = null; S.lift = 0; S.ptr = null; }

/** cast(ox, oy, oz, dx, dy, dz, longueur) -> distance libre ; ground(x, z) -> altitude du sol. */
export function updateFollowCamera(cam, pose, spec, dt, speedFrac, cast, ground) {
    const flat = spec.camDist + speedFrac * 1.1, rise = spec.camHeight - 1.35, D = Math.hypot(flat, rise), base = Math.atan2(rise, spec.camDist);
    if (S.boomYaw === null) { S.boomYaw = pose.yaw; S.dist = D; S.y = pose.y; S.lift = 0; }
    // Retour derrière le joueur quand il roule et ne touche plus à la vue
    if (S.ptr === null && Math.abs(pose.speed) > 1 && performance.now() - S.touched > 1200) { const k = Math.exp(-2.4 * dt); S.yaw *= k; S.pitch *= k; }
    S.boomYaw += wrap(pose.yaw - S.boomYaw) * (1 - Math.exp(-7 * dt));
    S.y = Math.abs(pose.y - S.y) > 3 ? pose.y : S.y + (pose.y - S.y) * (1 - Math.exp(-11 * dt));

    const yaw = S.boomYaw + S.yaw, wanted = base + S.pitch, pitch = clamp(wanted, -0.05, 1.32), ox = pose.x, oy = S.y + 1.35, oz = pose.z;
    const probe = (p) => cast(ox, oy, oz, -Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p), D);
    // Pas assez de recul : on monte par-dessus plutôt que de coller au joueur
    const good = D * 0.6; let lift = 0, free = probe(pitch);
    if (free < good) for (const extra of [0.2, 0.4, 0.65, 0.95]) { const p = Math.min(1.32, pitch + extra), f = probe(p); if (f > free + 0.3) { free = f; lift = p - pitch; } if (f >= good) break; }
    S.lift += (lift - S.lift) * (1 - Math.exp(-(lift > S.lift ? 8 : 1.8) * dt));

    const p = Math.min(1.32, pitch + S.lift), room = Math.max(0.7, Math.min(D, probe(p)));
    S.dist = room < S.dist ? room : S.dist + (room - S.dist) * (1 - Math.exp(-3 * dt));
    const x = ox - Math.sin(yaw) * Math.cos(p) * S.dist, z = oz - Math.cos(yaw) * Math.cos(p) * S.dist;
    cam.position.set(x, Math.max(oy + Math.sin(p) * S.dist, ground(x, z) + 0.35), z);
    // Derrière, on regarde un peu devant le joueur ; sur les côtés ou de face, on le regarde lui
    const lead = 2.2 * Math.max(0, Math.cos(S.yaw)) * Math.min(1, S.dist / D), up = Math.max(0, -0.05 - wanted) * 16;
    cam.lookAt(ox + Math.sin(pose.yaw) * lead, oy + up, oz + Math.cos(pose.yaw) * lead);
}
