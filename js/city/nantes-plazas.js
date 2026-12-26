import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';
import { addGroundDetail, getPaving } from './city-materials.js';

let _plazaGroup = null;
let _guinguetteMat = null;
let _kioskGlowMat = null;
let _miroirSprayGroup = null;
let _jdpFountainJet = null;
const _plazaWaterMats = [];

function createRadialCobbleTexture(mode) {
    const S = 1024;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const b = document.createElement('canvas'); b.width = S; b.height = S;
    const rC = document.createElement('canvas'); rC.width = S; rC.height = S;
    const ctx = c.getContext('2d');
    const bCtx = b.getContext('2d');
    const rCtx = rC.getContext('2d');
    const cx = S * 0.5, cy = S * 0.5;

    bCtx.fillStyle = 'rgb(148,148,148)'; bCtx.fillRect(0, 0, S, S);
    rCtx.fillStyle = 'rgb(218,218,218)'; rCtx.fillRect(0, 0, S, S);

    if (mode === 'royale') {
        ctx.fillStyle = '#8b919a'; ctx.fillRect(0, 0, S, S);
        const rings = [492, 415, 325, 240, 170, 114];
        rings.forEach((rad, idx) => {
            ctx.fillStyle = (idx % 2 === 0) ? '#969ca5' : '#808690';
            ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(58, 65, 76, 0.58)'; ctx.lineWidth = 3.5; ctx.stroke();
            bCtx.strokeStyle = 'rgb(90,90,90)'; bCtx.lineWidth = 4;
            bCtx.beginPath(); bCtx.arc(cx, cy, rad, 0, Math.PI * 2); bCtx.stroke();
        });
        // Radial paving fan joints & subtle granite sector bands
        for (let r = 135; r <= 475; r += 26) {
            ctx.strokeStyle = 'rgba(60, 66, 76, 0.24)'; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
        }
        for (let a = 0; a < 48; a++) {
            const ang = (a / 48) * Math.PI * 2;
            const major = (a % 3 === 0);
            ctx.strokeStyle = major ? 'rgba(55, 62, 74, 0.45)' : 'rgba(65, 72, 82, 0.22)';
            ctx.lineWidth = major ? 3.0 : 1.5;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * 114, cy + Math.sin(ang) * 114);
            ctx.lineTo(cx + Math.cos(ang) * 492, cy + Math.sin(ang) * 492);
            ctx.stroke();
        }
    } else if (mode === 'graslin') {
        ctx.fillStyle = '#9297a0'; ctx.fillRect(0, 0, S, S);
        for (let r = 70; r <= 500; r += 22) {
            ctx.strokeStyle = (r % 66 === 0) ? 'rgba(82, 88, 98, 0.55)' : 'rgba(104, 110, 120, 0.36)';
            ctx.lineWidth = (r % 66 === 0) ? 2.6 : 1.5;
            ctx.beginPath(); ctx.arc(cx, cy - 120, r, 0, Math.PI * 2); ctx.stroke();
            bCtx.strokeStyle = 'rgb(102,102,102)'; bCtx.lineWidth = 2;
            bCtx.beginPath(); bCtx.arc(cx, cy - 120, r, 0, Math.PI * 2); bCtx.stroke();
        }
        ctx.strokeStyle = 'rgba(68, 74, 84, 0.28)'; ctx.lineWidth = 1.6;
        for (let a = 0; a < 48; a++) {
            const ang = (a / 48) * Math.PI * 2;
            ctx.beginPath(); ctx.moveTo(cx, cy - 120);
            ctx.lineTo(cx + Math.cos(ang) * 530, (cy - 120) + Math.sin(ang) * 530);
            ctx.stroke();
        }
    } else if (mode === 'bouffay') {
        ctx.fillStyle = '#6f6a63'; ctx.fillRect(0, 0, S, S);
        const tones = ['#857e74', '#767068', '#8f887d', '#6b655e'];
        for (let y = 0; y < S; y += 18) {
            const off = (Math.floor(y / 18) % 2) * 13;
            for (let x = -26; x < S + 26; x += 26) {
                const idx = Math.abs((x * 13 + y * 7) % tones.length);
                ctx.fillStyle = tones[idx];
                ctx.fillRect(x + off + 1.5, y + 1.5, 23, 15);
                bCtx.fillStyle = idx % 2 === 0 ? 'rgb(185,185,185)' : 'rgb(162,162,162)';
                bCtx.fillRect(x + off + 2, y + 2, 22, 14);
            }
        }
        ctx.strokeStyle = 'rgba(72, 68, 64, 0.65)'; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.arc(cx, cy, 460, 0, Math.PI * 2); ctx.stroke();
    } else {
        ctx.fillStyle = '#9b9a94'; ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y += 30) {
            for (let x = 0; x < S; x += 44) {
                const off = (Math.floor(y / 30) % 2) * 22;
                const g = 152 + (((x * 11 + y * 17) % 15) - 7);
                ctx.fillStyle = `rgb(${g}, ${g - 2}, ${g - 6})`;
                ctx.fillRect(x + off + 1.5, y + 1.5, 41, 27);
                bCtx.fillStyle = 'rgb(176,176,176)';
                bCtx.fillRect(x + off + 2, y + 2, 40, 26);
            }
        }
    }

    // Subtle organic granite grain & realistic pedestrian wear patina
    for (let i = 0; i < 4800; i++) {
        const px = (i * 199) % S, py = (i * 353) % S;
        ctx.fillStyle = (i % 3 === 0) ? 'rgba(255,255,255,0.045)' : 'rgba(20,24,30,0.055)';
        ctx.fillRect(px, py, 2 + (i % 3), 2 + (i % 2));
    }
    for (let i = 0; i < 45; i++) {
        const wx = ((i * 227) % (S - 120)) + 60;
        const wy = ((i * 389) % (S - 120)) + 60;
        const rad = 28 + (i % 55);
        const wg = ctx.createRadialGradient(wx, wy, 2, wx, wy, rad);
        wg.addColorStop(0, i % 2 === 0 ? 'rgba(35,38,44,0.09)' : 'rgba(215,212,202,0.07)');
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(wx, wy, rad, 0, Math.PI * 2); ctx.fill();

        const rg = rCtx.createRadialGradient(wx, wy, 2, wx, wy, rad);
        rg.addColorStop(0, i % 2 === 0 ? 'rgba(170,170,170,0.35)' : 'rgba(240,240,240,0.25)');
        rg.addColorStop(1, 'rgba(218,218,218,0)');
        rCtx.fillStyle = rg;
        rCtx.beginPath(); rCtx.arc(wx, wy, rad, 0, Math.PI * 2); rCtx.fill();
    }

    const wrap = (cv, srgb) => {
        const t = new THREE.CanvasTexture(cv);
        t.anisotropy = 4;
        if (srgb && 'colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    return { map: wrap(c, true), bumpMap: wrap(b, false), roughnessMap: wrap(rC, false) };
}

function createBlackGraniteWaterTexture() {
    const S = 512;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#141c24'; ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 32) {
        ctx.strokeStyle = 'rgba(8, 12, 18, 0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
    }
    for (let x = 0; x < S; x += 64) {
        ctx.strokeStyle = 'rgba(8, 12, 18, 0.45)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
    }
    for (let i = 0; i < 3200; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(90,110,130,0.08)' : 'rgba(5,8,12,0.12)';
        ctx.fillRect((i * 137) % S, (i * 293) % S, 2, 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 6);
    if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

function createMistDiscTexture() {
    const S = 128;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(235, 246, 255, 0.72)');
    g.addColorStop(0.45, 'rgba(218, 236, 250, 0.28)');
    g.addColorStop(1, 'rgba(210, 230, 245, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

function makeMntConformingDiscGeo(cx, cz, radius, radialSegs, segs, getTerrainY, yOffset) {
    const geo = new THREE.CircleGeometry(radius, segs);
    geo.rotateX(-Math.PI / 2);
    // Add concentric subdivisions for smooth terrain hugging by remapping a polar ring grid
    const pos = [];
    const uv = [];
    const idx = [];
    pos.push(0, getTerrainY(cx, cz) + yOffset, 0);
    uv.push(0.5, 0.5);
    for (let r = 1; r <= radialSegs; r++) {
        const rad = (r / radialSegs) * radius;
        for (let s = 0; s < segs; s++) {
            const ang = (s / segs) * Math.PI * 2;
            const lx = Math.cos(ang) * rad;
            const lz = Math.sin(ang) * rad;
            pos.push(lx, getTerrainY(cx + lx, cz + lz) + yOffset, lz);
            uv.push(0.5 + (lx / (radius * 2)), 0.5 - (lz / (radius * 2)));
        }
    }
    for (let s = 0; s < segs; s++) {
        const next = (s + 1) % segs;
        idx.push(0, 1 + next, 1 + s);
    }
    for (let r = 1; r < radialSegs; r++) {
        const row0 = 1 + (r - 1) * segs;
        const row1 = 1 + r * segs;
        for (let s = 0; s < segs; s++) {
            const next = (s + 1) % segs;
            idx.push(row0 + s, row0 + next, row1 + next);
            idx.push(row0 + s, row1 + next, row1 + s);
        }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setIndex(idx);
    out.computeVertexNormals();
    geo.dispose();
    return out;
}

function makeMntConformingRectGeo(cx, cz, w, d, segsX, segsZ, getTerrainY, yOffset) {
    const geo = new THREE.PlaneGeometry(w, d, segsX, segsZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i), lz = pos.getZ(i);
        pos.setY(i, getTerrainY(cx + lx, cz + lz) + yOffset);
    }
    geo.computeVertexNormals();
    return geo;
}

function addCafeCluster(parent, cx, cz, getTerrainY, count, radius, parasolHex, mats) {
    const tableGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 12);
    const pedGeo = new THREE.CylinderGeometry(0.035, 0.14, 0.72, 8);
    const seatGeo = new THREE.BoxGeometry(0.38, 0.04, 0.36);
    const backGeo = new THREE.BoxGeometry(0.36, 0.38, 0.04);
    const cLegGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.44, 5);
    const poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.35, 6);
    const capGeo = new THREE.ConeGeometry(1.32, 0.44, 8);
    const valanceGeo = new THREE.CylinderGeometry(1.30, 1.30, 0.14, 8, 1, true);
    const paraMat = new THREE.MeshStandardMaterial({ color: parasolHex, roughness: 0.78, side: THREE.DoubleSide });
    const wickerMat = new THREE.MeshStandardMaterial({ color: parasolHex === '#14532d' ? '#7f1d1d' : '#a88a68', roughness: 0.72 });
    setupMaterialForCsm(paraMat);
    setupMaterialForCsm(wickerMat);

    const addChair = (px, gy, pz, faceAngle) => {
        const ch = new THREE.Group();
        ch.position.set(px, gy, pz);
        ch.rotation.y = faceAngle;
        const seat = new THREE.Mesh(seatGeo, wickerMat); seat.position.y = 0.44;
        const back = new THREE.Mesh(backGeo, wickerMat); back.position.set(0, 0.65, -0.16); back.rotation.x = -0.10;
        ch.add(seat, back);
        [[-0.15, -0.14], [0.15, -0.14], [-0.15, 0.14], [0.15, 0.14]].forEach(([lx, lz]) => {
            const lg = new THREE.Mesh(cLegGeo, mats.iron);
            lg.position.set(lx, 0.22, lz);
            ch.add(lg);
        });
        ch.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        parent.add(ch);
    };

    for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + 0.35;
        const tx = cx + Math.cos(ang) * radius;
        const tz = cz + Math.sin(ang) * radius;
        const gy = getTerrainY(tx, tz) - 0.02;
        const t = new THREE.Mesh(tableGeo, mats.marble); t.position.set(tx, gy + 0.74, tz);
        const p = new THREE.Mesh(pedGeo, mats.iron); p.position.set(tx, gy + 0.36, tz);
        t.castShadow = true; t.receiveShadow = true; p.castShadow = true; p.receiveShadow = true;
        parent.add(t, p);
        addChair(tx - 0.58, gy, tz, Math.PI * 0.5);
        addChair(tx + 0.58, gy, tz, -Math.PI * 0.5);
        if (i % 2 === 0) {
            const pp = new THREE.Mesh(poleGeo, mats.iron); pp.position.set(tx, gy + 1.18, tz);
            const pc = new THREE.Mesh(capGeo, paraMat); pc.position.set(tx, gy + 2.40, tz);
            const pv = new THREE.Mesh(valanceGeo, paraMat); pv.position.set(tx, gy + 2.13, tz);
            pp.castShadow = true; pc.castShadow = true; pc.receiveShadow = true;
            parent.add(pp, pc, pv);
        }
    }
}

function addWallaceFountain(parent, x, z, getTerrainY, mats) {
    const gy = getTerrainY(x, z) - 0.02;
    const grp = new THREE.Group();
    grp.position.set(x, gy, z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.45, 0.95, 8), mats.wallaceGreen); base.position.y = 0.48;
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.32, 0.24, 8), mats.wallaceGreen); basin.position.y = 1.05;
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        const cary = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6), mats.wallaceGreen);
        cary.position.set(Math.cos(a) * 0.24, 1.55, Math.sin(a) * 0.24);
        grp.add(cary);
    }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.wallaceGreen); dome.position.y = 2.02;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.35, 8), mats.wallaceGreen); top.position.y = 2.52;
    grp.add(base, basin, dome, top);
    grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    parent.add(grp);
}

function addPlanterBox(parent, x, z, getTerrainY, mats, flowerHex = '#e11d48') {
    const gy = getTerrainY(x, z) - 0.02;
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.55, 0.65), mats.stone); box.position.set(x, gy + 0.28, z);
    const bush = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), mats.hedge); bush.scale.set(1.4, 0.75, 0.7); bush.position.set(x, gy + 0.68, z);
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), new THREE.MeshStandardMaterial({ color: flowerHex, roughness: 0.7 }));
    fl.position.set(x + 0.25, gy + 0.78, z);
    [box, bush, fl].forEach(m => { m.castShadow = true; m.receiveShadow = true; setupMaterialForCsm(m.material); parent.add(m); });
}

export function buildNantesPlazas(root, getTerrainY) {
    if (_plazaGroup) root.remove(_plazaGroup);
    _plazaGroup = new THREE.Group();
    _plazaGroup.name = 'NantesGrandPlazas';
    _plazaWaterMats.length = 0;

    const mats = {
        iron: new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.38, metalness: 0.78 }),
        marble: new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.24 }),
        chair: new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.35 }),
        wallaceGreen: new THREE.MeshStandardMaterial({ color: '#064e3b', roughness: 0.42, metalness: 0.35 }),
        stone: new THREE.MeshStandardMaterial({ color: '#c7bfb0', roughness: 0.84 }),
        hedge: new THREE.MeshStandardMaterial({ color: '#2d5a2e', roughness: 0.88 }),
        sandPath: new THREE.MeshStandardMaterial({ color: '#d5c7a8', roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -3 }),
        lawn: new THREE.MeshStandardMaterial({ color: '#39693b', roughness: 0.90, polygonOffset: true, polygonOffsetFactor: -2 }),
        gold: new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.3, metalness: 0.75 }),
        glassWhite: new THREE.MeshStandardMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.44, roughness: 0.1, metalness: 0.55 }),
        whiteIron: new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.45, metalness: 0.45 })
    };
    Object.values(mats).forEach(m => { if (!m.transparent) setupMaterialForCsm(m); });

    const mkDiscMat = (mode) => {
        const pair = getPaving(mode === 'pierre' ? 'slab' : 'sett');
        const m = new THREE.MeshStandardMaterial({
            map: pair.map,
            bumpMap: pair.bumpMap,
            bumpScale: 1.2,
            roughness: 0.88,
            metalness: 0.04,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3
        });
        m.color.set('#cfc8bb');
        addGroundDetail(m, 0, { tile: pair.tile });
        setupMaterialForCsm(m);
        return m;
    };

    // 1. PLACE ROYALE (-54, -201) — Concentric Granite Paving + 4 Terrace Rings + 2 Wallace Fountains
    {
        const cx = -54.0, cz = -201.0;
        const disc = new THREE.Mesh(makeMntConformingDiscGeo(cx, cz, 25.5, 8, 36, getTerrainY, -0.02), mkDiscMat('royale'));
        disc.position.set(cx, 0, cz);
        disc.receiveShadow = true;
        _plazaGroup.add(disc);
        addCafeCluster(_plazaGroup, cx, cz, getTerrainY, 8, 17.5, '#f5efe6', mats);
        addWallaceFountain(_plazaGroup, cx - 18.5, cz - 14.0, getTerrainY, mats);
        addWallaceFountain(_plazaGroup, cx + 18.5, cz + 14.0, getTerrainY, mats);
        addPlanterBox(_plazaGroup, cx - 11.5, cz - 11.5, getTerrainY, mats, '#e11d48');
        addPlanterBox(_plazaGroup, cx + 11.5, cz + 11.5, getTerrainY, mats, '#f59e0b');
    }

    // 2. PLACE GRASLIN (-356, -86) — Fan-Paved Parvis + Brasserie Terrace + Floral Planters
    {
        const cx = -356.0, cz = -86.0;
        const disc = new THREE.Mesh(makeMntConformingDiscGeo(cx, cz, 24.0, 8, 32, getTerrainY, -0.02), mkDiscMat('graslin'));
        disc.position.set(cx, 0, cz);
        disc.receiveShadow = true;
        _plazaGroup.add(disc);
        addCafeCluster(_plazaGroup, cx + 14.5, cz + 4.0, getTerrainY, 5, 5.5, '#14532d', mats);
        addCafeCluster(_plazaGroup, cx - 14.5, cz + 4.0, getTerrainY, 5, 5.5, '#7f1d1d', mats);
        addPlanterBox(_plazaGroup, cx - 11.0, cz - 16.0, getTerrainY, mats, '#e11d48');
        addPlanterBox(_plazaGroup, cx + 11.0, cz - 16.0, getTerrainY, mats, '#e11d48');
    }

    // 3. PLACE DU BOUFFAY (336, -208) — Medieval Cobbles + Lively Terraces + Evening Guinguette String Lights
    {
        const cx = 336.0, cz = -208.0;
        const disc = new THREE.Mesh(makeMntConformingDiscGeo(cx, cz, 22.0, 7, 32, getTerrainY, -0.02), mkDiscMat('bouffay'));
        disc.position.set(cx, 0, cz);
        disc.receiveShadow = true;
        _plazaGroup.add(disc);
        addCafeCluster(_plazaGroup, cx + 6.0, cz + 4.0, getTerrainY, 6, 7.2, '#7f1d1d', mats);
        addCafeCluster(_plazaGroup, cx - 7.0, cz - 6.0, getTerrainY, 6, 6.2, '#f5efe6', mats);
        addWallaceFountain(_plazaGroup, cx - 15.0, cz + 11.0, getTerrainY, mats);

        _guinguetteMat = new THREE.MeshBasicMaterial({ color: '#fde68a' });
        const polePts = [[cx - 12, cz - 10], [cx + 12, cz - 10], [cx + 12, cz + 10], [cx - 12, cz + 10]];
        polePts.forEach(([px, pz], idx) => {
            const gy = getTerrainY(px, pz) - 0.02;
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.4, 6), mats.iron);
            p.position.set(px, gy + 2.2, pz); p.castShadow = true; _plazaGroup.add(p);
            const nxt = polePts[(idx + 1) % polePts.length];
            const ngy = getTerrainY(nxt[0], nxt[1]) - 0.02;
            for (let b = 1; b <= 7; b++) {
                const t = b / 8;
                const sag = Math.sin(t * Math.PI) * 0.55;
                const bx = px + (nxt[0] - px) * t, bz = pz + (nxt[1] - pz) * t;
                const by = (gy * (1 - t) + ngy * t) + 4.25 - sag;
                const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), _guinguetteMat);
                bulb.position.set(bx, by, bz);
                _plazaGroup.add(bulb);
            }
        });
    }

    // 4. PLACE SAINT-PIERRE (522, -598) — Pale Limestone Forecourt Parvis in Front of Cathedrale
    {
        const cx = 522.0, cz = -598.0;
        const rect = new THREE.Mesh(makeMntConformingRectGeo(cx, cz, 34, 28, 6, 6, getTerrainY, -0.02), mkDiscMat('pierre'));
        rect.position.set(cx, 0, cz);
        rect.receiveShadow = true;
        _plazaGroup.add(rect);
    }

    // 5. MIROIR D'EAU & ESPLANADE DU CHÂTEAU (564, -338) — Iconic Reflective Granite Sheet + Water Mists + Lawn
    {
        const cx = 564.0, cz = -338.0;
        const gy = getTerrainY(cx, cz);
        const lawnGeo = makeMntConformingRectGeo(cx, cz, 44, 58, 8, 10, getTerrainY, -0.03);
        const lawn = new THREE.Mesh(lawnGeo, mats.lawn);
        lawn.position.set(cx, 0, cz);
        lawn.receiveShadow = true;
        _plazaGroup.add(lawn);

        const graniteRimMat = new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.72, metalness: 0.08 });
        setupMaterialForCsm(graniteRimMat);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(20, 0.24, 36), graniteRimMat);
        rim.position.set(cx, gy + 0.04, cz);
        rim.receiveShadow = true;
        _plazaGroup.add(rim);

        const mirrorMat = new THREE.MeshStandardMaterial({
            map: createBlackGraniteWaterTexture(),
            color: '#1b2631',
            emissive: '#091520',
            emissiveIntensity: 0.16,
            roughness: 0.04,
            metalness: 0.65
        });
        setupMaterialForCsm(mirrorMat);
        _plazaWaterMats.push(mirrorMat);
        const mirrorSheet = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.26, 33.6), mirrorMat);
        mirrorSheet.position.set(cx, gy + 0.06, cz);
        mirrorSheet.receiveShadow = true;
        _plazaGroup.add(mirrorSheet);

        _miroirSprayGroup = new THREE.Group();
        _miroirSprayGroup.userData.dynamic = true;
        const mistMat = new THREE.MeshBasicMaterial({
            map: createMistDiscTexture(),
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        const microJetMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.24 });
        for (let iz = -12; iz <= 12; iz += 6) {
            for (let ix = -5; ix <= 5; ix += 5) {
                const mistCloud = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), mistMat);
                mistCloud.rotation.x = -Math.PI * 0.5;
                mistCloud.position.set(cx + ix, gy + 0.24, cz + iz);
                const microJet = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.65, 6), microJetMat);
                microJet.position.set(cx + ix, gy + 0.45, cz + iz);
                _miroirSprayGroup.add(mistCloud, microJet);
            }
        }
        _plazaGroup.add(_miroirSprayGroup);
    }

    // 6. PLACE DU COMMERCE (-14, -56) & SQUARE FEYDEAU (225, 32)
    {
        const comX = -14.0, comZ = -56.0;
        const comRect = new THREE.Mesh(makeMntConformingRectGeo(comX, comZ, 38, 42, 6, 6, getTerrainY, -0.02), mkDiscMat('pierre'));
        comRect.position.set(comX, 0, comZ);
        comRect.receiveShadow = true;
        _plazaGroup.add(comRect);

        // Octagonal Nantes Glass-and-Iron Kiosk at Place du Commerce
        const kx = comX + 8, kz = comZ - 8;
        const kGy = getTerrainY(kx, kz);
        const kBase = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 0.35, 8), mats.stone); kBase.position.set(kx, kGy + 0.17, kz);
        const kPlinth = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.85, 1.05, 8), mats.wallaceGreen); kPlinth.position.set(kx, kGy + 0.85, kz);
        const kCounter = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 2.95, 0.10, 8), mats.marble); kCounter.position.set(kx, kGy + 1.38, kz);
        const kGlassMat = new THREE.MeshStandardMaterial({ color: '#dbeafe', transparent: true, opacity: 0.30, roughness: 0.08, metalness: 0.60 });
        const kGlass = new THREE.Mesh(new THREE.CylinderGeometry(2.60, 2.60, 1.95, 8), kGlassMat); kGlass.position.set(kx, kGy + 2.38, kz);
        _kioskGlowMat = new THREE.MeshStandardMaterial({ color: '#3a2c20', emissive: '#f59e0b', emissiveIntensity: 0.25, roughness: 0.7 });
        const kCore = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 1.8, 8), _kioskGlowMat); kCore.position.set(kx, kGy + 2.25, kz);
        const kCornice = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 2.90, 0.32, 8), mats.wallaceGreen); kCornice.position.set(kx, kGy + 3.45, kz);
        const kRoof = new THREE.Mesh(new THREE.ConeGeometry(3.65, 1.75, 8), new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.38 }));
        setupMaterialForCsm(kRoof.material);
        kRoof.position.set(kx, kGy + 4.45, kz);
        const kFinial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 0.85, 8), mats.gold); kFinial.position.set(kx, kGy + 5.65, kz);
        for (let col = 0; col < 8; col++) {
            const ca = (col / 8) * Math.PI * 2 + Math.PI / 8;
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.15, 6), mats.wallaceGreen);
            post.position.set(kx + Math.cos(ca) * 2.66, kGy + 2.40, kz + Math.sin(ca) * 2.66);
            post.castShadow = true;
            _plazaGroup.add(post);
        }
        [kBase, kPlinth, kCounter, kCore, kCornice, kRoof, kFinial].forEach(m => { m.castShadow = true; m.receiveShadow = true; _plazaGroup.add(m); });
        _plazaGroup.add(kGlass);

        // Square Feydeau / Cours Franklin-Roosevelt Promenade Lawn + Gravel Promenade
        const feyX = 220.0, feyZ = 32.0;
        const feyLawn = new THREE.Mesh(makeMntConformingRectGeo(feyX, feyZ, 125, 42, 10, 6, getTerrainY, -0.03), mats.lawn);
        feyLawn.position.set(feyX, 0, feyZ);
        feyLawn.receiveShadow = true;
        const feyPath = new THREE.Mesh(makeMntConformingRectGeo(feyX, feyZ, 125, 10, 10, 2, getTerrainY, -0.01), mats.sandPath);
        feyPath.position.set(feyX, 0, feyZ);
        feyPath.receiveShadow = true;
        _plazaGroup.add(feyLawn, feyPath);
    }

    // 7. JARDIN DES PLANTES (1165, -690) — Gravel Winding Walks + Oval Fountain Pond + Palm Conservatory + Botanical Flowerbeds
    {
        const jx = 1165.0, jz = -690.0;
        const jGy = getTerrainY(jx, jz);
        const pathA = new THREE.Mesh(makeMntConformingRectGeo(jx, jz, 130, 8, 12, 2, getTerrainY, -0.01), mats.sandPath);
        pathA.position.set(jx, 0, jz); pathA.rotation.y = 0.25; pathA.receiveShadow = true;
        const pathB = new THREE.Mesh(makeMntConformingRectGeo(jx, jz, 8, 110, 2, 12, getTerrainY, -0.01), mats.sandPath);
        pathB.position.set(jx, 0, jz); pathB.rotation.y = -0.18; pathB.receiveShadow = true;
        _plazaGroup.add(pathA, pathB);

        // Central Botanical Basin & Animated Water Jet
        const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 9.2, 0.55, 24), mats.stone); pondRim.position.set(jx, jGy + 0.22, jz);
        const pondMat = new THREE.MeshStandardMaterial({ color: '#0e4c60', emissive: '#072a36', emissiveIntensity: 0.25, roughness: 0.08, metalness: 0.45 });
        setupMaterialForCsm(pondMat);
        _plazaWaterMats.push(pondMat);
        const pondWater = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 0.58, 24), pondMat); pondWater.position.set(jx, jGy + 0.24, jz);
        _jdpFountainJet = new THREE.Mesh(new THREE.ConeGeometry(0.42, 3.6, 10), new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.46 }));
        _jdpFountainJet.position.set(jx, jGy + 2.0, jz);
        pondRim.castShadow = true; pondRim.receiveShadow = true; pondWater.receiveShadow = true;
        _plazaGroup.add(pondRim, pondWater, _jdpFountainJet);

        // White Cast-Iron & Glass Palm Conservatory (Serre du Jardin des Plantes)
        const sx = jx + 28, sz = jz - 32;
        const sGy = getTerrainY(sx, sz);
        const sBase = new THREE.Mesh(new THREE.BoxGeometry(24, 1.4, 12), mats.stone); sBase.position.set(sx, sGy + 0.7, sz);
        const sHall = new THREE.Mesh(new THREE.BoxGeometry(22.5, 5.2, 10.6), mats.glassWhite); sHall.position.set(sx, sGy + 4.0, sz);
        const sDome = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 22.8, 12, 1, false, 0, Math.PI), mats.glassWhite);
        sDome.rotation.z = Math.PI * 0.5; sDome.rotation.y = Math.PI * 0.5; sDome.position.set(sx, sGy + 6.6, sz);
        _plazaGroup.add(sBase, sHall, sDome);
        for (let r = -10; r <= 10; r += 5) {
            const frame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 7.4, 11.0), mats.whiteIron);
            frame.position.set(sx + r, sGy + 4.8, sz); frame.castShadow = true; _plazaGroup.add(frame);
        }

        // Organic Multi-Layered Botanical Beds (dark soil mound + green foliage tufts + natural pastel/carmine blossoms)
        const soilMat = new THREE.MeshStandardMaterial({ color: '#3b2e22', roughness: 0.94 });
        const leafMats = ['#2a562c', '#366837', '#214524'].map(col => {
            const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.88 });
            setupMaterialForCsm(m);
            return m;
        });
        const blossomMats = ['#f8fafc', '#f472b6', '#c084fc', '#e11d48', '#fcd34d'].map(col => {
            const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.72 });
            setupMaterialForCsm(m);
            return m;
        });
        setupMaterialForCsm(soilMat);

        for (let f = 0; f < 10; f++) {
            const fa = (f / 10) * Math.PI * 2;
            const fx = jx + Math.cos(fa) * 18.5, fz = jz + Math.sin(fa) * 18.5;
            const fGy = getTerrainY(fx, fz);
            const soil = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.5, 0.24, 12), soilMat);
            soil.position.set(fx, fGy + 0.10, fz); soil.receiveShadow = true;
            _plazaGroup.add(soil);

            for (let b = 0; b < 6; b++) {
                const ba = fa + (b / 6) * Math.PI * 2;
                const br = b === 0 ? 0.15 : 0.95 + (b % 2) * 0.42;
                const bx = fx + Math.cos(ba) * br, bz = fz + Math.sin(ba) * br;
                const bGy = getTerrainY(bx, bz);
                const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.62 + (b % 3) * 0.12, 7, 6), leafMats[(f + b) % leafMats.length]);
                shrub.scale.set(1.25, 0.62, 1.15);
                shrub.position.set(bx, bGy + 0.36, bz);
                shrub.castShadow = true; shrub.receiveShadow = true;
                _plazaGroup.add(shrub);

                const fl = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 5), blossomMats[(f + b * 2) % blossomMats.length]);
                fl.position.set(bx + 0.16, bGy + 0.62, bz - 0.12);
                fl.castShadow = true;
                _plazaGroup.add(fl);
            }
        }
    }

    root.add(_plazaGroup);
    return _plazaGroup;
}

export function tickNantesPlazas(tSec, isNight = false, isGolden = false) {
    if (_guinguetteMat) {
        _guinguetteMat.color.set(isNight ? '#fde047' : (isGolden ? '#fbbf24' : '#78716c'));
    }
    if (_kioskGlowMat) {
        _kioskGlowMat.emissiveIntensity = isNight ? 1.15 : (isGolden ? 0.65 : 0.12);
    }
    if (_miroirSprayGroup) {
        const scY = 0.72 + Math.sin(tSec * 2.2) * 0.28;
        for (let i = 0; i < _miroirSprayGroup.children.length; i++) {
            const ch = _miroirSprayGroup.children[i];
            if (i % 2 === 0) ch.scale.setScalar(0.92 + Math.sin(tSec * 1.4 + i) * 0.12);
            else ch.scale.y = scY;
        }
    }
    if (_jdpFountainJet) {
        _jdpFountainJet.scale.y = 0.85 + Math.sin(tSec * 4.5) * 0.22;
    }
}
