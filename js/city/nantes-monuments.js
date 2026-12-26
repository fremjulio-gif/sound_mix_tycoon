import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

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
let _tourBretagneGlassMat = null;
let _tourPodiumMat = null;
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

function getTourBretagnePair() {
    const W = 512, H = 1024;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const e = document.createElement('canvas'); e.width = W; e.height = H;
    const ctx = c.getContext('2d');
    const eCtx = e.getContext('2d');
    ctx.fillStyle = '#14202e'; ctx.fillRect(0, 0, W, H);
    eCtx.fillStyle = '#000000'; eCtx.fillRect(0, 0, W, H);

    const rows = 32, cols = 12;
    const rH = H / rows, cW = W / cols;
    for (let r = 0; r < rows; r++) {
        // Horizontal spandrel slab band
        ctx.fillStyle = '#2b3646';
        ctx.fillRect(0, r * rH, W, 8);
        for (let col = 0; col < cols; col++) {
            const x = col * cW + 4, y = r * rH + 9, w = cW - 8, h = rH - 11;
            const gGrad = ctx.createLinearGradient(x, y, x, y + h);
            gGrad.addColorStop(0, '#1c3147');
            gGrad.addColorStop(1, '#0e1926');
            ctx.fillStyle = gGrad;
            ctx.fillRect(x, y, w, h);

            const hash = Math.abs(Math.sin((r * 37 + col * 19) * 12.9898) * 43758.5453) % 1;
            if (hash > 0.56) {
                eCtx.fillStyle = hash > 0.85 ? '#e0f2fe' : (hash > 0.70 ? '#fef3c7' : '#fbbf24');
                eCtx.fillRect(x + 2, y + 2, w - 4, h - 4);
            }
        }
    }
    const mk = (cv) => {
        const t = new THREE.CanvasTexture(cv);
        t.anisotropy = 4;
        if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    return { map: mk(c), emissiveMap: mk(e) };
}

/** Socle de la Tour 44 : hall vitré double hauteur, piliers de pierre, bureaux éclairés. */
function getTourPodiumPair() {
    const W = 2048, H = 1024;
    const mkC = () => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; return cv; };
    const c = mkC(), e = mkC(), ctx = c.getContext('2d'), eCtx = e.getContext('2d');
    const rnd = (n) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;
    ctx.fillStyle = '#8d8a84'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) { ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'; ctx.fillRect(rnd(i) * W, rnd(i + 0.5) * H, 3, 2); }
    eCtx.fillStyle = '#000'; eCtx.fillRect(0, 0, W, H);
    const bays = 10, bW = W / bays;
    // Le bas du bloc (y > 0.89 H) est enterré ; le hall occupe 0.52 -> 0.89
    const hallTop = H * 0.52, hallBot = H * 0.89;
    for (let b = 0; b < bays; b++) {
        const x = b * bW + 16, w = bW - 32;
        for (let f = 0; f < 3; f++) {
            const y = 44 + f * 158, h = 118, lit = rnd(b * 7 + f * 31) > 0.42;
            ctx.fillStyle = '#2b3038'; ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
            const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#31475e'); g.addColorStop(1, '#152130');
            ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
            if (lit) {
                const eg = eCtx.createLinearGradient(0, y, 0, y + h); const cool = rnd(b + f * 3) > 0.7;
                eg.addColorStop(0, cool ? '#cfe4ff' : '#ffdf9e'); eg.addColorStop(1, cool ? '#4e6684' : '#8a5a22');
                eCtx.fillStyle = eg; eCtx.fillRect(x, y, w, h);
                eCtx.fillStyle = 'rgba(0,0,0,0.55)'; eCtx.fillRect(x + w * rnd(b + f) * 0.7, y + h * 0.45, w * 0.22, h * 0.55);
            }
            ctx.fillStyle = '#1b1f26'; ctx.fillRect(x + w / 3, y, 5, h); ctx.fillRect(x + (w * 2) / 3, y, 5, h);
            eCtx.fillStyle = '#000'; eCtx.fillRect(x + w / 3, y, 5, h); eCtx.fillRect(x + (w * 2) / 3, y, 5, h);
            ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x - 6, y + h + 8, w + 12, 6);
        }
        const g = ctx.createLinearGradient(0, hallTop, 0, hallBot); g.addColorStop(0, '#3d4f60'); g.addColorStop(1, '#121a24');
        ctx.fillStyle = g; ctx.fillRect(x, hallTop, w, hallBot - hallTop);
        const eg = eCtx.createLinearGradient(0, hallTop, 0, hallBot);
        eg.addColorStop(0, '#fff0c8'); eg.addColorStop(0.18, '#e0a34e'); eg.addColorStop(1, '#5c3512');
        eCtx.fillStyle = eg; eCtx.fillRect(x, hallTop, w, hallBot - hallTop);
        eCtx.fillStyle = 'rgba(12,7,3,0.72)';
        for (let k = 0; k < 2; k++) { const px = x + w * (0.15 + 0.6 * rnd(b * 5 + k)), ph = 92; eCtx.fillRect(px, hallBot - ph, 26, ph); eCtx.beginPath(); eCtx.arc(px + 13, hallBot - ph - 14, 13, 0, 7); eCtx.fill(); }
        [ctx, eCtx].forEach(k => { k.fillStyle = k === ctx ? '#14181f' : '#000'; k.fillRect(x + w / 2 - 3, hallTop, 6, hallBot - hallTop); k.fillRect(x, hallTop + 96, w, 6); });
    }
    ctx.fillStyle = '#c0a468'; ctx.fillRect(0, hallTop - 26, W, 10);
    eCtx.fillStyle = '#d99a3a'; eCtx.fillRect(0, hallTop - 24, W, 6);
    const mk = (cv) => { const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; };
    return { map: mk(c), emissiveMap: mk(e) };
}

function getElephantWoodTexture() {
    const S = 256;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#7e4e2d'; ctx.fillRect(0, 0, S, S);
    const tones = ['#8a5733', '#734627', '#94613b', '#6b3f22'];
    for (let y = 0; y < S; y += 16) {
        ctx.fillStyle = tones[(y / 16) % tones.length];
        ctx.fillRect(0, y + 1, S, 14);
        ctx.fillStyle = 'rgba(28,16,8,0.45)';
        ctx.fillRect(0, y, S, 1.5);
        for (let x = 12; x < S; x += 32) {
            ctx.fillStyle = '#c89d54';
            ctx.beginPath(); ctx.arc(x, y + 8, 1.8, 0, Math.PI * 2); ctx.fill();
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    return t;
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

function makeGableRoofMesh(width, height, length, mat) {
    const shape = new THREE.Shape();
    shape.moveTo(-width * 0.5, 0);
    shape.lineTo(width * 0.5, 0);
    shape.lineTo(0, height);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
    geo.translate(0, 0, -length * 0.5);
    return new THREE.Mesh(geo, mat);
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
        { name: "Pont d'Armor", a: [-704, 376], b: [-635, 502], width: 16, archRise: 1.5 },
        { name: 'Passerelle du Groove', a: [-341, 299], b: [-324, 446], width: 8, archRise: 1.8 },
        { name: 'Pont du Tempo', a: [124, 387], b: [144, 584], width: 14, archRise: 1.5 },
        { name: 'Pont du Bass', a: [568, 496], b: [624, 646], width: 15, archRise: 1.5 },
        { name: 'Pont de la Loyre', a: [1093, 247], b: [1193, 453], width: 15, archRise: 1.6 },
        { name: 'Pont de la Rotonde 44', a: [825, -301], b: [867, -215], width: 11, archRise: 1.1 },
        { name: 'Pont du Synth', a: [1200, 57], b: [1286, 4], width: 10, archRise: 1.1 },
        { name: 'Pont du Canal Nord', a: [387, -1116], b: [435, -1120], width: 10, archRise: 1.1 }
    ];

    const deckMat = new THREE.MeshStandardMaterial({ color: '#272c38', roughness: 0.72, metalness: 0.12 });
    const walkwayMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.85, metalness: 0.05 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.78 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.75 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.3, roughness: 0.4, metalness: 0.7 });
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });

    const APPROACH = 24;
    const SEGMENTS = 14;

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
                if (s >= 1 && s <= SEGMENTS - 2) {
                    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.0, dAlong + 0.12), railMat);
                    rail.position.set(side * (sp.width * 0.48), 0.55, 0);
                    segGrp.add(rail);
                }
            });

            if (s >= 2 && s <= SEGMENTS - 3 && s % 2 === 0) {
                const side = (s % 4 === 0) ? 1 : -1;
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

function buildTourBretagne(root, getTerrainY) {
    const pos = wgs84ToLocal(-1.5581, 47.2176);
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const concrete = new THREE.MeshStandardMaterial({ color: '#a3aab4', roughness: 0.72, metalness: 0.12 });
    const tbTex = getTourBretagnePair();
    _tourBretagneGlassMat = new THREE.MeshStandardMaterial({
        map: tbTex.map,
        emissiveMap: tbTex.emissiveMap,
        emissive: '#ffffff',
        emissiveIntensity: 0.06,
        roughness: 0.16,
        metalness: 0.72
    });
    const nidGlassMat = new THREE.MeshStandardMaterial({
        color: '#1e293b', emissive: '#fef3c7', emissiveIntensity: 0.25, roughness: 0.15, metalness: 0.75
    });
    const whiteNid = new THREE.MeshStandardMaterial({
        color: '#f8fafc', emissive: '#fef3c7', emissiveIntensity: 0.14, roughness: 0.35, metalness: 0.15
    });
    const goldAccent = new THREE.MeshBasicMaterial({ color: '#fbbf24' });

    const podTex = getTourPodiumPair();
    _tourPodiumMat = new THREE.MeshStandardMaterial({ map: podTex.map, emissiveMap: podTex.emissiveMap, emissive: '#ffffff', emissiveIntensity: 0.2, roughness: 0.42, metalness: 0.18 });
    setupMaterialForCsm(_tourPodiumMat);
    const podium = new THREE.Mesh(new THREE.BoxGeometry(34, 18, 28), [_tourPodiumMat, _tourPodiumMat, concrete, concrete, _tourPodiumMat, _tourPodiumMat]);
    podium.position.y = 7;
    podium.castShadow = podium.receiveShadow = true;
    // Marquises d'entrée + liserés lumineux + corniche haute, sur les quatre façades
    const steel = new THREE.MeshStandardMaterial({ color: '#20252e', roughness: 0.35, metalness: 0.8 });
    const ledWarm = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd28a').multiplyScalar(2.2) });
    [[0, 1, 34, 28], [Math.PI, 1, 34, 28], [Math.PI / 2, 1, 28, 34], [-Math.PI / 2, 1, 28, 34]].forEach(([ry, , faceW, depth]) => {
        const f = new THREE.Group(); f.rotation.y = ry;
        const z = depth / 2;
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.28, 3.4), steel); canopy.position.set(0, 4.5, z + 1.7);
        const led = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.07, 0.07), ledWarm); led.position.set(0, 4.34, z + 3.38);
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(faceW + 1.0, 0.55, 0.9), concrete); cornice.position.set(0, 15.9, z + 0.2);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(faceW + 0.5, 0.9, 0.35), steel); plinth.position.set(0, 0.2, z + 0.12);
        f.add(canopy, led, cornice, plinth);
        for (let i = 0; i <= 5; i++) {
            const pil = new THREE.Mesh(new THREE.BoxGeometry(0.75, 16.5, 0.6), concrete);
            pil.position.set(-faceW / 2 + (faceW / 5) * i, 7.6, z + 0.2); f.add(pil);
        }
        g.add(f);
    });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(20, 112, 16), _tourBretagneGlassMat);
    shaft.position.y = 58;
    [-6.5, 0, 6.5].forEach(rx => {
        const ribF = new THREE.Mesh(new THREE.BoxGeometry(1.5, 114, 17.0), concrete);
        ribF.position.set(rx, 58, 0);
        g.add(ribF);
    });
    [-4.5, 4.5].forEach(rz => {
        const ribS = new THREE.Mesh(new THREE.BoxGeometry(21.0, 114, 1.5), concrete);
        ribS.position.set(0, 58, rz);
        g.add(ribS);
    });

    const upperCap = new THREE.Mesh(new THREE.BoxGeometry(24, 10, 20), concrete);
    upperCap.position.y = 118;
    const nidGlass = new THREE.Mesh(new THREE.CylinderGeometry(10.0, 9.2, 4.2, 24), nidGlassMat);
    nidGlass.position.y = 124.8;
    const nidCrown = new THREE.Mesh(new THREE.CylinderGeometry(10.6, 10.2, 4.2, 24), whiteNid);
    nidCrown.position.y = 128.6;
    const trimRing = new THREE.Mesh(new THREE.CylinderGeometry(10.8, 10.8, 0.7, 24), goldAccent);
    trimRing.position.y = 122.8;

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.55, 19, 8), concrete);
    spire.position.y = 140.0;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.58, 10, 10), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
    beacon.position.y = 149.6;
    _monumentAviationLights.push(beacon);

    g.add(podium, shaft, upperCap, nidGlass, nidCrown, trimRing, spire, beacon);
    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 17.5, 14.5);
    return pos;
}

function buildChateauDucs(root, getTerrainY) {
    const pos = wgs84ToLocal(-1.5496, 47.2162);
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const tuffeauPair = getMonumentStonePair('#e2d7c2', '#bdb198', 6, 4);
    const granitePair = getMonumentStonePair('#847b72', '#5b544d', 6, 4);
    const tuffeauMat = new THREE.MeshStandardMaterial({
        map: tuffeauPair.map, bumpMap: tuffeauPair.bumpMap, bumpScale: 0.07, roughness: 0.84
    });
    const graniteMat = new THREE.MeshStandardMaterial({
        map: granitePair.map, bumpMap: granitePair.bumpMap, bumpScale: 0.08, roughness: 0.88
    });
    const slateMat = new THREE.MeshStandardMaterial({ color: '#273142', roughness: 0.54, metalness: 0.25 });
    const moatMat = new THREE.MeshStandardMaterial({ color: '#0c3e52', roughness: 0.14, metalness: 0.35 });
    const oakMat = new THREE.MeshStandardMaterial({ color: '#452b1a', roughness: 0.85 });
    const slitMat = new THREE.MeshStandardMaterial({ color: '#181412', roughness: 0.9 });

    const talusMat = new THREE.MeshStandardMaterial({ color: '#3b6b3c', roughness: 0.90 });
    const talusRing = new THREE.Mesh(new THREE.BoxGeometry(82, 0.7, 72), talusMat);
    talusRing.position.y = -0.45;
    const moat = new THREE.Mesh(new THREE.BoxGeometry(72, 0.25, 62), moatMat);
    moat.position.y = -0.40;
    g.add(talusRing, moat);
    const copN = new THREE.Mesh(new THREE.BoxGeometry(76, 1.45, 1.6), graniteMat); copN.position.set(0, -0.05, -32);
    const copS = copN.clone(); copS.position.z = 32;
    const copE = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.45, 65.4), graniteMat); copE.position.set(38, -0.05, 0);
    const copW = copE.clone(); copW.position.x = -38;
    g.add(copN, copS, copE, copW);

    const wallH = 12.8;
    const northW = new THREE.Mesh(new THREE.BoxGeometry(62, wallH, 4.4), graniteMat); northW.position.set(0, wallH / 2 - 0.6, -26);
    const southW = northW.clone(); southW.position.z = 26;
    const eastW = new THREE.Mesh(new THREE.BoxGeometry(4.4, wallH, 52), graniteMat); eastW.position.set(30, wallH / 2 - 0.6, 0);
    const westW = eastW.clone(); westW.position.x = -30;
    const galleryN = new THREE.Mesh(new THREE.BoxGeometry(62.4, 2.2, 4.8), tuffeauMat); galleryN.position.set(0, 12.2, -26);
    const galleryS = galleryN.clone(); galleryS.position.z = 26;
    const galleryW = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.2, 52.4), tuffeauMat); galleryW.position.set(-30, 12.2, 0);
    g.add(northW, southW, eastW, westW, galleryN, galleryS, galleryW);

    // Corbelled machicolation consoles along west curtain wall
    for (let cz = -22; cz <= 22; cz += 3.6) {
        const corb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.7), graniteMat);
        corb.position.set(-32.4, 11.2, cz);
        g.add(corb);
    }

    // 5 Cylindrical machicolated towers + corbel rings + arrow slits + conical slate roofs
    const towerCoords = [[-30, -26], [30, -26], [30, 26], [-30, 26], [-32, -4]];
    towerCoords.forEach(([tx, tz]) => {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.4, 19.2, 20), graniteMat);
        cyl.position.set(tx, 8.8, tz);
        const corbel = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 5.7, 2.2, 20), tuffeauMat);
        corbel.position.set(tx, 17.8, tz);
        for (let m = 0; m < 12; m++) {
            const ma = (m / 12) * Math.PI * 2;
            const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.05, 0.65), graniteMat);
            bracket.position.set(tx + Math.cos(ma) * 6.0, 16.4, tz + Math.sin(ma) * 6.0);
            bracket.rotation.y = -ma;
            g.add(bracket);
        }
        for (let s = 0; s < 3; s++) {
            const sa = (s - 1) * 0.75 + Math.PI;
            const slit = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), slitMat);
            slit.position.set(tx + Math.cos(sa) * 5.95, 10.5, tz + Math.sin(sa) * 5.95);
            g.add(slit);
        }
        const cone = new THREE.Mesh(new THREE.ConeGeometry(6.5, 9.2, 20), slateMat);
        cone.position.set(tx, 23.4, tz);
        const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 2.2, 6), slateMat);
        finial.position.set(tx, 28.6, tz);
        g.add(cyl, corbel, cone, finial);
    });

    // Renaissance white tuffeau Grand Logis + mullioned windows + gabled slate roof & dormers
    const logis = new THREE.Mesh(new THREE.BoxGeometry(28, 19, 13), tuffeauMat);
    logis.position.set(4, 9.0, -2);
    const logisRoof = makeGableRoofMesh(13.8, 7.2, 28.8, slateMat);
    logisRoof.rotation.y = Math.PI * 0.5;
    logisRoof.position.set(4, 18.5, -2);
    g.add(logis, logisRoof);
    [-6, 4, 14].forEach(dx => {
        const dormer = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.6, 1.8), tuffeauMat);
        dormer.position.set(dx, 20.5, 4.4);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.7, 2.6, 4), slateMat);
        cap.rotation.y = Math.PI * 0.25;
        cap.position.set(dx, 23.4, 4.4);
        const winR = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.4), slitMat);
        winR.position.set(dx, 13.5, 4.5);
        g.add(dormer, cap, winR);
    });

    const gateHouse = new THREE.Mesh(new THREE.BoxGeometry(6.5, 16, 11), tuffeauMat);
    gateHouse.position.set(-30, 8, -4);
    const gateDoor = new THREE.Mesh(new THREE.BoxGeometry(1.2, 5.2, 3.6), oakMat);
    gateDoor.position.set(-33.1, 3.2, -4);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 6.8), graniteMat);
    bridge.position.set(-38, 0.55, -4);
    g.add(gateHouse, gateDoor, bridge);

    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 34, 30);
    return pos;
}

function buildCathedrale(root, getTerrainY) {
    const pos = wgs84ToLocal(-1.5503, 47.2183);
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const tuffeauPair = getMonumentStonePair('#e6decb', '#c6bda8', 6, 5);
    const tuffeau = new THREE.MeshStandardMaterial({
        map: tuffeauPair.map, bumpMap: tuffeauPair.bumpMap, bumpScale: 0.06, roughness: 0.84
    });
    const slate = new THREE.MeshStandardMaterial({ color: '#2b3445', roughness: 0.58, metalness: 0.24 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#b48a3e', roughness: 0.4, metalness: 0.65 });
    const roseC = document.createElement('canvas'); roseC.width = 256; roseC.height = 256;
    const rCtx = roseC.getContext('2d');
    rCtx.fillStyle = '#1e293b'; rCtx.fillRect(0, 0, 256, 256);
    const rGrad = rCtx.createRadialGradient(128, 128, 8, 128, 128, 122);
    rGrad.addColorStop(0, '#fde047'); rGrad.addColorStop(0.35, '#e11d48'); rGrad.addColorStop(0.7, '#2563eb'); rGrad.addColorStop(1, '#0f172a');
    rCtx.fillStyle = rGrad; rCtx.beginPath(); rCtx.arc(128, 128, 118, 0, Math.PI * 2); rCtx.fill();
    rCtx.strokeStyle = '#d6cebc'; rCtx.lineWidth = 4;
    for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        rCtx.beginPath(); rCtx.moveTo(128, 128); rCtx.lineTo(128 + Math.cos(ang) * 118, 128 + Math.sin(ang) * 118); rCtx.stroke();
    }
    [42, 82, 116].forEach(rad => { rCtx.beginPath(); rCtx.arc(128, 128, rad, 0, Math.PI * 2); rCtx.stroke(); });
    const roseTex = new THREE.CanvasTexture(roseC);
    if ('colorSpace' in roseTex && THREE.SRGBColorSpace) roseTex.colorSpace = THREE.SRGBColorSpace;
    const roseMat = new THREE.MeshStandardMaterial({
        map: roseTex, emissiveMap: roseTex, emissive: '#ffffff', emissiveIntensity: 0.42, roughness: 0.25
    });
    const doorRed = new THREE.MeshStandardMaterial({ color: '#5c2320', roughness: 0.72 });

    const parvis = new THREE.Mesh(new THREE.BoxGeometry(68, 2.2, 46), tuffeau);
    parvis.position.set(6, -0.5, 0);
    g.add(parvis);

    const nave = new THREE.Mesh(new THREE.BoxGeometry(58, 34, 24), tuffeau);
    nave.position.set(8, 17, 0);
    const naveRoof = makeGableRoofMesh(24.6, 10.5, 58.6, slate);
    naveRoof.rotation.y = Math.PI * 0.5;
    naveRoof.position.set(8, 34, 0);

    const transept = new THREE.Mesh(new THREE.BoxGeometry(18, 32, 42), tuffeau);
    transept.position.set(14, 16, 0);
    const transeptRoof = makeGableRoofMesh(18.6, 8.8, 42.6, slate);
    transeptRoof.position.set(14, 32, 0);
    g.add(nave, naveRoof, transept, transeptRoof);

    [-6, 4, 14, 24, 32].forEach(bx => {
        [-13.0, 13.0].forEach(bz => {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, 28, 2.4), tuffeau);
            pier.position.set(bx, 14, bz);
            const fin = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.5, 4), tuffeau);
            fin.rotation.y = Math.PI * 0.25;
            fin.position.set(bx, 30.2, bz);
            g.add(pier, fin);
        });
    });

    [-9.2, 9.2].forEach(tz => {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(11.6, 63, 11.6), tuffeau);
        tower.position.set(-22, 31.5, tz);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(12.4, 1.8, 12.4), tuffeau);
        cap.position.set(-22, 63.5, tz);
        [[-5.2, -5.2], [5.2, -5.2], [-5.2, 5.2], [5.2, 5.2]].forEach(([px, pz]) => {
            const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(0.95, 5.8, 6), tuffeau);
            pinnacle.position.set(-22 + px, 66.8, tz + pz);
            g.add(pinnacle);
        });
        [-2.4, 2.4].forEach(lo => {
            const louver = new THREE.Mesh(new THREE.BoxGeometry(12.0, 17, 2.2), slate);
            louver.position.set(-22, 48, tz + lo);
            g.add(louver);
        });
        g.add(tower, cap);
    });

    // West Portal Facade + 4 Stepped Buttresses + Stepped Archivolts + Openwork Arcade + Tracery Rose
    const portal = new THREE.Mesh(new THREE.BoxGeometry(12, 37, 13.4), tuffeau);
    portal.position.set(-21.5, 18.5, 0);
    [-14.8, -5.2, 5.2, 14.8].forEach(bz => {
        const buttress = new THREE.Mesh(new THREE.BoxGeometry(2.8, 39, 1.8), tuffeau);
        buttress.position.set(-27.8, 19.5, bz);
        const capFin = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.2, 4), tuffeau);
        capFin.rotation.y = Math.PI * 0.25;
        capFin.position.set(-27.8, 41.0, bz);
        g.add(buttress, capFin);
    });
    [-9.2, 0, 9.2].forEach((pz, pIdx) => {
        const doorH = pIdx === 1 ? 8.8 : 6.8;
        const doorW = pIdx === 1 ? 4.8 : 3.2;
        for (let step = 0; step < 3; step++) {
            const archW = doorW + 2.8 - step * 0.75;
            const archH = doorH + 3.0 - step * 0.7;
            const recess = new THREE.Mesh(new THREE.BoxGeometry(1.0 + step * 0.65, archH, archW), tuffeau);
            recess.position.set(-27.6 - (2 - step) * 0.25, archH * 0.5 + 0.3, pz);
            g.add(recess);
        }
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, doorH, doorW), doorRed);
        door.position.set(-28.7, doorH * 0.5 + 0.5, pz);
        if (pIdx === 1) {
            const trumeau = new THREE.Mesh(new THREE.BoxGeometry(1.2, doorH, 0.55), tuffeau);
            trumeau.position.set(-28.75, doorH * 0.5 + 0.5, pz);
            g.add(trumeau);
        }
        const hinge = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, doorW * 0.88), brassMat);
        hinge.position.set(-28.72, doorH * 0.45 + 0.5, pz);
        const gable = new THREE.Mesh(new THREE.ConeGeometry(doorW * 0.78, 6.2, 4), tuffeau);
        gable.rotation.y = Math.PI * 0.25;
        gable.position.set(-28.3, doorH + 3.8, pz);
        g.add(door, hinge, gable);
    });
    // Openwork colonnette arcade gallery between portals & great rose window
    for (let gz = -7.0; gz <= 7.0; gz += 1.4) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 3.0, 6), tuffeau);
        col.position.set(-27.8, 16.5, gz);
        g.add(col);
    }
    const galleryArch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 14), tuffeau);
    galleryArch.position.set(-27.6, 36.2, 0);
    const lancetFrame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 13.5, 9.6), tuffeau);
    lancetFrame.position.set(-27.4, 25.2, 0);
    const roseRing = new THREE.Mesh(new THREE.TorusGeometry(4.55, 0.36, 8, 24), tuffeau);
    roseRing.rotation.y = Math.PI / 2;
    roseRing.position.set(-27.9, 25.5, 0);
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 1.25, 24), roseMat);
    rose.rotation.z = Math.PI / 2;
    rose.position.set(-27.6, 25.5, 0);
    g.add(portal, galleryArch, lancetFrame, roseRing, rose);

    registerMonumentGroup(g, root);
    pushCol(pos.x + 2, pos.z, 34, 16);
    return pos;
}

function buildGrueTitanJaune(root, getTerrainY) {
    const pos = wgs84ToLocal(-1.5681, 47.2044);
    const y0 = Math.max(0.35, getTerrainY(pos.x, pos.z));
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);
    g.rotation.y = -0.35;

    const yellow = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.42, metalness: 0.55 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.48, metalness: 0.72 });
    const glass = new THREE.MeshStandardMaterial({ color: '#93c5fd', roughness: 0.12, metalness: 0.7 });

    // 4 A-frame portal gantry legs + horizontal bracing rings
    [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 17, 0.95), yellow);
        leg.position.set(lx * 0.75, 8.5, lz * 0.75);
        leg.rotation.z = lx > 0 ? 0.14 : -0.14;
        leg.rotation.x = lz > 0 ? -0.14 : 0.14;
        g.add(leg);
    });
    const brace = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.65, 8.0), yellow);
    brace.position.y = 9.5;
    g.add(brace);

    const platform = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.2, 7.2), yellow);
    platform.position.y = 17.5;
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(3.8, 12, 3.8), yellow);
    pylon.position.y = 24.5;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.8, 5.2), yellow);
    cab.position.set(3.2, 21.5, 2.0);
    const cabWin = new THREE.Mesh(new THREE.BoxGeometry(3.7, 1.8, 2.2), glass);
    cabWin.position.set(3.2, 22.0, 3.6);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.2, 9.5), darkSteel);
    counter.position.set(0, 29.0, -9.5);

    // Long cantilevered steel lattice jib + suspension tie rods + trolley hook
    const jib = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 44), yellow);
    jib.position.set(0, 31.2, 16);
    jib.rotation.x = -0.06;
    const apex = new THREE.Mesh(new THREE.ConeGeometry(1.8, 8, 4), yellow);
    apex.rotation.y = Math.PI * 0.25;
    apex.position.set(0, 35.5, 0);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 17, 6), darkSteel);
    cable.position.set(0, 23.5, 34);
    const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.9), darkSteel);
    hookBlock.position.set(0, 15.0, 34);
    g.add(platform, pylon, cab, cabWin, counter, jib, apex, cable, hookBlock);

    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 6, 6);
    return pos;
}

function buildNefsMachines(root, getTerrainY) {
    const pos = wgs84ToLocal(-1.5642, 47.2063);
    const y0 = Math.max(0.35, getTerrainY(pos.x, pos.z));
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);
    g.rotation.y = 0.25;

    const steelMat = new THREE.MeshStandardMaterial({ color: '#374151', roughness: 0.45, metalness: 0.68 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#93c5fd', transparent: true, opacity: 0.22, roughness: 0.10, metalness: 0.75 });
    const woodMat = new THREE.MeshStandardMaterial({ map: getElephantWoodTexture(), roughness: 0.74 });
    const trimWood = new THREE.MeshStandardMaterial({ color: '#6b3e1f', roughness: 0.78 });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#b47b3c', roughness: 0.36, metalness: 0.72 });
    const ivoryMat = new THREE.MeshStandardMaterial({ color: '#f3ebd8', roughness: 0.32 });

    // Twin parabolic-vault steel & glass shipyard Nefs with exposed steel ribs + longitudinal purlins
    [-12, 12].forEach(ox => {
        const hall = new THREE.Mesh(new THREE.BoxGeometry(19, 13, 62), glassMat);
        hall.position.set(ox, 6.5, 0);
        const roof = new THREE.Mesh(new THREE.CylinderGeometry(9.8, 9.8, 62, 14, 1, false, 0, Math.PI), steelMat);
        roof.rotation.z = Math.PI / 2;
        roof.rotation.y = Math.PI / 2;
        roof.position.set(ox, 13, 0);
        g.add(hall, roof);

        for (let a = -2; a <= 2; a++) {
            const pAng = a * 0.42;
            const purlin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 62.2), steelMat);
            purlin.position.set(ox + Math.sin(pAng) * 9.8, 13 + Math.cos(pAng) * 9.8, 0);
            g.add(purlin);
        }

        for (let z = -28; z <= 28; z += 11) {
            const trussL = new THREE.Mesh(new THREE.BoxGeometry(0.9, 14.5, 0.9), steelMat);
            trussL.position.set(ox - 9.6, 7.2, z);
            const trussR = trussL.clone(); trussR.position.x = ox + 9.6;
            const beam = new THREE.Mesh(new THREE.BoxGeometry(20.0, 0.75, 0.75), steelMat);
            beam.position.set(ox, 13.8, z);
            g.add(trussL, trussR, beam);
        }
    });

    // Articulated 12m Grand Éléphant (curved timber barrel body, hydraulic bronze legs, trunk, tusks, ears, howdah)
    const el = new THREE.Group();
    el.position.set(28, 0, 12);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.2, 7.8, 14), woodMat);
    torso.rotation.x = Math.PI * 0.5;
    torso.scale.set(1.0, 1.0, 1.25);
    torso.position.y = 6.2;
    const saddle = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.55, 3.6, 14), trimWood);
    saddle.rotation.x = Math.PI * 0.5;
    saddle.position.y = 6.3;

    const head = new THREE.Mesh(new THREE.SphereGeometry(1.9, 14, 12), woodMat);
    head.scale.set(0.95, 1.1, 1.05);
    head.position.set(0, 7.1, 4.9);

    // Hinged fan ears + curved ivory tusks + 3-segment curved trunk + mechanical eyes
    [-2.05, 2.05].forEach(ex => {
        const ear = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.2, 0.25, 10), trimWood);
        ear.rotation.z = Math.PI * 0.5;
        ear.rotation.y = ex > 0 ? -0.45 : 0.45;
        ear.position.set(ex, 7.2, 4.3);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), bronzeMat);
        eye.position.set(ex * 0.62, 7.6, 6.2);
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.6, 8), ivoryMat);
        tusk.position.set(ex * 0.45, 5.6, 7.0);
        tusk.rotation.x = Math.PI * 0.42;
        el.add(ear, eye, tusk);
    });
    const trunkUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 2.4, 10), woodMat);
    trunkUpper.position.set(0, 6.1, 6.6); trunkUpper.rotation.x = 0.65;
    const trunkMid = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 2.2, 10), bronzeMat);
    trunkMid.position.set(0, 4.8, 7.8); trunkMid.rotation.x = 0.05;
    const trunkTip = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.32, 1.8, 10), woodMat);
    trunkTip.position.set(0, 3.6, 7.3); trunkTip.rotation.x = -0.65;
    el.add(trunkMid);

    [[-1.35, 2.6], [1.35, 2.6], [-1.35, -2.6], [1.35, -2.6]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 4.6, 10), woodMat);
        leg.position.set(lx, 2.3, lz);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.6, 10), bronzeMat);
        foot.position.set(lx, 0.3, lz);
        const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.6, 8), bronzeMat);
        piston.position.set(lx + (lx > 0 ? 0.52 : -0.52), 2.8, lz);
        el.add(leg, foot, piston);
    });

    const howdah = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.75, 4.2), bronzeMat);
    howdah.position.y = 8.75;
    const hRailF = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 0.14), bronzeMat); hRailF.position.set(0, 9.85, 2.05);
    const hRailB = hRailF.clone(); hRailB.position.z = -2.05;
    [[-1.65, -2.0], [1.65, -2.0], [-1.65, 2.0], [1.65, 2.0], [-1.65, 0], [1.65, 0]].forEach(([px, pz]) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6), bronzeMat);
        post.position.set(px, 9.9, pz);
        el.add(post);
    });
    const howdahRoof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.35, 4), trimWood);
    howdahRoof.rotation.y = Math.PI * 0.25;
    howdahRoof.position.y = 11.75;
    el.add(torso, saddle, head, trunkUpper, trunkTip, howdah, hRailF, hRailB, howdahRoof);
    _elephantGroup = el;
    el.userData.dynamic = true;
    g.add(el);

    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 24, 32);
    return pos;
}

function buildTourLU(root, getTerrainY) {
    const pos = wgs84ToLocal(-1.5458, 47.2156);
    const y0 = Math.max(0.35, getTerrainY(pos.x, pos.z));
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const whiteStone = new THREE.MeshStandardMaterial({
        map: getMonumentStoneTexture('#efe8da', '#cfc6b4'), roughness: 0.74
    });
    const luBlue = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.35, metalness: 0.42 });
    const luGold = new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#b45309', emissiveIntensity: 0.28, roughness: 0.28, metalness: 0.78 });
    const brickMat = new THREE.MeshStandardMaterial({
        map: getMonumentStoneTexture('#8f4c3d', '#683529'), roughness: 0.86
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.1, 18, 14), whiteStone);
    base.position.y = 9;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 4.9, 3.2, 14), luBlue);
    collar.position.y = 19.5;
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.8, 7.0, 14), luGold);
    lantern.position.y = 24.5;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), luBlue);
    dome.position.y = 28;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.7, 5.5, 10), luGold);
    spire.position.y = 33.2;

    const hall = new THREE.Mesh(new THREE.BoxGeometry(28, 11, 20), brickMat);
    hall.position.set(16, 5.5, 4);

    g.add(base, collar, lantern, dome, spire, hall);
    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 12, 12);
    return pos;
}

function buildFontainePlaceRoyale(root, getTerrainY) {
    const pos = { x: -54.0, z: -201.0 };
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const granPair = getMonumentStonePair('#8b939f', '#636b77', 4, 2);
    const granite = new THREE.MeshStandardMaterial({
        map: granPair.map, bumpMap: granPair.bumpMap, bumpScale: 0.06, roughness: 0.72, metalness: 0.1
    });
    const bronze = new THREE.MeshStandardMaterial({ color: '#39574e', roughness: 0.34, metalness: 0.72 });
    const water = new THREE.MeshStandardMaterial({ color: '#0f4c5c', emissive: '#0c2c38', emissiveIntensity: 0.24, roughness: 0.06, metalness: 0.52 });
    const sprayMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.36 });

    const steps1 = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.8, 0.36, 8), granite); steps1.position.y = 0.16;
    const steps2 = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 8.0, 0.32, 8), granite); steps2.position.y = 0.46;
    const basinRim = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.0, 0.78, 16), granite); basinRim.position.y = 0.88;
    const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.22, 8, 24), granite);
    rimTorus.rotation.x = Math.PI * 0.5; rimTorus.position.y = 1.28;
    const waterPool = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 6.3, 0.22, 16), water); waterPool.position.y = 1.20;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.7, 2.8, 8), granite); pedestal.position.y = 2.55;
    const upperBasin = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 1.30, 0.68, 20), granite); upperBasin.position.y = 4.15;
    const upperShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.32, 2.7, 8), granite); upperShaft.position.y = 5.65;
    const obeliskCap = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 0.92, 0.36, 8), granite); obeliskCap.position.y = 7.1;

    // Summital Allegorical Loire Statue (draped torso, outstretched arm, head, crown & trident)
    const stSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.62, 1.35, 10), bronze); stSkirt.position.y = 7.95;
    const stTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.92, 10), bronze); stTorso.position.y = 9.0;
    const stArm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.95, 6), bronze);
    stArm.position.set(-0.42, 9.25, 0.15); stArm.rotation.z = 0.85;
    const stHead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), bronze); stHead.position.y = 9.72;
    const trident = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6), bronze); trident.position.set(0.42, 9.15, 0);
    g.add(steps1, steps2, basinRim, rimTorus, waterPool, pedestal, upperBasin, upperShaft, obeliskCap, stSkirt, stTorso, stArm, stHead, trident);

    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const rBase = 4.55;
        const pl = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.55, 0.92), granite);
        pl.position.set(Math.cos(a) * rBase, 1.50, Math.sin(a) * rBase);
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.30, 1.15, 8), bronze);
        body.position.set(Math.cos(a) * rBase, 2.32, Math.sin(a) * rBase);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.65, 6), bronze);
        arm.position.set(Math.cos(a) * (rBase - 0.25), 2.65, Math.sin(a) * (rBase - 0.25));
        arm.rotation.z = Math.cos(a) * 0.7; arm.rotation.x = -Math.sin(a) * 0.7;
        const hd = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), bronze);
        hd.position.set(Math.cos(a) * rBase, 3.05, Math.sin(a) * rBase);
        const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.10, 1.8, 6), sprayMat);
        jet.position.set(Math.cos(a) * (rBase - 0.8), 2.05, Math.sin(a) * (rBase - 0.8));
        jet.rotation.z = Math.cos(a) * 0.45;
        jet.rotation.x = -Math.sin(a) * 0.45;
        g.add(pl, body, arm, hd, jet);
    }
    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 8.8, 8.8);
    return pos;
}

function buildOperaGraslin(root, getTerrainY) {
    const pos = { x: -355.0, z: -126.0 };
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const tuffeau = new THREE.MeshStandardMaterial({
        map: getMonumentStoneTexture('#e8e0cf', '#c9bfa8'), roughness: 0.80
    });
    const slate = new THREE.MeshStandardMaterial({ color: '#27303f', roughness: 0.56, metalness: 0.25 });
    const bronze = new THREE.MeshStandardMaterial({ color: '#5c5246', roughness: 0.45, metalness: 0.65 });
    const lanternMat = new THREE.MeshStandardMaterial({ color: '#fff3cc', emissive: '#fbbf24', emissiveIntensity: 0.85 });

    // Grounded podium + 8-step monumental limestone staircase facing Place Graslin (+Z)
    const podium = new THREE.Mesh(new THREE.BoxGeometry(26, 2.6, 30), tuffeau); podium.position.set(0, 0.8, 0);
    for (let s = 0; s < 8; s++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.22, 6.8 - s * 0.72), tuffeau);
        step.position.set(0, 0.11 + s * 0.22, 18.2 - s * 0.36);
        g.add(step);
    }
    // Deep recessed shadowy portico (+Z wall set back at z=9.2, columns standing forward at z=14.8)
    const body = new THREE.Mesh(new THREE.BoxGeometry(24, 15.5, 22), tuffeau); body.position.set(0, 9.8, -1.8);
    const porticoFloor = new THREE.Mesh(new THREE.BoxGeometry(23.5, 0.8, 6.8), tuffeau); porticoFloor.position.set(0, 1.85, 12.6);
    const roofBox = new THREE.Mesh(new THREE.BoxGeometry(22, 4.2, 21), slate); roofBox.position.set(0, 19.6, -2);
    g.add(podium, body, porticoFloor, roofBox);
    const foyerDoorMat = new THREE.MeshStandardMaterial({ color: '#3b2416', emissive: '#92400e', emissiveIntensity: 0.28, roughness: 0.72 });
    [-5.0, 0, 5.0].forEach(dx => {
        const door = new THREE.Mesh(new THREE.BoxGeometry(2.6, 5.6, 0.6), foyerDoorMat);
        door.position.set(dx, 4.9, 9.3);
        g.add(door);
    });

    // Inscribed frieze sign "THÉÂTRE GRASLIN" + cornice + attic + 8 sculpted Muses
    const friezeC = document.createElement('canvas'); friezeC.width = 512; friezeC.height = 64;
    const fCtx = friezeC.getContext('2d');
    fCtx.fillStyle = '#e5dcc9'; fCtx.fillRect(0, 0, 512, 64);
    fCtx.fillStyle = '#3f382e'; fCtx.font = 'bold 30px serif'; fCtx.textAlign = 'center';
    fCtx.fillText('THÉÂTRE BASSLIN', 256, 43);
    const friezeTex = new THREE.CanvasTexture(fCtx.canvas);
    if ('colorSpace' in friezeTex && THREE.SRGBColorSpace) friezeTex.colorSpace = THREE.SRGBColorSpace;

    const entab = new THREE.Mesh(new THREE.BoxGeometry(24.4, 2.3, 6.8), tuffeau);
    entab.position.set(0, 15.4, 12.4);
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.6), new THREE.MeshStandardMaterial({ map: friezeTex, roughness: 0.8 }));
    signBoard.position.set(0, 15.4, 15.85);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(25.0, 0.65, 7.6), tuffeau);
    cornice.position.set(0, 16.75, 12.4);
    const attic = new THREE.Mesh(new THREE.BoxGeometry(23.8, 2.2, 3.0), tuffeau);
    attic.position.set(0, 18.0, 14.2);
    g.add(entab, signBoard, cornice, attic);

    for (let i = 0; i < 8; i++) {
        const cx = -9.8 + i * 2.8;
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.65, 1.4), tuffeau); base.position.set(cx, 2.4, 14.8);
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.56, 11.4, 14), tuffeau); col.position.set(cx, 8.4, 14.8);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.48, 0.85, 8), tuffeau); cap.position.set(cx, 14.2, 14.8);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 0.85), tuffeau); plinth.position.set(cx, 19.35, 15.0);
        const mBody = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.75, 8), bronze); mBody.position.set(cx, 20.5, 15.0);
        const mHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), bronze); mHead.position.set(cx, 21.55, 15.0);
        g.add(base, col, cap, plinth, mBody, mHead);
        if (i === 1 || i === 3 || i === 4 || i === 6) {
            const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), lanternMat);
            lamp.position.set(cx, 5.2, 15.9);
            g.add(lamp);
        }
    }
    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 13.5, 18.5);
    return pos;
}

function buildPalaisBourse(root, getTerrainY) {
    const pos = { x: -76.9, z: -29.5 };
    const y0 = getTerrainY(pos.x, pos.z);
    const g = new THREE.Group();
    g.position.set(pos.x, y0, pos.z);

    const tuffPair = getMonumentStonePair('#e5dcc8', '#c3b9a2', 5, 3);
    const tuffeau = new THREE.MeshStandardMaterial({
        map: tuffPair.map, bumpMap: tuffPair.bumpMap, bumpScale: 0.06, roughness: 0.80
    });
    const slate = new THREE.MeshStandardMaterial({ color: '#273140', roughness: 0.56, metalness: 0.24 });
    const glassWin = new THREE.MeshStandardMaterial({ color: '#1b2938', roughness: 0.18, metalness: 0.55 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(28, 14.5, 20), tuffeau); body.position.set(0, 7.0, 0);
    const roof = makeGableRoofMesh(20.6, 5.5, 28.6, slate);
    roof.rotation.y = Math.PI * 0.5;
    roof.position.set(0, 14.25, 0);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(29.0, 0.75, 21.0), tuffeau);
    cornice.position.set(0, 14.1, 0);
    g.add(body, cornice, roof);

    // North-west classical Ionic portico & triangular pediment (-Z)
    const entabN = new THREE.Mesh(new THREE.BoxGeometry(16, 2.0, 3.6), tuffeau); entabN.position.set(0, 13.2, -11.2);
    const pedN = makeGableRoofMesh(16.4, 3.6, 3.8, tuffeau); pedN.position.set(0, 14.2, -11.2);
    g.add(entabN, pedN);
    for (let i = 0; i < 6; i++) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 11.8, 10), tuffeau);
        col.position.set(-6.5 + i * 2.6, 6.0, -11.8);
        g.add(col);
    }

    // East neoclassical colonnade & pediment facing Place du Commerce (+X)
    const entabE = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 17.5), tuffeau); entabE.position.set(15.2, 13.2, 0);
    const pedE = makeGableRoofMesh(17.8, 3.8, 3.6, tuffeau);
    pedE.rotation.y = Math.PI * 0.5;
    pedE.position.set(15.2, 14.2, 0);
    g.add(entabE, pedE);
    for (let i = 0; i < 6; i++) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 11.8, 10), tuffeau);
        col.position.set(15.8, 6.0, -7.0 + i * 2.8);
        g.add(col);
    }

    // Pilasters and tall arched neoclassical windows along all flanks
    [-4.8, 0, 4.8].forEach(wz => {
        [4.2, 9.5].forEach(wy => {
            const wE = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.4, 1.8), glassWin); wE.position.set(14.05, wy, wz);
            const wW = wE.clone(); wW.position.x = -14.05;
            g.add(wE, wW);
        });
    });
    [-10, -5, 0, 5, 10].forEach(wx => {
        [4.2, 9.5].forEach(wy => {
            const wS = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.4, 0.4), glassWin); wS.position.set(wx, wy, 10.05);
            const wN = wS.clone(); wN.position.z = -10.05;
            g.add(wS, wN);
        });
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.85, 13.5, 0.5), tuffeau);
        pil.position.set(wx + 2.5, 7.0, 10.1);
        g.add(pil);
    });

    registerMonumentGroup(g, root);
    pushCol(pos.x, pos.z, 16.5, 12.5);
    return pos;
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

function buildLoireQuayParapets(root, getTerrainY) {
    const pts = [
        [-650, 354], [-590, 334], [-530, 314], [-470, 294], [-410, 304],
        [-350, 314], [-290, 334], [-170, 364], [-50, 384], [130, 424], [310, 454]
    ];
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.88 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.72 });
    const g = new THREE.Group();
    for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
        const gy = Math.max(0.2, getTerrainY(mx, mz));
        const yaw = Math.atan2(dx, dz);
        const wall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.95, len), stoneMat);
        wall.position.set(mx, gy + 0.35, mz);
        wall.rotation.y = yaw;
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, len), railMat);
        rail.position.set(mx, gy + 0.92, mz);
        rail.rotation.y = yaw;
        g.add(wall, rail);
    }
    registerMonumentGroup(g, root);
}

export function buildNantesMonuments(root, getTerrainY) {
    _monumentColliders.length = 0;
    _monumentAviationLights.length = 0;
    _monumentUplightSpots.length = 0;

    createBridges(root, getTerrainY);
    buildLoireQuayParapets(root, getTerrainY);
    const placed = {
        tourBretagne: buildTourBretagne(root, getTerrainY),
        chateau: buildChateauDucs(root, getTerrainY),
        cathedrale: buildCathedrale(root, getTerrainY),
        grueJaune: buildGrueTitanJaune(root, getTerrainY),
        nefs: buildNefsMachines(root, getTerrainY),
        tourLU: buildTourLU(root, getTerrainY),
        placeRoyale: buildFontainePlaceRoyale(root, getTerrainY),
        operaGraslin: buildOperaGraslin(root, getTerrainY),
        palaisBourse: buildPalaisBourse(root, getTerrainY),
        passagePommeraye: buildPassagePommeraye(root, getTerrainY)
    };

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
        _elephantGroup.rotation.y = Math.sin(tSec * 0.25) * 0.12;
    }
    if (_tourBretagneGlassMat) {
        _tourBretagneGlassMat.emissiveIntensity = isNight ? 1.15 : (isGolden ? 0.45 : 0.04);
    }
    if (_tourPodiumMat) _tourPodiumMat.emissiveIntensity = isNight ? 1.25 : (isGolden ? 0.85 : 0.16);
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
