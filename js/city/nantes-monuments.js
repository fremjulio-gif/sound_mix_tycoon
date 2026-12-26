import { THREE } from '../core/libs.js';
import { getPaving } from './city-materials.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { setMonumentNight, tickMonumentWater } from './monument-kit.js';
import { buildBiscuitTower, buildBourse, buildCastle, buildCathedral, buildCrane, buildFountain, buildNefs, buildTheatre } from './monuments-detail.js';
import { buildTour, setTourNight } from './tour-bretagne.js';

export const NANTES_ORIGIN_L93 = Object.freeze({ x: 355250.0, y: 6689100.0 });

const L93_CONST = {
    E: 0.0818191910428158,
    N: 0.7256077650532670,
    C: 11754255.426096,
    XS: 700000.0,
    YS: 12655612.049876,
    LON0: (3.0 * Math.PI) / 180
};

export function wgs84ToLocal(lonDeg, latDeg) {
    const lon = (lonDeg * Math.PI) / 180;
    const lat = (latDeg * Math.PI) / 180;
    const s = Math.sin(lat);
    const L = 0.5 * Math.log((1 + s) / (1 - s)) - (L93_CONST.E / 2) * Math.log((1 + L93_CONST.E * s) / (1 - L93_CONST.E * s));
    const r = L93_CONST.C * Math.exp(-L93_CONST.N * L);
    const gamma = L93_CONST.N * (lon - L93_CONST.LON0);
    const lx = L93_CONST.XS + r * Math.sin(gamma);
    const ly = L93_CONST.YS - r * Math.cos(gamma);
    return {
        x: lx - NANTES_ORIGIN_L93.x,
        z: -(ly - NANTES_ORIGIN_L93.y)
    };
}

const _monumentColliders = [];
const _bridgeDecks = [];
const _monumentAviationLights = [];
const _monumentUplightSpots = [];
let _elephantGroup = null;
let _nearestMonumentLight = null;
let _stoneTexCache = null;

function getMonumentStonePair(baseHex, lineHex, repX = 4, repY = 4) {
    const key = `pair_${baseHex}_${lineHex}_${repX}_${repY}`;
    if (_stoneTexCache && _stoneTexCache[key]) return _stoneTexCache[key];
    if (!_stoneTexCache) _stoneTexCache = {};
    const S = 512;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const b = document.createElement('canvas'); b.width = S; b.height = S;
    const ctx = c.getContext('2d');
    const bCtx = b.getContext('2d');
    ctx.fillStyle = baseHex; ctx.fillRect(0, 0, S, S);
    bCtx.fillStyle = 'rgb(156,156,156)'; bCtx.fillRect(0, 0, S, S);

    const rowH = 32; // 16 fine stone courses
    const blockW = 64;
    ctx.strokeStyle = lineHex; ctx.lineWidth = 1.6;
    bCtx.strokeStyle = 'rgb(92,92,92)'; bCtx.lineWidth = 2.0;
    for (let y = 0; y < S; y += rowH) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
        bCtx.beginPath(); bCtx.moveTo(0, y); bCtx.lineTo(S, y); bCtx.stroke();
        const off = (Math.floor(y / rowH) % 2) * (blockW * 0.5);
        for (let x = -blockW; x < S + blockW; x += blockW) {
            ctx.beginPath(); ctx.moveTo(x + off, y); ctx.lineTo(x + off, y + rowH); ctx.stroke();
            bCtx.beginPath(); bCtx.moveTo(x + off, y); bCtx.lineTo(x + off, y + rowH); bCtx.stroke();
            const v = (((x * 13 + y * 7) % 13) - 6) * 2.2;
            ctx.fillStyle = v > 0 ? `rgba(255,252,244,${v / 255})` : `rgba(20,16,12,${-v / 255})`;
            ctx.fillRect(x + off + 1.5, y + 1.5, blockW - 3, rowH - 3);
        }
    }
    for (let i = 0; i < 3200; i++) {
        const sx = (i * 197) % S, sy = (i * 313) % S;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(18,16,14,0.05)';
        ctx.fillRect(sx, sy, 2, 2);
    }

    const wrap = (cv, srgb) => {
        const t = new THREE.CanvasTexture(cv);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repX, repY);
        t.anisotropy = 4;
        if (srgb && 'colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    const res = { map: wrap(c, true), bumpMap: wrap(b, false) };
    _stoneTexCache[key] = res;
    return res;
}

function getMonumentStoneTexture(baseHex, lineHex) {
    return getMonumentStonePair(baseHex, lineHex, 3, 3).map;
}

function registerMonumentGroup(grp, root) {
    grp.traverse((obj) => {
        if (obj.isMesh) {
            obj.receiveShadow = true;
            const mat = obj.material;
            if (mat && !mat.transparent) {
                obj.castShadow = true;
                setupMaterialForCsm(mat);
            }
        }
    });
    root.add(grp);
}

function pushCol(x, z, hx, hz) {
    _monumentColliders.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz });
}

function evalBridgeY(br, along) {
    const u = Math.max(0, Math.min(1, (along + br.approach) / (br.len + br.approach * 2)));
    const s = Math.sin(u * Math.PI);
    const base = br.yStart * (1 - u) + br.yEnd * u;
    return base + Math.max(0, br.peakY - base) * (s * s);
}

function createBridges(root, getTerrainY) {
    _bridgeDecks.length = 0;

    const specs = [
        { name: "Pont d'Armor", a: [-737, 387], b: [-657, 514], width: 16, archRise: 1.5 },
        { name: 'Passerelle du Groove', a: [-341, 299], b: [-324, 446], width: 8, archRise: 1.8 },
        { name: 'Pont du Tempo', a: [124, 387], b: [144, 584], width: 14, archRise: 1.5 },
        { name: 'Pont du Bass', a: [565, 494], b: [623, 650], width: 40, archRise: 1.5 },
        { name: 'Pont de la Loyre', a: [1093, 247], b: [1193, 453], width: 15, archRise: 1.6 },
        { name: 'Pont de la Rotonde 44', a: [825, -301], b: [867, -215], width: 11, archRise: 1.1 },
        { name: 'Pont du Synth', a: [1200, 57], b: [1286, 4], width: 10, archRise: 1.1 },
        { name: 'Pont du Canal Nord', a: [387, -1116], b: [435, -1120], width: 10, archRise: 1.1 }
    ];

    const asphalt = getPaving('asphalt'), deckMat = new THREE.MeshStandardMaterial({ color: '#8f9195', map: asphalt.map, bumpMap: asphalt.bumpMap, bumpScale: 0.6, roughness: 0.86, metalness: 0.02 });
    const walkwayMat = new THREE.MeshStandardMaterial({ color: '#8c8a84', roughness: 0.85, metalness: 0.05 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.78 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.75 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#7f868b', roughness: 0.42, metalness: 0.6 });
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });

    const APPROACH = 24;
    const SEGMENTS = 40;

    for (const sp of specs) {
        const ax = sp.a[0], az = sp.a[1];
        const bx = sp.b[0], bz = sp.b[1];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        const ux = dx / len;
        const uz = dz / len;
        const cx = (ax + bx) * 0.5;
        const cz = (az + bz) * 0.5;
        const yaw = Math.atan2(dx, dz);

        const yStart = Math.max(0.12, getTerrainY(ax - ux * APPROACH, az - uz * APPROACH) + 0.08);
        const yEnd = Math.max(0.12, getTerrainY(bx + ux * APPROACH, bz + uz * APPROACH) + 0.08);
        const peakY = Math.max(Math.max(yStart, yEnd) + sp.archRise, 4.4);

        const br = {
            name: sp.name,
            ax, az, bx, bz,
            ux, uz, len,
            cx, cz,
            approach: APPROACH,
            halfWidth: sp.width * 0.5,
            yStart, yEnd, peakY
        };
        _bridgeDecks.push(br);

        const grp = new THREE.Group();
        grp.position.set(cx, 0, cz);
        grp.rotation.y = yaw;

        const totalSpan = len + APPROACH * 2;
        const dAlong = totalSpan / SEGMENTS;
        const roadW = Math.max(4.4, sp.width - 2.6);
        const walkW = 1.25;

        for (let s = 0; s < SEGMENTS; s++) {
            const a0 = -APPROACH + s * dAlong;
            const a1 = a0 + dAlong;
            const y0 = evalBridgeY(br, a0);
            const y1 = evalBridgeY(br, a1);
            const ym = (y0 + y1) * 0.5;
            const pitch = -Math.atan2(y1 - y0, dAlong);
            const segZ = (a0 + a1) * 0.5 - len * 0.5;

            const segGrp = new THREE.Group();
            segGrp.position.set(0, ym, segZ);
            segGrp.rotation.x = pitch;

            const slab = new THREE.Mesh(new THREE.BoxGeometry(roadW, 0.72, dAlong + 0.25), deckMat);
            slab.position.set(0, -0.36, 0);
            segGrp.add(slab);

            [-1, 1].forEach(side => {
                const walk = new THREE.Mesh(new THREE.BoxGeometry(walkW, 0.84, dAlong + 0.25), walkwayMat);
                walk.position.set(side * (roadW * 0.5 + walkW * 0.5), -0.32, 0);
                segGrp.add(walk);
                if (s >= 3 && s <= SEGMENTS - 4) {
                    for (const [h, t] of [[1.08, 0.075], [0.80, 0.035], [0.56, 0.035], [0.32, 0.035]]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(t, t, dAlong + 0.06), railMat); rail.position.set(side * (sp.width * 0.48), 0.10 + h, 0); segGrp.add(rail); }
                    for (const q of [-0.25, 0.25]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.1, 0.05), railMat); post.position.set(side * (sp.width * 0.48), 0.64, dAlong * q); segGrp.add(post); }
                }
            });

            if (s >= 6 && s <= SEGMENTS - 7 && s % 6 === 0) {
                const side = (s % 12 === 0) ? 1 : -1;
                const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.10, 4.4, 6), ironMat);
                post.position.set(side * (sp.width * 0.46), 2.2, 0);
                const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.42), lampBulbMat);
                lantern.position.set(side * (sp.width * 0.42), 4.42, 0);
                segGrp.add(post, lantern);
            }

            grp.add(segGrp);
        }

        // Reinforced concrete piers descending into Loire/Erdre riverbed
        [len * 0.25, len * 0.5, len * 0.75].forEach(pAlong => {
            const py = evalBridgeY(br, pAlong);
            const pierH = py + 4.5;
            const pier = new THREE.Mesh(new THREE.BoxGeometry(sp.width * 0.78, pierH, 2.8), concreteMat);
            pier.position.set(0, py - 0.5 - pierH * 0.5, pAlong - len * 0.5);
            grp.add(pier);
        });

        root.add(grp);
    }
}

export function getBridgeElevation(x, z) {
    let bestY = null;
    for (let i = 0; i < _bridgeDecks.length; i++) {
        const br = _bridgeDecks[i];
        const rx = x - br.ax;
        const rz = z - br.az;
        const along = rx * br.ux + rz * br.uz;
        const lat = Math.abs(rx * (-br.uz) + rz * br.ux);
        if (along >= -br.approach && along <= br.len + br.approach && lat <= br.halfWidth) {
            const y = evalBridgeY(br, along);
            if (bestY === null || y > bestY) bestY = y;
        }
    }
    return bestY;
}

export function getBridgeSpecs() {
    return _bridgeDecks;
}

export function constrainToBridgeDeck(x, z, radius = 0.8) {
    for (let i = 0; i < _bridgeDecks.length; i++) {
        const br = _bridgeDecks[i];
        const rx = x - br.ax;
        const rz = z - br.az;
        const along = rx * br.ux + rz * br.uz;
        if (along < 2 || along > br.len - 2) continue;
        const latSigned = rx * (-br.uz) + rz * br.ux;
        const maxLat = Math.max(0.6, br.halfWidth - Math.min(0.65, radius * 0.55) - 0.4);
        if (Math.abs(latSigned) <= br.halfWidth + 1.5 && Math.abs(latSigned) > maxLat) {
            const clampedLat = Math.sign(latSigned) * maxLat;
            return {
                x: br.ax + br.ux * along + (-br.uz) * clampedLat,
                z: br.az + br.uz * along + br.ux * clampedLat
            };
        }
    }
    return { x, z };
}

function buildPassagePommeraye(root, getTerrainY) {
    const pos = { x: -157.0, z: -118.0 };
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);
    g.rotation.y = 0.58;

    const tuffeau = new THREE.MeshStandardMaterial({
        map: getMonumentStoneTexture('#e6dec9', '#c4baa4'), roughness: 0.78
    });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.65 });
    const skylightMat = new THREE.MeshStandardMaterial({
        color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 0.35, transparent: true, opacity: 0.68, roughness: 0.16, metalness: 0.45
    });

    const wingL = new THREE.Mesh(new THREE.BoxGeometry(7.2, 13.5, 32), tuffeau); wingL.position.set(-7.0, 6.5, 0);
    const wingR = wingL.clone(); wingR.position.x = 7.0;
    const vault = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 31.5, 16, 1, false, 0, Math.PI), skylightMat);
    vault.rotation.z = Math.PI * 0.5;
    vault.rotation.y = Math.PI * 0.5;
    vault.position.set(0, 12.6, 0);
    g.add(wingL, wingR, vault);
    for (let z = -14; z <= 14; z += 7) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(5.7, 0.22, 6, 16, Math.PI), ironMat);
        rib.position.set(0, 12.6, z);
        g.add(rib);
    }
    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 11, 16);
    return pos;
}

export function buildNantesMonuments(root, getTerrainY, water = null) {
    const env = { ground: getTerrainY, water, push: pushCol, light: (b) => _monumentAviationLights.push(b) };
    _monumentColliders.length = 0;
    _monumentAviationLights.length = 0;
    _monumentUplightSpots.length = 0;

    createBridges(root, getTerrainY);
    const placed = {
        tourBretagne: buildTour(root, getTerrainY, pushCol, (b) => _monumentAviationLights.push(b)),
        chateau: buildCastle(root, env),
        cathedrale: buildCathedral(root, env),
        grueJaune: buildCrane(root, env),
        nefs: buildNefs(root, env),
        tourLU: buildBiscuitTower(root, env),
        placeRoyale: buildFountain(root, env),
        operaGraslin: buildTheatre(root, env),
        palaisBourse: buildBourse(root, env),
        passagePommeraye: buildPassagePommeraye(root, getTerrainY)
    };

    _elephantGroup = placed.nefs.elephant;
    [
        [placed.tourBretagne, '#fbbf24', 24],
        [placed.chateau, '#fcd34d', 16],
        [placed.cathedrale, '#fde68a', 22],
        [placed.grueJaune, '#facc15', 14],
        [placed.nefs, '#38bdf8', 12],
        [placed.tourLU, '#fbbf24', 18],
        [placed.operaGraslin, '#fde68a', 14],
        [placed.palaisBourse, '#fcd34d', 14],
        [placed.placeRoyale, '#93c5fd', 10]
    ].forEach(([p, col, hOff]) => {
        const gy = getTerrainY(p.x, p.z);
        _monumentUplightSpots.push({ x: p.x, y: gy + hOff, z: p.z, color: col });
    });

    if (!_nearestMonumentLight) {
        _nearestMonumentLight = new THREE.PointLight('#fbbf24', 0, 95, 1.4);
        root.add(_nearestMonumentLight);
    }

    return placed;
}

export function tickNantesMonuments(tSec, playerPos = null, isNight = false, isGolden = false) {
    const blinkOn = Math.sin(tSec * 3.2) > 0.1;
    for (let i = 0; i < _monumentAviationLights.length; i++) {
        _monumentAviationLights[i].material.color.set(blinkOn ? '#ef4444' : '#3b0a0a');
    }
    if (_elephantGroup) {
        _elephantGroup.rotation.y = 0.55 + Math.sin(tSec * 0.25) * 0.05;
    }
    setTourNight(isNight, isGolden); setMonumentNight(isNight ? 1 : (isGolden ? 0.3 : 0)); tickMonumentWater(tSec);
    if (_nearestMonumentLight && _monumentUplightSpots.length > 0 && playerPos) {
        let best = _monumentUplightSpots[0];
        let bestD = Infinity;
        for (let i = 0; i < _monumentUplightSpots.length; i++) {
            const s = _monumentUplightSpots[i];
            const d = Math.hypot(s.x - playerPos.x, s.z - playerPos.z);
            if (d < bestD) { bestD = d; best = s; }
        }
        _nearestMonumentLight.position.set(best.x, best.y, best.z);
        _nearestMonumentLight.color.set(best.color);
        _nearestMonumentLight.intensity = isNight ? 55 : (isGolden ? 28 : 0);
    }
}

export function getMonumentColliders() {
    return _monumentColliders;
}
