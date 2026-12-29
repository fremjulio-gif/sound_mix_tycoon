import { THREE } from '../core/libs.js';
import { getStationSpots } from './tram-stations.js';
import { seatsNear } from './terraces.js';
import { addCrowdProps, beginCrowdProps, endCrowdProps, initCrowdProps } from './crowd-props.js';
import { getQualityTier } from '../core/quality.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';

/**
 * Habitants de Bounce City : avatars Microsoft Rocketbox (licence MIT, voir assets/people/LICENSE.txt),
 * animés sur le GPU. Les os de chaque clip sont cuits dans une texture (scripts/convert_rocketbox.py) :
 * un seul appel de rendu par modèle et par niveau de détail, quel que soit le nombre de passants.
 * Ils marchent sur les vrais trottoirs (assets/nantes/walkways.json), traversent, discutent et s'écartent des voitures.
 */
const PEOPLE = ['Female_Adult_01', 'Male_Adult_08', 'Female_Adult_12', 'Male_Adult_04', 'Female_Adult_09', 'Male_Adult_18', 'Female_Adult_05', 'Male_Adult_12', 'Female_Adult_15', 'Male_Adult_07',
    'Female_Adult_06', 'Male_Adult_17', 'Female_Adult_02', 'Male_Adult_14', 'Female_Adult_07', 'Male_Adult_03', 'Female_Adult_17', 'Male_Adult_10', 'Female_Adult_04', 'Male_Adult_13',
    'Female_Adult_03', 'Male_Adult_01', 'Female_Adult_08', 'Male_Adult_02', 'Female_Adult_10', 'Male_Adult_05', 'Female_Adult_11', 'Male_Adult_06', 'Female_Adult_13', 'Male_Adult_09', 'Female_Adult_14', 'Male_Adult_11'];
const COUNT = { low: 26, medium: 60, high: 95, ultra: 140 }, CAP = 40, RADIUS = 115, NEAR = { low: 9, medium: 16, high: 24, ultra: 34 };
const _c = { ready: false, root: null, ground: null, models: [], ways: [], grid: new Map(), ends: new Map(), people: [], riders: [], riderSets: {}, glow: { value: 0.2 }, seed: 7, hubs: [] };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

const rnd = () => { _c.seed = (_c.seed * 1664525 + 1013904223) >>> 0; return _c.seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
/** Voyageurs du tram : {matrix, clip}, placés par tram.js, dessinés avec la foule. */
export function setRiders(list, group = 'tram') { _c.riderSets[group] = list; _c.riders = Object.values(_c.riderSets).flat(); }
export const isCrowdReady = () => _c.ready;
/** Passants en marche, pour que les conducteurs leur cèdent le passage. */
export const getWalkers = () => _c.people.filter((h) => h.live && !h.still);

const SKIN = (rows) => `
attribute vec4 aSkinI; attribute vec4 aSkinW; attribute vec4 aClip; attribute vec4 aClipB; uniform sampler2D uBones;
mat4 boneAt(float b, float row){ int x = int(b) * 3, y = int(row); vec4 a = texelFetch(uBones, ivec2(x, y), 0), c = texelFetch(uBones, ivec2(x + 1, y), 0), d = texelFetch(uBones, ivec2(x + 2, y), 0);
    return mat4(a.x, c.x, d.x, 0.0, a.y, c.y, d.y, 0.0, a.z, c.z, d.z, 0.0, a.w, c.w, d.w, 1.0); }
mat4 pose(float row){ return boneAt(aSkinI.x, row) * aSkinW.x + boneAt(aSkinI.y, row) * aSkinW.y + boneAt(aSkinI.z, row) * aSkinW.z + boneAt(aSkinI.w, row) * aSkinW.w; }
mat4 crowdSkin(){ mat4 m = pose(aClip.x) * (1.0 - aClip.z) + pose(aClip.y) * aClip.z;
    if (aClip.w > 0.01) m = m * (1.0 - aClip.w) + (pose(aClipB.x) * (1.0 - aClipB.z) + pose(aClipB.y) * aClipB.z) * aClip.w; return m; }
`;
function patch(mat, bones, key) {
    mat.onBeforeCompile = (s) => {
        s.uniforms.uBones = { value: bones };
        s.uniforms.uGlow = _c.glow;
        if (key !== 'depth') s.fragmentShader = 'varying float vRide; uniform float uGlow;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vRide * uGlow;'); // éclairage intérieur du tram
        s.vertexShader = (key === 'depth' ? '' : 'varying float vRide;\n') + SKIN() + s.vertexShader
            .replace('#include <beginnormal_vertex>', 'mat4 cSkin = crowdSkin(); vec3 objectNormal = mat3(cSkin) * normal;')
            .replace('#include <begin_vertex>', key === 'depth' ? 'vec3 transformed = (crowdSkin() * vec4(position / 8000.0, 1.0)).xyz;' : 'vec3 transformed = (cSkin * vec4(position / 8000.0, 1.0)).xyz; vRide = aClipB.w;');
    };
    mat.customProgramCacheKey = () => `crowd-${key}`;
    return mat;
}

async function loadModel(name, tl) {
    const [buf, map] = await Promise.all([
        fetch(`./assets/people/${name}.bin`).then((r) => { if (!r.ok) throw new Error(`${name} HTTP ${r.status}`); return r.arrayBuffer(); }),
        tl.loadAsync(`./assets/people/${name}.webp`)
    ]);
    const hl = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    let o = 4 + hl;
    const take = (T, n) => { const a = new T(buf, o, n); o += a.byteLength; o += (4 - (a.byteLength % 4)) % 4; return a; };
    const lods = head.lods.map(({ verts, index }) => {
        const pos = take(Int16Array, verts * 4), nor = take(Int8Array, verts * 4), uv = take(Uint16Array, verts * 2), si = take(Uint8Array, verts * 4), sw = take(Uint8Array, verts * 4), ix = take(Uint16Array, index), g = new THREE.BufferGeometry();
        const it = (a, size, norm) => new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(a, 4), size, 0, norm);
        g.setAttribute('position', it(pos, 3, false)); g.setAttribute('normal', it(nor, 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
        g.setAttribute('aSkinI', new THREE.BufferAttribute(si, 4, false)); g.setAttribute('aSkinW', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(new THREE.BufferAttribute(ix, 1));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
        return g;
    });
    const bones = new THREE.DataTexture(take(Uint16Array, head.rows * head.bones * 12), head.bones * 3, head.rows, THREE.RGBAFormat, THREE.HalfFloatType);
    bones.magFilter = bones.minFilter = THREE.NearestFilter; bones.needsUpdate = true;
    map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const mat = patch(new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.82, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 }), bones, 'std');
    const depth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45 }), bones, 'depth');
    setupMaterialForCsm(mat);
    const insts = lods.map((g, l) => {
        const cg = g, a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
        a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage); cg.setAttribute('aClip', a); cg.setAttribute('aClipB', b);
        const m = new THREE.InstancedMesh(cg, mat, CAP); m.name = `Crowd_${name}_${l}`; m.customDepthMaterial = depth; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false; m.castShadow = l === 0; m.receiveShadow = true; m.count = 0; m.visible = false; _c.root.add(m);
        return { m, a, b };
    });
    return { name, clips: head.clips, insts, female: name[0] === 'F' };
}

const GRID = 40, key = (x, z, g = GRID) => `${Math.floor(x / g)}_${Math.floor(z / g)}`;
function indexWays(raw) {
    for (const r of raw) {
        const pts = []; for (let i = 1; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
        const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const w = { pts, acc, L: acc[acc.length - 1], dy: 0 }; _c.ways.push(w);
        const seen = new Set(); for (const p of pts) { const k = key(p[0], p[1]); if (!seen.has(k)) { seen.add(k); if (!_c.grid.has(k)) _c.grid.set(k, []); _c.grid.get(k).push(w); } }
        for (const end of [0, 1]) { const p = end ? pts[pts.length - 1] : pts[0], k = key(p[0], p[1], 16); if (!_c.ends.has(k)) _c.ends.set(k, []); _c.ends.get(k).push([w, end, p]); }
    }
}
function along(w, s, out) {
    let i = 1; const n = w.acc.length - 1; while (i < n && w.acc[i] < s) i++;
    const a = w.pts[i - 1], b = w.pts[i], l = w.acc[i] - w.acc[i - 1] || 1, t = Math.max(0, Math.min(1, (s - w.acc[i - 1]) / l));
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.dx = (b[0] - a[0]) / l; out.dz = (b[1] - a[1]) / l;
    return out;
}
const _a = { x: 0, z: 0, dx: 0, dz: 0 };

export async function loadCrowd(root, ground, hubs) {
    _c.root = root; _c.ground = ground; _c.hubs = hubs || [];
    initCrowdProps(root);
    try {
        const ways = await fetch('./assets/nantes/walkways.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
        indexWays(ways);
        const tl = new THREE.TextureLoader(), list = getQualityTier() === 'low' ? PEOPLE.slice(0, 10) : PEOPLE;
        for (let i = 0; i < list.length; i += 4) _c.models.push(...await Promise.all(list.slice(i, i + 4).map((n) => loadModel(n, tl))));
        _c.ready = true;
    } catch (err) { console.warn('[Foule] avatars indisponibles, piétons d\'origine conservés :', err); }
    return _c.ready;
}

function setClip(h, name) {
    if (!h.model.clips[name]) name = name === 'run' ? 'walk2' : (name.startsWith('walk') ? 'walk' : 'idle');
    if (h.clip === name) return;
    h.prev = h.clip; h.prevF = h.f; h.fade = 1; h.clip = name; h.f = rnd() * h.model.clips[name].frames;
}
/** Place un habitant : passant sur un trottoir, ou membre d'un petit groupe qui discute sur une place. */
function spawn(h, x, z, near) {
    const lo = near ? 6 : RADIUS * 0.55;
    h.seat = null; h.scare = 0; h.fx = undefined; h.cheer = 0; h.wave = 0; h.model = h.model || pick(_c.models); h.k = 0.95 + rnd() * 0.09; h.fade = 0; h.clip = null; h.dodge = 0; h.wait = 0; h.goal = null; h.leader = null; h.still = false; h.spot = null; h.lift = 0;
    for (let t = 0; t < 14; t++) {
        const a = rnd() * 6.283, r = lo + rnd() * (RADIUS - lo - 6), cell = _c.grid.get(key(x + Math.cos(a) * r, z + Math.sin(a) * r));
        if (!cell) continue;
        const w = pick(cell); let s = rnd() * w.L; along(w, s, _a); const d = Math.hypot(_a.x - x, _a.z - z);
        if (d < lo || d > RADIUS - 3) continue;
        Object.assign(h, { way: w, s, dir: rnd() < 0.5 ? 1 : -1, off: (rnd() - 0.5) * 0.7, x: _a.x, z: _a.z, live: true, yaw: 0 });
        h.yaw = Math.atan2(_a.dx * h.dir, _a.dz * h.dir);
        const c = rnd(); h.gait = c < 0.55 ? 'walk' : (c < 0.86 ? 'walk2' : 'walkphone'); h.pace = 0.92 + rnd() * 0.28;
        h.bag = rnd() < 0.3 ? 1 + Math.floor(rnd() * 6) : 0; h.dog = h.gait !== 'walkphone' && rnd() < 0.12 ? 1 + Math.floor(rnd() * 15) : 0; h.phase = rnd() * 6.28; h.solo = false;
        setClip(h, h.gait); h.fade = 0;
        return true;
    }
    h.live = false; return false;
}
function group(x, z, free) { // 2 ou 3 personnes face à face
    const n = 2 + (rnd() < 0.35 ? 1 : 0); if (free.length < n) return;
    const hub = _c.hubs.filter(([a, b]) => { const d = Math.hypot(a - x, b - z); return d < RADIUS - 25; }); if (!hub.length) return;
    const [hx, hz] = pick(hub), a = rnd() * 6.283, r = 7 + rnd() * 12, cx = hx + Math.cos(a) * r, cz = hz + Math.sin(a) * r, a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) {
        const h = free.pop(), b = a0 + i / n * 6.283; h.model = h.model || pick(_c.models); h.seat = null; h.scare = 0; h.fx = undefined; h.swap = 4 + rnd() * 7;
        Object.assign(h, { live: true, still: true, k: 0.95 + rnd() * 0.09, x: cx + Math.cos(b) * 0.62, z: cz + Math.sin(b) * 0.62, yaw: Math.atan2(-Math.cos(b), -Math.sin(b)), wait: 0, dodge: 0, way: null, spot: null, lift: 0, fade: 0, clip: null, swap: 3 + rnd() * 6 });
        h.bag = rnd() < 0.2 ? 1 + Math.floor(rnd() * 6) : 0; h.dog = 0; h.phase = rnd() * 6.28; h.solo = false;
        setClip(h, i === 0 ? 'talk' : 'idle'); h.fade = 0;
    }
}

/** Part des places assises occupées selon l'heure : déjeuner et apéritif remplissent les terrasses. */
function sitShare(hour, rain) {
    const k = hour >= 12 && hour < 14.5 ? 0.8 : (hour >= 17 && hour < 21.5 ? 0.75 : (hour >= 9 && hour < 12 ? 0.3 : (hour >= 14.5 && hour < 17 ? 0.4 : (hour >= 21.5 && hour < 23.5 ? 0.3 : 0.04))));
    return k * (1 - 0.9 * rain);
}
/** Installe des habitants aux terrasses et sur les bancs proches. */
function sitDown(x, z, free, want, hour, rain) {
    for (const h of _c.people) if (h.live && h.seat && h.seat.taken !== h) h.live = false;
    const seats = seatsNear(x, z, RADIUS * 0.7); if (!seats.length) return;
    let busy = 0; for (const s of seats) { if (s.taken && (!s.taken.live || s.taken.seat !== s)) s.taken = null; if (s.taken) busy++; }
    const goal = Math.min(Math.round(seats.length * sitShare(hour, rain)), Math.round(want * 0.4));
    if (busy > goal + 3) { const s = seats.find((q) => q.taken && Math.hypot(q.x - x, q.z - z) > 30); if (s) { s.taken.live = false; s.taken = null; } return; }
    const open = seats.filter((s) => !s.taken).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (let n = busy; n < goal && free.length && open.length; n++) {
        const s = open.splice(Math.floor(rnd() * Math.min(open.length, 24)), 1)[0], h = free.pop(); h.model = h.model || pick(_c.models); s.taken = h; h.scare = 0; h.fx = undefined;
        Object.assign(h, { live: true, still: true, seat: s, spot: null, k: 0.95 + rnd() * 0.07, x: s.x, z: s.z, yaw: s.yaw, wait: 0, dodge: 0, way: null, lift: s.lift, fade: 0, clip: null, swap: 1e9, bag: 0, dog: 0, solo: false, cheer: 0, wave: 0 }); setClip(h, 'sit'); h.fade = 0;
    }
}

/** Voyageurs qui attendent sur les quais proches. */
function waitTram(x, z, free) {
    const open = getStationSpots().filter((s) => Math.hypot(s[0] - x, s[1] - z) < RADIUS - 10 && !_c.people.some((h) => h.live && h.spot === s)); if (!open.length || !free.length) return;
    const s = pick(open), h = free.pop(); h.model = h.model || pick(_c.models); h.seat = null; h.scare = 0; h.fx = undefined;
    Object.assign(h, { live: true, still: true, spot: s, k: 0.95 + rnd() * 0.09, x: s[0], z: s[1], yaw: s[2], wait: 0, dodge: 0, way: null, lift: s[3], fade: 0, clip: null, swap: 3 + rnd() * 8, bag: rnd() < 0.3 ? 1 + Math.floor(rnd() * 6) : 0, dog: 0, phase: rnd() * 6.28, solo: true, cheer: 0, wave: 0 });
    setClip(h, ['idle', 'look', 'phone'][Math.floor(rnd() * 3)]); h.fade = 0;
}

function nextWay(h) {
    const p = h.dir > 0 ? h.way.pts[h.way.pts.length - 1] : h.way.pts[0], cand = [];
    const i = Math.floor(p[0] / 16), j = Math.floor(p[1] / 16);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const e of _c.ends.get(`${i + a}_${j + b}`) || []) {
        if (e[0] !== h.way && Math.hypot(e[2][0] - p[0], e[2][1] - p[1]) < 13) cand.push(e);
    }
    if (!cand.length || rnd() < 0.12) { h.dir = -h.dir; return; }
    const [w, end, q] = pick(cand); h.goal = q; h.way = w; h.dir = end ? -1 : 1; h.s = end ? w.L : 0;
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 5) h.wait = rnd() * 2.5; // on regarde avant de traverser
}

function step(h, dt, player) {
    const C = h.model.clips, px = player ? player.x - h.x : 99, pz = player ? player.z - h.z : 99, pd = Math.hypot(px, pz), fast = player && player.vehicle !== 'foot' && player.speedKmh > 14;
    let vx = 0, vz = 0, moving = false;
    // quelqu'un à table voit foncer un véhicule : il se lève et s'écarte
    if (h.seat && fast && pd < 3 + player.speedKmh / 9) { h.seat = null; h.lift = 0; h.still = true; h.fade = 0; h.scare = 2.2; h.fx = -px / (pd || 1); h.fz = -pz / (pd || 1); }
    if (h.scare > 0) {
        h.scare -= dt;
        if (h.scare > 1.0 && h.fx !== undefined) { vx = h.fx * 3.2; vz = h.fz * 3.2; moving = true; setClip(h, 'run'); }
        else { // il se retourne et proteste
            setClip(h, 'talk'); h.yaw += wrap(Math.atan2(px, pz) - h.yaw) * Math.min(1, dt * 7);
            if (h.scare <= 0) h.fx = undefined;
        }
    } else if (!h.seat && player && player.stunt && pd < 30 && !(h.cheer > 0)) { h.cheer = 2.2 + rnd() * 1.5; } // un saut : on applaudit
    else if (h.cheer > 0) { h.cheer -= dt; setClip(h, 'clap'); h.yaw += wrap(Math.atan2(px, pz) - h.yaw) * Math.min(1, dt * 5); }
    else if (h.wave > 0) { h.wave -= dt; setClip(h, 'wave'); h.yaw += wrap(Math.atan2(px, pz) - h.yaw) * Math.min(1, dt * 5); }
    else if (!h.seat && player && player.vehicle === 'foot' && pd > 1.6 && pd < 4.5 && !(h.greeted > 0) && rnd() < dt * 0.05) { h.wave = 1.8; h.greeted = 40; }
    else if (h.still) {
        h.swap -= dt;
        if (h.swap < 0) { h.swap = 4 + rnd() * 7; const pool = h.solo ? ['idle', 'look', 'phone', 'phone'] : ['talk', 'idle', 'talk', 'look']; setClip(h, pool[Math.floor(rnd() * pool.length)]); }
        else if (h.clip === 'clap' || h.clip === 'wave' || h.clip === 'run') setClip(h, 'idle');
    } else if (pd < 1.5 && !fast) { setClip(h, 'idle'); h.wait = 0.6; h.yaw += wrap(Math.atan2(px, pz) - h.yaw) * Math.min(1, dt * 4); }
    else if (h.wait > 0) { h.wait -= dt; setClip(h, 'idle'); }
    else {
        setClip(h, h.gait); moving = true;
        const v = C[h.gait].speed * h.pace * h.k; let tx, tz;
        if (h.goal) { tx = h.goal[0]; tz = h.goal[1]; if (Math.hypot(tx - h.x, tz - h.z) < 0.6) h.goal = null; }
        if (!h.goal) {
            h.s += h.dir * v * dt; if (h.s <= 0 || h.s >= h.way.L) { h.s = Math.max(0, Math.min(h.way.L, h.s)); nextWay(h); }
            const s = Math.max(0, Math.min(h.way.L, h.s + h.dir * 0.9)); along(h.way, s, _a); tx = _a.x - _a.dz * h.off; tz = _a.z + _a.dx * h.off;
        }
        const d = Math.hypot(tx - h.x, tz - h.z) || 1, step = Math.min(d, v * 1.0); vx = (tx - h.x) / d * step; vz = (tz - h.z) / d * step;
    }
    if (fast && !h.seat && pd < 4 + player.speedKmh / 6) { // un véhicule arrive : bond de côté, d'autant plus tôt qu'il va vite
        const f = [Math.sin(player.yaw), Math.cos(player.yaw)], ahead = -(px * f[0] + pz * f[1]), lat = -px * f[1] + pz * f[0];
        if (ahead > -1.5 && Math.abs(lat) < 2.6) {
            const s = lat >= 0 ? 1 : -1, k = Math.min(6.5, 2.8 + player.speedKmh / 22);
            h.fx = f[1] * s; h.fz = -f[0] * s; h.scare = Math.max(h.scare || 0, 1.5);
            vx = h.fx * k; vz = h.fz * k; moving = true; setClip(h, 'run');
        }
    }
    if (h.greeted > 0) h.greeted -= dt;
    h.moving = vx * vx + vz * vz > 0.05;
    h.x += vx * dt; h.z += vz * dt;
    if (player && !h.seat) { const room = player.vehicle === 'foot' ? 0.75 : 1.7, dx = h.x - player.x, dz = h.z - player.z, d = Math.hypot(dx, dz); if (d < room && d > 1e-3) { h.x = player.x + dx / d * room; h.z = player.z + dz / d * room; } }
    if (moving && vx * vx + vz * vz > 0.01) h.yaw += wrap(Math.atan2(vx, vz) - h.yaw) * Math.min(1, dt * 6);
    const c = C[h.clip], rate = c.speed ? Math.min(2, Math.hypot(vx, vz) / (c.speed * h.k)) : 1;
    h.f = (h.f + dt * c.frames / c.dur * (c.speed ? Math.max(0.25, rate) : 1)) % c.frames;
    if (h.fade > 0) h.fade = Math.max(0, h.fade - dt / 0.28);
}
const wrap = (a) => { a = (a + Math.PI) % 6.283185; return (a < 0 ? a + 6.283185 : a) - Math.PI; };

export function tickCrowd(dt, player, view, weather) {
    if (!_c.ready) return;
    const q = getQualityTier(), w = getDayWeights(weather.hour), late = weather.hour >= 23 || weather.hour < 6;
    _c.glow.value = 0.14 + 0.5 * Math.min(1, w.night + w.golden * 0.6);
    const want = Math.round(COUNT[q] * (late ? 0.3 : 0.62 * w.night + w.golden + w.day) * (1 - 0.35 * weather.rain));
    while (_c.people.length < want) _c.people.push({ live: false, model: null });
    const cx = view.x, cz = view.z, first = !_c.people.some((h) => h.live && Math.hypot(h.x - cx, h.z - cz) < RADIUS), free = [];
    _c.people.forEach((h, i) => {
        if (h.live && Math.hypot(h.x - cx, h.z - cz) > RADIUS) h.live = false;
        if (i >= want) { h.live = h.live && !first && Math.hypot(h.x - cx, h.z - cz) < 40; return; }
        if (!h.live) free.push(h);
    });
    if (free.length) {
        if (first || (_c.sitAt = (_c.sitAt || 0) - dt) < 0) { _c.sitAt = 0.8; sitDown(cx, cz, free, want, weather.hour, weather.rain); }
        const standing = _c.people.filter((h) => h.live && h.still && !h.seat).length;
        if (standing < want * 0.22) for (let g = 0; g < (first ? 6 : 1); g++) group(cx, cz, free);
        const waiting = _c.people.filter((h) => h.live && h.spot).length; for (let g = waiting; g < Math.min(want * 0.16, 14) && g < waiting + (first ? 14 : 1); g++) waitTram(cx, cz, free);
        for (const h of first ? free : free.slice(0, 6)) spawn(h, cx, cz, first);
    }
    for (const m of _c.models) for (const I of m.insts) I.n = 0;
    beginCrowdProps(); const now = performance.now() / 1000;
    const near = NEAR[q], cam = globalThis.camera, fw = cam ? cam.getWorldDirection(_s) : null, fx = fw ? fw.x : 0, fz = fw ? fw.z : 0;
    for (const h of _c.people) {
        if (!h.live) continue;
        step(h, dt, player);
        const dx = h.x - (cam ? cam.position.x : cx), dz = h.z - (cam ? cam.position.z : cz), d = Math.hypot(dx, dz);
        if (d > 12 && dx * fx + dz * fz < -0.1 * d) continue; // derrière la caméra
        const I = h.model.insts[d < near ? 0 : 1]; if (I.n >= CAP) continue;
        const i = I.n++, C = h.model.clips, c = C[h.clip], f0 = Math.floor(h.f), o = i * 4, A = I.a.array, B = I.b.array;
        A[o] = c.row + f0; A[o + 1] = c.row + (f0 + 1) % c.frames; A[o + 2] = h.f - f0; A[o + 3] = 0; B[o + 3] = 0;
        if (h.fade > 0 && h.prev) { const p = C[h.prev], g = Math.floor(h.prevF) % p.frames; A[o + 3] = h.fade; B[o] = p.row + g; B[o + 1] = p.row + (g + 1) % p.frames; B[o + 2] = h.prevF - Math.floor(h.prevF); }
        _p.set(h.x, _c.ground(h.x, h.z) + (h.way ? h.way.dy : (h.lift || 0)), h.z); _q.setFromAxisAngle(_up, h.yaw); _s.setScalar(h.k); _m.compose(_p, _q, _s); I.m.setMatrixAt(i, _m);
        if (d < 85) addCrowdProps(h, _p.x, _p.y, _p.z, now);
    }
    for (const r of _c.riders) {
        r.model = r.model || pick(_c.models); const C = r.model.clips, c = C[r.clip] || C.idle; r.f = ((r.f ?? rnd() * c.frames) + dt * c.frames / c.dur) % c.frames;
        _p.setFromMatrixPosition(r.matrix); const I = r.model.insts[cam && _p.distanceTo(cam.position) < near * 0.7 ? 0 : 1]; if (I.n >= CAP) continue;
        const i = I.n++, o = i * 4, f0 = Math.floor(r.f), A = I.a.array; A[o] = c.row + f0; A[o + 1] = c.row + (f0 + 1) % c.frames; A[o + 2] = r.f - f0; A[o + 3] = 0; I.b.array[o + 3] = r.outside ? 0 : 1;
        I.m.setMatrixAt(i, r.matrix);
    }
    for (const m of _c.models) for (const I of m.insts) {
        I.m.count = I.n; I.m.visible = I.n > 0; if (!I.n) continue;
        I.m.instanceMatrix.needsUpdate = I.a.needsUpdate = I.b.needsUpdate = true;
    }
    endCrowdProps();
}
window._debugCrowd = () => ({ ready: _c.ready, live: _c.people.filter((h) => h.live).length, still: _c.people.filter((h) => h.live && h.still).length, chiens: _c.people.filter((h) => h.live && h.dog).length, sacs: _c.people.filter((h) => h.live && h.bag).length, gestes: _c.people.filter((h) => h.live).reduce((o, h) => { o[h.clip] = (o[h.clip] || 0) + 1; return o; }, {}), ways: _c.ways.length, near: _c.people.filter((h) => h.live).slice(0, 5).map((h) => [Math.round(h.x), Math.round(h.z), h.clip]) });
