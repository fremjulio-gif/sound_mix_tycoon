/**
 * Conduite « réaliste accessible » et gravité : moteur, freinage, adhérence, frein à main, pentes,
 * suspensions, décollages et réceptions. Calcul pur : la scène, les collisions et les sons sont ailleurs.
 * Repère : yaw = 0 regarde vers +Z ; l'axe latéral est le +X local du véhicule.
 */
const G = 9.81;
/** vMax m/s, a m/s² au démarrage, brake m/s², wb empattement, track voie, steer braquage max, grip latéral m/s². */
export const DRIVE = {
    car: { vMax: 40, a: 6.0, brake: 10.5, rev: 8, wb: 2.82, track: 1.62, steer: 0.60, grip: 10.5, turn: 9.5, roll: 0.20, drag: 0.0012, body: 0.0065 },
    bike: { vMax: 11.5, a: 3.4, brake: 6.5, rev: 2, wb: 1.20, track: 0.5, steer: 0.60, grip: 8, turn: 6.5, roll: 0.12, drag: 0.006, body: 0 },
    scooter: { vMax: 9, a: 3.0, brake: 5.5, rev: 2, wb: 0.90, track: 0.4, steer: 0.62, grip: 7.5, turn: 5.5, roll: 0.14, drag: 0.008, body: 0 }
};

const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
/** Ramène v vers 0 sans jamais changer de signe. */
const toward0 = (v, k) => (v > 0 ? Math.max(0, v - k) : Math.min(0, v + k));

export function makeBody() {
    return { vx: 0, vz: 0, vy: 0, air: false, airTime: 0, steer: 0, support: 0, spring: 0, springV: 0, pitch: 0, roll: 0, fwd: 0, lat: 0, skid: 0, latAcc: 0, accel: 0 };
}
export function resetBody(b, y) { Object.assign(b, makeBody(), { support: y }); }

/**
 * Vitesse et cap d'un véhicule. pose {x, z, yaw} est modifié (cap seulement) ; la position est avancée par l'appelant.
 * input {throttle -1..1, steer -1..1, hand, boost} ; env {slope (montée > 0), wet 0..1}
 */
export function driveVehicle(b, pose, kind, input, env, dt) {
    const s = DRIVE[kind], grip = 1 - 0.32 * env.wet;
    let fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
    let vf = b.vx * fx + b.vz * fz;
    b.steer += (input.steer - b.steer) * ease(input.steer ? 7 : 11, dt);

    if (!b.air) {
        // braquage limité par l'adhérence : plus on va vite, plus le rayon de virage s'allonge
        const wheel = b.steer * s.steer / (1 + Math.pow(Math.abs(vf) / 22, 2));
        let w = vf / s.wb * Math.tan(wheel);
        const lim = s.turn * grip / Math.max(3, Math.abs(vf));
        w = clamp(w, -lim, lim);
        if (input.hand && kind === 'car') w += b.steer * 1.5 * clamp(vf / 9, -1, 1);
        pose.yaw += w * dt;
    } else pose.yaw += b.steer * 0.25 * dt;

    fx = Math.sin(pose.yaw); fz = Math.cos(pose.yaw);
    const lx = fz, lz = -fx;
    vf = b.vx * fx + b.vz * fz;
    let vl = b.vx * lx + b.vz * lz;
    const before = vf;

    if (!b.air) {
        const top = s.vMax * (input.boost ? 1.22 : 1), power = s.a * (input.boost ? 1.35 : 1);
        if (input.throttle > 0) {
            if (vf < -0.4) vf = Math.min(0, vf + s.brake * grip * dt);
            else vf += power * input.throttle * Math.max(0, 1 - Math.pow(Math.max(0, vf) / top, 2)) * dt;
        } else if (input.throttle < 0) {
            if (vf > 0.4) vf = Math.max(0, vf + s.brake * input.throttle * 1.3 * grip * dt);
            else vf = Math.max(-s.rev, vf + input.throttle * s.a * 0.6 * dt);
        }
        if (input.hand) vf = toward0(vf, (kind === 'car' ? 4.5 : 5) * grip * dt);
        // pente, roulement et air ; à l'arrêt sans commande, le véhicule tient tout seul
        const parked = !input.throttle && Math.abs(vf) < 0.9;
        if (parked) vf = toward0(vf, 4 * dt);
        else {
            vf -= G * clamp(env.slope, -0.3, 0.3) * dt;
            vf = toward0(vf, (s.roll + s.drag * vf * vf + (input.throttle ? 0 : 0.6)) * dt);
        }
        // adhérence : le glissement latéral ne s'annule qu'à la force que les pneus peuvent fournir
        const maxLat = s.grip * grip * (input.hand && kind === 'car' ? 0.28 : 1) * dt;
        const kill = clamp(-vl, -maxLat, maxLat);
        vl += kill;
        vl *= Math.exp(-(input.hand ? 0.3 : 2.5) * dt);
        b.latAcc += (kill / dt - b.latAcc) * ease(8, dt);
    } else {
        vf = toward0(vf, 0.0006 * vf * vf * dt);
        b.latAcc *= Math.exp(-6 * dt);
    }

    b.accel += ((vf - before) / dt - b.accel) * ease(10, dt);
    b.vx = fx * vf + lx * vl;
    b.vz = fz * vf + lz * vl;
    b.fwd = vf;
    b.lat = vl;
    b.skid = b.air ? 0 : clamp((Math.abs(vl) - 0.8) / 4 + (input.hand && Math.abs(vf) > 5 ? 0.5 : 0), 0, 1);
}

/** Déplacement à pied : on va où l'on regarde, avec un peu d'inertie ; en l'air on garde son élan. */
export function walk(b, pose, input, dt) {
    pose.yaw += input.steer * 3.4 * dt;
    const want = input.throttle > 0 ? (input.boost ? 6.6 : 3.3) * input.throttle : input.throttle * 2.6;
    let vf = b.vx * Math.sin(pose.yaw) + b.vz * Math.cos(pose.yaw);
    if (!b.air) vf += clamp(want - vf, -16 * dt, 11 * dt);
    b.vx = Math.sin(pose.yaw) * vf;
    b.vz = Math.cos(pose.yaw) * vf;
    b.fwd = vf; b.lat = 0; b.skid = 0; b.latAcc = 0; b.accel = 0; b.steer = input.steer;
}

export function jump(b, v = 4.3) {
    if (b.air) return false;
    b.air = true; b.airTime = 0; b.vy = v;
    return true;
}

/**
 * Gravité : suit le sol, décolle quand le sol se dérobe plus vite qu'une chute, et retombe.
 * ground(x, z) donne la hauteur roulable. Renvoie {landed: vitesse d'impact, bump: hauteur de marche franchie}.
 */
export function vertical(b, pose, kind, ground, dt) {
    const s = DRIVE[kind], out = { landed: 0, bump: 0 };
    const fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw), half = s ? s.wb / 2 : 0.25, side = s ? s.track / 2 : 0.2;
    const hc = ground(pose.x, pose.z);
    const hf = ground(pose.x + fx * half, pose.z + fz * half), hr = ground(pose.x - fx * half, pose.z - fz * half);
    const support = s ? Math.max(hc, (hf + hr) / 2) : hc;
    const rise = support - b.support;
    const speed = Math.hypot(b.vx, b.vz);

    if (!b.air) {
        const predicted = pose.y + b.vy * dt - 0.5 * G * dt * dt;
        if (s && speed > 4 && support < predicted - 0.035) {
            b.air = true; b.airTime = 0; pose.y = predicted; b.vy -= G * dt;
        } else {
            const raw = clamp(rise / dt, -speed * 0.3 - 0.4, speed * 0.3 + 0.4);
            b.vy += (raw - b.vy) * ease(12, dt);
            pose.y = support;
            if (s && Math.abs(rise) > 0.05 && speed > 1) out.bump = rise;
        }
    } else {
        b.airTime += dt;
        pose.y += b.vy * dt - 0.5 * G * dt * dt;
        b.vy -= G * dt;
        if (pose.y <= support) {
            // vitesse d'écrasement : la chute, moins la pente qui accompagne la réception
            out.landed = Math.max(0, -b.vy + Math.min(0, rise / dt) * 0.6);
            pose.y = support; b.air = false; b.vy = 0;
        }
    }
    b.support = support;

    // assiette de la caisse : relief, transfert de charge et roulis
    let pitch, roll;
    if (!s) { pitch = 0; roll = 0; }
    else if (b.air) {
        pitch = clamp(-Math.atan2(b.vy, Math.max(6, speed)) * 0.7, -0.3, 0.3); roll = 0;
    } else {
        const lx = fz, lz = -fx;
        const hl = ground(pose.x + lx * side, pose.z + lz * side), hm = ground(pose.x - lx * side, pose.z - lz * side);
        pitch = -Math.atan((hf - hr) / s.wb) - clamp(b.accel * (s.body ? 0.0045 : 0.002), -0.045, 0.04);
        roll = Math.atan((hl - hm) / s.track) * (s.body ? 1 : 0.35) - (s.body ? clamp(b.latAcc * s.body, -0.06, 0.06) : 0);
    }
    b.pitch += (clamp(pitch, -0.4, 0.4) - b.pitch) * ease(b.air ? 2.5 : 11, dt);
    b.roll += (clamp(roll, -0.3, 0.3) - b.roll) * ease(9, dt);

    // suspensions : un ressort amorti, secoué par les marches et les réceptions
    if (out.landed > 1) b.springV -= Math.min(1.6, out.landed * 0.22);
    if (out.bump) b.springV += clamp(out.bump * 4, -0.5, 0.5);
    b.springV += (-160 * b.spring - 13 * b.springV) * dt;
    b.spring = clamp(b.spring + b.springV * dt, -0.09, 0.09);
    return out;
}

/** Choc : la composante de vitesse dirigée dans l'obstacle rebondit. Renvoie la vitesse d'impact. */
export function impact(b, nx, nz, bounce = 0.18) {
    const vn = b.vx * nx + b.vz * nz;
    if (vn >= 0) return 0;
    b.vx -= (1 + bounce) * vn * nx;
    b.vz -= (1 + bounce) * vn * nz;
    // frottement le long de l'obstacle, plus fort quand le choc est franc
    const k = 1 - Math.min(0.3, -vn * 0.02);
    b.vx *= k; b.vz *= k;
    return -vn;
}
