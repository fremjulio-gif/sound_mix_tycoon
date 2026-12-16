import { THREE } from '../core/libs.js';
import { getCityGroundHeight, getCityLandmarks, getCityWeatherState } from './city-world.js';
import { setupMaterialForCsm } from './city-postfx.js';

const PED_COUNT = 160;
const CAR_COUNT = 26;
const BUS_COUNT = 6;
const BIKE_COUNT = 12;
const GULL_COUNT = 24;

let _npcRoot = null;
let _pedData = [];
let _carData = [];
let _busData = [];
let _bikeData = [];
let _tramUnits = [];
let _pedMeshes = null;
let _carMeshes = null;
let _busMeshes = null;
let _bikeMeshes = null;
let _boatUnits = [];
let _navibusUnits = [];
let _gullMeshes = null;
let _gullData = [];

let _vipGroup = null;
let _vipEntities = [];
let _billboardGroup = null;
const _billboards = [];

const _dummy = new THREE.Object3D();
const _legDummy = new THREE.Object3D();

function makeDefaultPedestrianHubs() {
    return [
        [-20.3, -516.9],  // Tour Bretagne esplanade
        [-501.2, 756.4],  // Stereolux / Nefs
        [356.2, -224.2],  // Bouffay
        [-196.7, 581.6],  // Quartier Creation
        [680.8, 97.8],    // Olivettes
        [-520.0, 276.0],  // Quai de la Fosse
        [455.0, -385.0],  // Chateau esplanade
        [-55.0, -195.0],  // Place Royale
        [-355.0, -90.0],  // Place Graslin
        [-155.0, -125.0], // Passage Pommeraye
        [95.0, -450.0],   // Cours des 50-Otages
        [520.0, -595.0],  // Cathedrale Place St-Pierre
        [210.0, 15.0],    // Ile Feydeau
        [1140.0, -695.0]  // Jardin des Plantes
    ];
}

function buildPedestrians(root) {
    const jacketPalette = [
        '#1e293b', '#cfc6b8', '#1e3a5f', '#6e242a',
        '#435036', '#9e6b3b', '#3b3f4a', '#2c4c4b', '#52525b', '#7c4728'
    ].map(h => new THREE.Color(h));

    const skinPalette = [
        '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#60391f', '#ffdbac'
    ].map(h => new THREE.Color(h));

    const hairPalette = [
        '#1f1712', '#3f2c1e', '#6e4e2d', '#b08949', '#6b7280', '#9a3412'
    ].map(h => new THREE.Color(h));

    const torsoGeo = new THREE.BoxGeometry(0.36, 0.56, 0.20);
    const headGeo = new THREE.SphereGeometry(0.135, 8, 8);
    const hairGeo = new THREE.SphereGeometry(0.145, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const legGeoL = new THREE.BoxGeometry(0.11, 0.70, 0.12);
    legGeoL.translate(0, -0.35, 0);
    const legGeoR = new THREE.BoxGeometry(0.11, 0.70, 0.12);
    legGeoR.translate(0, -0.35, 0);
    const armGeo = new THREE.BoxGeometry(0.095, 0.52, 0.095);
    armGeo.translate(0, -0.24, 0);

    const torsoMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });
    const headMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.85 });
    [torsoMat, headMat, hairMat, pantsMat].forEach(m => setupMaterialForCsm(m));

    const shadowGeo = new THREE.CircleGeometry(0.36, 10);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowMat = new THREE.MeshBasicMaterial({
        color: '#0b0f17',
        transparent: true,
        opacity: 0.32,
        depthWrite: false
    });
    const shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, PED_COUNT);
    shadowInst.frustumCulled = false;

    const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, PED_COUNT);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, PED_COUNT);
    const hairInst = new THREE.InstancedMesh(hairGeo, hairMat, PED_COUNT);
    const legLInst = new THREE.InstancedMesh(legGeoL, pantsMat, PED_COUNT);
    const legRInst = new THREE.InstancedMesh(legGeoR, pantsMat, PED_COUNT);
    const armLInst = new THREE.InstancedMesh(armGeo, torsoMat, PED_COUNT);
    const armRInst = new THREE.InstancedMesh(armGeo, torsoMat, PED_COUNT);

    [torsoInst, headInst, hairInst, legLInst, legRInst, armLInst, armRInst].forEach(inst => {
        inst.frustumCulled = false;
        inst.castShadow = true;
        inst.receiveShadow = true;
    });

    const hubs = makeDefaultPedestrianHubs();
    _pedData = [];
    const initMat = new THREE.Matrix4();

    for (let i = 0; i < PED_COUNT; i++) {
        const [hx, hz] = hubs[i % hubs.length];
        const r = 8 + (i % 5) * 4.8;
        const pts = [
            [hx - r, hz - r],
            [hx + r, hz - r],
            [hx + r, hz + r],
            [hx - r, hz + r]
        ];
        const segIdx = Math.floor(i / hubs.length) % pts.length;
        const tSeg = (i * 0.37) % 1;
        const a = pts[segIdx];
        const b = pts[(segIdx + 1) % pts.length];
        const px = a[0] + (b[0] - a[0]) * tSeg;
        const pz = a[1] + (b[1] - a[1]) * tSeg;

        _pedData.push({
            pts,
            segIdx,
            tSeg,
            dir: (i % 2 === 0) ? 1 : -1,
            speed: 1.25 + (i % 5) * 0.18,
            phase: i * 0.85,
            x: px,
            z: pz,
            yaw: Math.atan2(b[0] - a[0], b[1] - a[1])
        });

        const coatCol = jacketPalette[i % jacketPalette.length];
        torsoInst.setColorAt(i, coatCol);
        armLInst.setColorAt(i, coatCol);
        armRInst.setColorAt(i, coatCol);
        headInst.setColorAt(i, skinPalette[i % skinPalette.length]);
        hairInst.setColorAt(i, hairPalette[i % hairPalette.length]);
        const gy = getCityGroundHeight(px, pz);
        initMat.makeTranslation(px, gy + 1.0, pz);
        torsoInst.setMatrixAt(i, initMat);
        headInst.setMatrixAt(i, initMat);
        hairInst.setMatrixAt(i, initMat);
        legLInst.setMatrixAt(i, initMat);
        legRInst.setMatrixAt(i, initMat);
        armLInst.setMatrixAt(i, initMat);
        armRInst.setMatrixAt(i, initMat);
        initMat.makeTranslation(px, gy + 0.03, pz);
        shadowInst.setMatrixAt(i, initMat);
    }

    if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
    if (armLInst.instanceColor) armLInst.instanceColor.needsUpdate = true;
    if (armRInst.instanceColor) armRInst.instanceColor.needsUpdate = true;
    if (headInst.instanceColor) headInst.instanceColor.needsUpdate = true;
    if (hairInst.instanceColor) hairInst.instanceColor.needsUpdate = true;
    [shadowInst, torsoInst, headInst, hairInst, legLInst, legRInst, armLInst, armRInst].forEach(inst => {
        inst.instanceMatrix.needsUpdate = true;
        root.add(inst);
    });

    _pedMeshes = { shadowInst, torsoInst, headInst, hairInst, legLInst, legRInst, armLInst, armRInst };
}

function polylineLength(pts) {
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    }
    return total;
}

function samplePolyline(pts, dist) {
    let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.05) continue;
        if (acc + len >= dist || i === pts.length - 2) {
            const t = Math.max(0, Math.min(1, (dist - acc) / len));
            const x = a[0] + (b[0] - a[0]) * t;
            const z = a[1] + (b[1] - a[1]) * t;
            const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
            return { x, z, yaw };
        }
        acc += len;
    }
    return { x: pts[0][0], z: pts[0][1], yaw: 0 };
}

function buildTraffic(root) {
    const carPalette = [
        '#111827', '#f8fafc', '#94a3b8', '#1e3a8a',
        '#7f1d1d', '#334155', '#065f46', '#4b5563'
    ].map(h => new THREE.Color(h));

    const chassisGeo = new THREE.BoxGeometry(1.85, 0.58, 4.15);
    const cabinGeo = new THREE.BoxGeometry(1.62, 0.50, 2.15);
    const axleGeo = new THREE.BoxGeometry(1.94, 0.36, 0.68);
    const lightGeo = new THREE.BoxGeometry(0.32, 0.12, 0.08);

    const chassisMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.65 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.12, metalness: 0.82 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#090b10', roughness: 0.88 });
    [chassisMat, cabinMat, tireMat].forEach(m => setupMaterialForCsm(m));
    const headMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
    const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });

    const chassisInst = new THREE.InstancedMesh(chassisGeo, chassisMat, CAR_COUNT);
    const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, CAR_COUNT);
    const axleInst = new THREE.InstancedMesh(axleGeo, tireMat, CAR_COUNT * 2);
    const headInst = new THREE.InstancedMesh(lightGeo, headMat, CAR_COUNT * 2);
    const tailInst = new THREE.InstancedMesh(lightGeo, tailMat, CAR_COUNT * 2);

    [chassisInst, cabinInst, axleInst, headInst, tailInst].forEach(inst => {
        inst.frustumCulled = false;
        inst.castShadow = inst === chassisInst || inst === cabinInst;
        inst.receiveShadow = true;
    });

    const defaultPath = [[-50, -516], [-10, -516], [-10, -470]];
    _carData = [];
    const initMat = new THREE.Matrix4();

    for (let i = 0; i < CAR_COUNT; i++) {
        _carData.push({
            pts: defaultPath,
            len: polylineLength(defaultPath),
            dist: (i * 15) % 80,
            dir: (i % 2 === 0) ? 1 : -1,
            baseSpeed: 10.0 + (i % 4) * 1.6,
            speed: 10.0 + (i % 4) * 1.6,
            x: defaultPath[0][0],
            z: defaultPath[0][1],
            yaw: 0
        });
        chassisInst.setColorAt(i, carPalette[i % carPalette.length]);
        initMat.makeTranslation(0, 0.45, 0);
        chassisInst.setMatrixAt(i, initMat);
        cabinInst.setMatrixAt(i, initMat);
        axleInst.setMatrixAt(i * 2, initMat);
        axleInst.setMatrixAt(i * 2 + 1, initMat);
        headInst.setMatrixAt(i * 2, initMat);
        headInst.setMatrixAt(i * 2 + 1, initMat);
        tailInst.setMatrixAt(i * 2, initMat);
        tailInst.setMatrixAt(i * 2 + 1, initMat);
    }

    if (chassisInst.instanceColor) chassisInst.instanceColor.needsUpdate = true;
    [chassisInst, cabinInst, axleInst, headInst, tailInst].forEach(inst => {
        inst.instanceMatrix.needsUpdate = true;
        root.add(inst);
    });

    _carMeshes = { chassisInst, cabinInst, axleInst, headInst, tailInst };

    // Naolib Chronobus City Buses (emerald + white Nantes transit livery)
    const busBodyMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28, metalness: 0.3 });
    const busGreenMat = new THREE.MeshStandardMaterial({ color: '#059669', roughness: 0.35, metalness: 0.25 });
    [busBodyMat, busGreenMat].forEach(m => setupMaterialForCsm(m));
    const busBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.45, 2.55, 11.2), busBodyMat, BUS_COUNT);
    const busStripInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.50, 0.65, 11.25), busGreenMat, BUS_COUNT);
    const busGlassInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.48, 0.95, 9.8), cabinMat, BUS_COUNT);
    [busBodyInst, busStripInst, busGlassInst].forEach(inst => {
        inst.frustumCulled = false; inst.castShadow = true; inst.receiveShadow = true; root.add(inst);
    });
    _busData = [];
    for (let i = 0; i < BUS_COUNT; i++) {
        _busData.push({ pts: defaultPath, len: 50, dist: i * 8, dir: i % 2 ? -1 : 1, speed: 8.5, x: 0, z: 0, yaw: 0 });
    }
    _busMeshes = { busBodyInst, busStripInst, busGlassInst };

    // Urban Cyclists cruising Nantes boulevards & quays
    const bikeFrameMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4, metalness: 0.4 });
    const riderMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.72 });
    [bikeFrameMat, riderMat].forEach(m => setupMaterialForCsm(m));
    const bikeFrameInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.62, 1.45), bikeFrameMat, BIKE_COUNT);
    const bikeRiderInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.38, 0.92, 0.28), riderMat, BIKE_COUNT);
    [bikeFrameInst, bikeRiderInst].forEach(inst => {
        inst.frustumCulled = false; inst.castShadow = true; inst.receiveShadow = true; root.add(inst);
    });
    _bikeData = [];
    for (let i = 0; i < BIKE_COUNT; i++) {
        _bikeData.push({ pts: defaultPath, len: 50, dist: i * 6, dir: i % 2 ? 1 : -1, speed: 5.4 + (i % 3) * 0.8, x: 0, z: 0, yaw: 0 });
    }
    _bikeMeshes = { bikeFrameInst, bikeRiderInst };
}

function buildLoireRiverLife(root) {
    const hullMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.65, metalness: 0.35 });
    const cabinWhite = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.45 });
    const navGreen = new THREE.MeshStandardMaterial({ color: '#10b981', roughness: 0.38, metalness: 0.25 });
    const gullMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 });
    [hullMat, cabinWhite, navGreen, gullMat].forEach(m => setupMaterialForCsm(m));

    // Moored Barges & Peniches in verified Loire channel coordinates (waterMask=1)
    _boatUnits = [];
    const mooredCoords = [
        [-520, 360, 0.22], [-455, 345, 0.18], [-380, 342, 0.08],
        [-275, 368, -0.15], [-150, 405, -0.18], [-50, 420, -0.14], [-430, 495, 0.12]
    ];
    mooredCoords.forEach(([bx, bz, yaw], i) => {
        const bg = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.3, 14.5), hullMat); hull.position.y = 0.5;
        const deck = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.4, 7.2), cabinWhite); deck.position.set(0, 1.5, -1.8);
        bg.add(hull, deck);
        bg.position.set(bx, 0.05, bz);
        bg.rotation.y = yaw;
        bg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        root.add(bg);
        _boatUnits.push({ grp: bg, phase: i * 1.1 });
    });

    // 2 Navibus Shuttle Ferries traversing the Loire
    _navibusUnits = [];
    const ferryRoutes = [
        { a: [-600, 430], b: [-490, 335], speed: 5.2 },
        { a: [-260, 415], b: [-60, 410], speed: 4.8 }
    ];
    ferryRoutes.forEach((r, idx) => {
        const fg = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.4, 15.0), hullMat); hull.position.y = 0.55;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.0, 10.5), cabinWhite); cabin.position.y = 2.1;
        const band = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.45, 10.6), navGreen); band.position.y = 1.45;
        fg.add(hull, cabin, band);
        fg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        root.add(fg);
        _navibusUnits.push({ grp: fg, a: r.a, b: r.b, speed: r.speed, t: idx * 0.5, dir: 1 });
    });

    // 24 Animated Seagulls (mouettes) soaring above the Loire & Erdre
    const wingGeo = new THREE.BoxGeometry(0.45, 0.03, 0.14);
    wingGeo.translate(0.22, 0, 0);
    const wingLInst = new THREE.InstancedMesh(wingGeo, gullMat, GULL_COUNT);
    const wingRInst = new THREE.InstancedMesh(wingGeo, gullMat, GULL_COUNT);
    [wingLInst, wingRInst].forEach(inst => { inst.frustumCulled = false; root.add(inst); });
    _gullData = [];
    for (let i = 0; i < GULL_COUNT; i++) {
        _gullData.push({
            cx: -420 + (i % 6) * 145,
            cz: 360 + Math.floor(i / 6) * 45,
            rad: 26 + (i % 4) * 12,
            alt: 15 + (i % 5) * 3.5,
            ang: i * 0.9,
            speed: 0.35 + (i % 3) * 0.09,
            phase: i * 1.4
        });
    }
    _gullMeshes = { wingLInst, wingRInst };
}

function createTramHeadsignTexture(code, accentHex) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 48;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 128, 48);
    ctx.fillStyle = accentHex || '#10b981';
    ctx.fillRect(4, 4, 42, 40);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 24px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code || 'T1', 25, 25);
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 11px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('T-LINE 44', 52, 25);
    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function buildTanTramways(root, tramLinesOrRoutes, tramStops = []) {
    _tramUnits.forEach(tr => {
        if (tr.parts) tr.parts.forEach(p => root.remove(p));
        else if (tr.group) root.remove(tr.group);
    });
    _tramUnits = [];
    if (!Array.isArray(tramLinesOrRoutes) || tramLinesOrRoutes.length === 0) return;

    // Normalize both stitched manifest.tramLines objects and legacy raw polylines
    const normalized = tramLinesOrRoutes
        .map((item, i) => {
            if (Array.isArray(item)) {
                return { line: `T${(i % 3) + 1}`, color: '#10b981', doubleTrack: true, pts: item };
            }
            return {
                line: item.line || `T${(i % 3) + 1}`,
                color: item.color || '#10b981',
                doubleTrack: item.doubleTrack !== false,
                pts: item.pts || []
            };
        })
        .filter(r => Array.isArray(r.pts) && r.pts.length >= 2 && polylineLength(r.pts) >= 120)
        .sort((a, b) => polylineLength(b.pts) - polylineLength(a.pts))
        .slice(0, 4);

    if (normalized.length === 0) return;

    const whiteBodyMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.24, metalness: 0.28 });
    const skirtMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.58, metalness: 0.45 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.48, metalness: 0.35 });
    const greenStripeMat = new THREE.MeshStandardMaterial({ color: '#10b981', roughness: 0.32, metalness: 0.22 });
    const bellowsMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.85, metalness: 0.15 });
    const pantoMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.3, metalness: 0.85 });
    const winMat = new THREE.MeshStandardMaterial({
        color: '#0f172a',
        emissive: '#fde68a',
        emissiveIntensity: 0.32,
        roughness: 0.12,
        metalness: 0.82
    });
    const cabGlassMat = new THREE.MeshStandardMaterial({ color: '#090f1a', roughness: 0.08, metalness: 0.9 });
    [whiteBodyMat, skirtMat, roofMat, greenStripeMat, bellowsMat, pantoMat, cabGlassMat].forEach(m => setupMaterialForCsm(m));

    const makeCarModule = (isCab, cabSign, lineAccentMat, headSignMat, lightMat) => {
        const g = new THREE.Group();
        const len = isCab ? 6.8 : 7.0;
        // Lower bogie/wheel skirt
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.56, len - 0.15), skirtMat);
        skirt.position.set(0, 0.42, 0);
        // Main pearl-white body shell
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.48, len), whiteBodyMat);
        body.position.set(0, 1.94, 0);
        // Signature TAN/Naolib emerald waist stripe + line accent trim
        const greenBand = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.34, len + 0.04), greenStripeMat);
        greenBand.position.set(0, 0.94, 0);
        const lineTrim = new THREE.Mesh(new THREE.BoxGeometry(2.49, 0.12, len + 0.05), lineAccentMat);
        lineTrim.position.set(0, 3.02, 0);
        // Panoramic cabin windows with warm evening glow
        const winBand = new THREE.Mesh(new THREE.BoxGeometry(2.47, 1.24, len - 0.65), winMat);
        winBand.position.set(0, 2.04, 0);
        // Roof fairing
        const roof = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.22, len - 0.3), roofMat);
        roof.position.set(0, 3.28, 0);
        g.add(skirt, body, greenBand, lineTrim, winBand, roof);

        if (isCab) {
            // Aerodynamic tapered cab nose facing cabSign * +Z
            const noseZ = cabSign * (len * 0.5 + 0.38);
            const nose = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.25, 0.78), whiteBodyMat);
            nose.position.set(0, 1.28, noseZ);
            const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.18, 1.38, 0.64), cabGlassMat);
            windshield.position.set(0, 2.38, noseZ - cabSign * 0.08);
            windshield.rotation.x = cabSign * 0.24;
            const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.42), headSignMat);
            signMesh.position.set(0, 2.86, noseZ + cabSign * 0.30);
            if (cabSign < 0) signMesh.rotation.y = Math.PI;
            const lampL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.10), lightMat);
            lampL.position.set(-0.76, 0.92, noseZ + cabSign * 0.38);
            const lampR = lampL.clone();
            lampR.position.x = 0.76;
            g.add(nose, windshield, signMesh, lampL, lampR);
        } else {
            // Center module roof HVAC pods + diamond steel pantograph reaching overhead wire (y ~ 5.05m)
            const hvacA = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.32, 1.65), roofMat);
            hvacA.position.set(0, 3.52, -1.8);
            const hvacB = hvacA.clone();
            hvacB.position.z = 1.8;
            const armLower = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.05, 0.10), pantoMat);
            armLower.position.set(0, 3.85, -0.35);
            armLower.rotation.x = 0.48;
            const armUpper = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.05, 0.10), pantoMat);
            armUpper.position.set(0, 4.55, -0.35);
            armUpper.rotation.x = -0.48;
            const collector = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.08, 0.14), pantoMat);
            collector.position.set(0, 5.02, 0.0);
            g.add(hvacA, hvacB, armLower, armUpper, collector);
        }
        return g;
    };

    const stopsClean = Array.isArray(tramStops) ? tramStops : [];

    // Spawn 2 articulated trams per stitched line (opposite directions on their own right-hand tracks)
    normalized.forEach((route, rIdx) => {
        const totalLen = polylineLength(route.pts);
        const lineAccentMat = new THREE.MeshStandardMaterial({ color: route.color, roughness: 0.35, metalness: 0.25 });
        const headSignMat = new THREE.MeshBasicMaterial({ map: createTramHeadsignTexture(route.line, route.color) });

        [1, -1].forEach((dir, dIdx) => {
            const frontLightMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
            const rearLightMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });

            const carFront = makeCarModule(true, 1, lineAccentMat, headSignMat, frontLightMat);
            const carMid = makeCarModule(false, 0, lineAccentMat, headSignMat, null);
            const carRear = makeCarModule(true, -1, lineAccentMat, headSignMat, rearLightMat);
            const bellowsA = new THREE.Mesh(new THREE.BoxGeometry(2.14, 2.55, 1.15), bellowsMat);
            const bellowsB = new THREE.Mesh(new THREE.BoxGeometry(2.14, 2.55, 1.15), bellowsMat);

            const parts = [carFront, bellowsA, carMid, bellowsB, carRear];
            parts.forEach(p => {
                p.traverse(o => {
                    if (o.isMesh && o.material && !o.material.transparent) {
                        o.castShadow = true;
                        o.receiveShadow = true;
                        setupMaterialForCsm(o.material);
                    }
                });
                root.add(p);
            });

            const startFrac = (rIdx * 0.23 + dIdx * 0.48) % 0.86 + 0.07;
            _tramUnits.push({
                pts: route.pts,
                len: totalLen,
                doubleTrack: route.doubleTrack,
                dist: startFrac * totalLen,
                dir,
                speed: 11.2,
                stopTimer: 0,
                stopCooldown: 3.0,
                lastStopDist: -999,
                stops: stopsClean,
                carFront,
                carMid,
                carRear,
                bellowsA,
                bellowsB,
                parts,
                frontLightMat,
                rearLightMat
            });
        });
    });
    window._debugTrams = () => _tramUnits.map(t => ({
        dist: +t.dist.toFixed(1),
        dir: t.dir,
        stopTimer: +t.stopTimer.toFixed(2),
        stopCooldown: +t.stopCooldown.toFixed(2),
        x: +t.carMid.position.x.toFixed(1),
        z: +t.carMid.position.z.toFixed(1)
    }));
}

function createNameplateSprite(name, badge, accentHex) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');

    ctx.fillStyle = 'rgba(7, 9, 15, 0.88)';
    ctx.beginPath();
    ctx.roundRect(14, 14, 484, 100, 18);
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = accentHex;
    ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
    ctx.fillText(String(badge || '').toUpperCase().slice(0, 32), 256, 48);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px Outfit, sans-serif';
    ctx.fillText(String(name || '').slice(0, 22), 256, 94);

    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(2.4, 0.6, 1);
    return sp;
}

export function syncCityVipNpcs() {
    if (!_vipGroup) return;
    while (_vipGroup.children.length > 0) {
        _vipGroup.remove(_vipGroup.children[0]);
    }
    _vipEntities = [];

    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    const rivalName = (st.rivalState && st.rivalState.name) ? st.rivalState.name : 'KROWN // 808';

    // Positioned directly beside the 6 real obstacle-free Nantes spots
    const roster = [
        {
            id: 'vip_zandame',
            name: 'Zandame',
            role: '🎤 RAPPEUR · STÉRÉONOX',
            kind: 'rapper',
            x: -494.5, z: 753.0, yaw: -Math.PI * 0.75,
            style: 2, tier: 4, variant: 0,
            accentHex: '#a855f7',
            quote: "Zandame : « Ton 808 résonne sur toute l'Île du Son ! Passe au Showcase à Stéréonox. »"
        },
        {
            id: 'vip_joule',
            name: 'Joule',
            role: '💿 PLATINE · BOUNCE CITY',
            kind: 'rapper',
            x: -507.5, z: 752.5, yaw: Math.PI * 0.65,
            style: 3, tier: 4, variant: 0,
            accentHex: '#fbbf24',
            quote: "Joule : « Y'a du monde sur le parvis des Grandes Nefs ce soir, balance un banger ! »"
        },
        {
            id: 'vip_disiznot',
            name: 'Disiznot',
            role: '📀 DIGGER · BUFFAY',
            kind: 'rapper',
            x: 350.5, z: -220.5, yaw: Math.PI * 0.4,
            style: 0, tier: 3, variant: 0,
            accentHex: '#10b981',
            quote: "Disiznot : « Je viens de chiner des vinyles rares rue du Buffay, viens écouter ça. »"
        },
        {
            id: 'vip_rosmii',
            name: 'Rosmii',
            role: '🎹 BEATMAKER · QUARTIER PROD',
            kind: 'rapper',
            x: -190.5, z: 577.5, yaw: Math.PI * 0.85,
            style: 1, tier: 2, variant: 0,
            accentHex: '#38bdf8',
            quote: "Rosmii : « Le Quartier Prod bouge bien ce soir, Studio+ a du matos neuf ! »"
        },
        {
            id: 'vip_rival_scout',
            name: rivalName,
            role: '⚔️ CREW RIVAL · QUAI DE LA BASSE',
            kind: 'rival',
            x: -611.0, z: 252.0, yaw: Math.PI * 0.25,
            style: 2, tier: 3, variant: 1,
            accentHex: '#fb7185',
            quote: `${rivalName} : « On tient le Quai de la Basse et les panneaux du Pont d'Armor — viens battle ! »`
        }
    ];

    const signedIds = Array.isArray(st.signedArtists) ? st.signedArtists : [];
    const labelCatalog = Array.isArray(globalThis.LABEL_ARTIST_ROSTER) ? globalThis.LABEL_ARTIST_ROSTER : [];
    const proCoords = [
        { x: -14.2, z: -519.5, yaw: -Math.PI * 0.4 },
        { x: -26.5, z: -520.2, yaw: Math.PI * 0.2 }
    ];

    if (signedIds.length > 0 && labelCatalog.length > 0) {
        signedIds.slice(0, 2).forEach((artId, idx) => {
            const meta = labelCatalog.find(a => a.id === artId) || labelCatalog[idx % labelCatalog.length];
            const pos = proCoords[idx];
            roster.push({
                id: `signed_${meta.id}`,
                name: meta.name,
                role: '✍️ ARTISTE · TOUR 44',
                kind: 'artist',
                x: pos.x, z: pos.z, yaw: pos.yaw,
                style: meta.avatarStyle ?? (idx % 4), tier: 4, variant: idx % 2,
                accentHex: '#fbbf24',
                quote: `${meta.name} : « ${meta.quote} »`
            });
        });
    } else {
        roster.push({
            id: 'street_fto',
            name: 'Fto',
            role: "🎧 CONNEXION · OLIV'BEATS",
            kind: 'contact',
            x: 675.0, z: 95.0, yaw: Math.PI * 0.25,
            style: 1, tier: 1, variant: 0,
            accentHex: '#f59e0b',
            quote: "Fto : « Tout le quartier des Oliv'Beats guette ta prochaine prod ! »"
        });
    }

    const avatarFn = (typeof globalThis.createAvatarGroup === 'function') ? globalThis.createAvatarGroup : null;
    const standMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.7 });

    roster.forEach((npc, idx) => {
        const y = getCityGroundHeight(npc.x, npc.z);
        const holder = new THREE.Group();
        holder.position.set(npc.x, y, npc.z);
        holder.rotation.y = npc.yaw;

        if (avatarFn) {
            const av = avatarFn(npc.style, npc.tier, npc.variant);
            av.position.y = 0;
            holder.add(av);
        } else {
            const fallback = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 1.7, 10), standMat);
            fallback.position.y = 0.85;
            holder.add(fallback);
        }

        const halo = new THREE.Mesh(
            new THREE.RingGeometry(0.55, 0.72, 20),
            new THREE.MeshBasicMaterial({ color: npc.accentHex, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = 0.03;
        holder.add(halo);

        const plate = createNameplateSprite(npc.name, npc.role, npc.accentHex);
        plate.position.set(0, 2.38, 0);
        holder.add(plate);

        _vipGroup.add(holder);
        _vipEntities.push({
            ...npc,
            y,
            baseYaw: npc.yaw,
            phase: idx * 1.3,
            group: holder
        });
    });
}

function drawBillboardPoster(bb) {
    const { canvas, tex, kind, variant } = bb;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    const labelName = (st.labelName && String(st.labelName).trim()) ? String(st.labelName).toUpperCase().slice(0, 20) : '42E RECORDS';
    const rivalName = (st.rivalState && st.rivalState.name) ? String(st.rivalState.name).toUpperCase().slice(0, 20) : 'KROWN // 808';
    const tracks = Array.isArray(st.trackList) ? st.trackList : [];
    const signedCount = Array.isArray(st.signedArtists) ? st.signedArtists.length : 0;

    let goldCount = 0;
    let platCount = 0;
    let bestTrack = null;
    for (let i = 0; i < tracks.length; i++) {
        const sc = Number(tracks[i].score) || 0;
        if (sc >= 9.3) platCount++;
        else if (sc >= 8.5) goldCount++;
        if (!bestTrack || sc > (Number(bestTrack.score) || 0)) bestTrack = tracks[i];
    }

    ctx.fillStyle = '#070910';
    ctx.fillRect(0, 0, W, H);

    if (kind === 'label') {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#1e1608');
        grad.addColorStop(1, '#090d18');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 10;
        ctx.strokeRect(12, 12, W - 24, H - 24);

        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(variant === 0 ? 'CAMPAGNE BOUNCE CITY · LABEL HQ' : 'TOUR 44 · STUDIO PRO', W / 2, 74);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 58px Outfit, sans-serif';
        ctx.fillText(labelName, W / 2, 174);

        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 26px ui-monospace, Menlo, monospace';
        ctx.fillText(
            signedCount > 0 ? `${signedCount} ARTISTE(S) SIGNÉ(S) · BOUNCE CITY` : 'NOUVEAU LABEL 44 EN MONTÉE',
            W / 2, 260
        );
    } else if (kind === 'discs') {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#141724');
        grad.addColorStop(1, '#1d1508');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = platCount > 0 ? '#e2e8f0' : '#f59e0b';
        ctx.lineWidth = 10;
        ctx.strokeRect(12, 12, W - 24, H - 24);

        const cx = 115, cy = H / 2;
        const discGrad = ctx.createRadialGradient(cx - 18, cy - 18, 12, cx, cy, 78);
        discGrad.addColorStop(0, '#ffffff');
        discGrad.addColorStop(0.55, platCount > 0 ? '#cbd5e1' : '#fbbf24');
        discGrad.addColorStop(1, platCount > 0 ? '#64748b' : '#b45309');
        ctx.fillStyle = discGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, 78, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#090b10';
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0, Math.PI * 2);
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 21px ui-monospace, Menlo, monospace';
        ctx.fillText('CERTIFICATIONS & CHARTS', 214, 82);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 32px Outfit, sans-serif';
        const certLine = (goldCount + platCount) > 0
            ? `${platCount} PLATINE · ${goldCount} OR`
            : "OBJECTIF DISQUE D'OR";
        ctx.fillText(certLine, 214, 148);

        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
        const hitLine = bestTrack
            ? `HIT #1 : ${(bestTrack.title || 'UNTITLED').toUpperCase().slice(0, 15)} (${Number(bestTrack.score).toFixed(1)}/10)`
            : 'INDÉ EN MONTÉE · HIT EN PREP';
        ctx.fillText(hitLine, 214, 218);
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`SIGNÉ : ${labelName}`, 214, 266);
    } else if (kind === 'rival') {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#2a0912');
        grad.addColorStop(1, '#0c0810');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 10;
        ctx.strokeRect(12, 12, W - 24, H - 24);

        const wonClash = Number(st.rivalState && st.rivalState.winsAgainst) || 0;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fb7185';
        ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
        ctx.fillText('GUERRE D’IMAGE // LOYRE', W / 2, 72);

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 48px Outfit, sans-serif';
        ctx.fillText(rivalName, W / 2, 152);

        ctx.fillStyle = '#fda4af';
        ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
        const msg = wonClash > 0
            ? `"${rivalName} EN PANIQUE FACE À ${labelName} ?"`
            : `"${rivalName} TIENT BOUNCE CITY — ${labelName} QUI ?"`;
        ctx.fillText(msg.slice(0, 44), W / 2, 232);
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
        ctx.fillText('CLASH QUAI DE LA BASSE', W / 2, 282);
    } else {
        ctx.fillStyle = '#090f1d';
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = variant === 0 ? '#38bdf8' : '#a855f7';
        ctx.lineWidth = 10;
        ctx.strokeRect(12, 12, W - 24, H - 24);
        ctx.textAlign = 'center';
        ctx.fillStyle = variant === 0 ? '#38bdf8' : '#c084fc';
        ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
        ctx.fillText(variant === 0 ? 'ALGO-STREAM 360 · SATIRE' : "L'ÎLE DU SON · CE SOIR", W / 2, 78);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 40px Outfit, sans-serif';
        ctx.fillText(variant === 0 ? '0.0003€ PAR STREAM' : 'STÉRÉONOX SHOWCASE', W / 2, 165);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
        ctx.fillText(variant === 0 ? 'MERCI LES BEATMAKERS ♥' : 'BOUNCE LIVE · ENTRÉE OUVERTE', W / 2, 245);
    }

    tex.needsUpdate = true;
}

function buildStreetBillboards(root) {
    _billboards.length = 0;
    _billboardGroup = new THREE.Group();
    _billboardGroup.name = 'NantesStreetBillboards';

    const specs = [
        { kind: 'label', variant: 0, x: -32.0, z: -502.0, rotY: 0, mupi: true },
        { kind: 'discs', variant: 0, x: -16.0, z: -498.0, rotY: -0.35, mupi: true },
        { kind: 'label', variant: 1, x: 342.0, z: -215.0, rotY: -0.4, mupi: true },
        { kind: 'discs', variant: 1, x: -182.0, z: 572.0, rotY: 0.25, mupi: false },
        { kind: 'rival', variant: 0, x: -608.0, z: 245.0, rotY: 0.35, mupi: false },
        { kind: 'rival', variant: 1, x: -514.0, z: 742.0, rotY: 0.5, mupi: false },
        { kind: 'satire', variant: 0, x: 668.0, z: 92.0, rotY: -0.3, mupi: true },
        { kind: 'satire', variant: 1, x: -484.0, z: 750.0, rotY: -0.45, mupi: false }
    ];

    const steelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.8, roughness: 0.32 });
    setupMaterialForCsm(steelMat);
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fef3c7' });

    specs.forEach(s => {
        const yGround = getCityGroundHeight(s.x, s.z);
        const grp = new THREE.Group();
        grp.position.set(s.x, yGround, s.z);
        grp.rotation.y = s.rotY;

        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 336;
        const tex = new THREE.CanvasTexture(canvas);
        if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const posterMat = new THREE.MeshBasicMaterial({ map: tex });

        if (s.mupi) {
            // Sleek Nantes human-scale MUPI urban display totem (never blocks historic facades!)
            const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 0.75, 10), steelMat);
            foot.position.set(0, 0.38, 0);
            const caseBox = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.25, 0.22), steelMat);
            caseBox.position.set(0, 1.88, 0);
            const screenFront = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 1.98), posterMat);
            screenFront.position.set(0, 1.88, 0.12);
            const screenBack = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 1.98), posterMat);
            screenBack.rotation.y = Math.PI;
            screenBack.position.set(0, 1.88, -0.12);
            foot.castShadow = true; caseBox.castShadow = true;
            grp.add(foot, caseBox, screenFront, screenBack);
        } else {
            const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 3.6, 8), steelMat);
            pylon.position.set(0, 1.8, -0.2);

            const frame = new THREE.Mesh(new THREE.BoxGeometry(8.7, 5.9, 0.32), steelMat);
            frame.position.set(0, 5.9, -0.05);

            const screenFront = new THREE.Mesh(new THREE.PlaneGeometry(8.3, 5.5), posterMat);
            screenFront.position.set(0, 5.9, 0.13);
            const screenBack = new THREE.Mesh(new THREE.PlaneGeometry(8.3, 5.5), posterMat);
            screenBack.rotation.y = Math.PI;
            screenBack.position.set(0, 5.9, -0.22);

            [-2.2, 2.2].forEach(fx => {
                const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.4), steelMat);
                arm.position.set(fx, 8.9, 0.0);
                const bulbF = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.32), lampMat);
                bulbF.position.set(fx, 8.82, 0.72);
                const bulbB = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.32), lampMat);
                bulbB.position.set(fx, 8.82, -0.72);
                grp.add(arm, bulbF, bulbB);
            });

            grp.add(pylon, frame, screenFront, screenBack);
        }
        _billboardGroup.add(grp);

        const bb = { ...s, group: grp, canvas, tex };
        drawBillboardPoster(bb);
        _billboards.push(bb);
    });

    root.add(_billboardGroup);
}

export function onNantesManifestApplied(manifest) {
    if (!_npcRoot || !manifest) return;

    // Bind real IGN main roads to traffic vehicles, Chronobus buses & urban cyclists
    if (Array.isArray(manifest.roadLanes) && manifest.roadLanes.length > 0) {
        const lanes = manifest.roadLanes.filter(l => Array.isArray(l) && l.length >= 2);
        if (lanes.length > 0) {
            _carData.forEach((c, i) => {
                const line = lanes[i % lanes.length];
                c.pts = line;
                c.len = Math.max(10, polylineLength(line));
                c.dist = ((i * 29) % c.len);
            });
            _busData.forEach((b, i) => {
                const line = lanes[(i * 3) % lanes.length];
                b.pts = line;
                b.len = Math.max(10, polylineLength(line));
                b.dist = ((i * 45) % b.len);
            });
            _bikeData.forEach((bk, i) => {
                const line = lanes[(i * 2 + 1) % lanes.length];
                bk.pts = line;
                bk.len = Math.max(10, polylineLength(line));
                bk.dist = ((i * 37) % bk.len);
            });
        }
    }

    // Spawn real articulated TAN Tramways along stitched IGN Tramway lines (T1, T2, T3)
    const tramSource = (Array.isArray(manifest.tramLines) && manifest.tramLines.length > 0)
        ? manifest.tramLines
        : manifest.tramRoutes;
    if (Array.isArray(tramSource) && tramSource.length > 0) {
        buildTanTramways(_npcRoot, tramSource, manifest.props && manifest.props.tramStops);
    }

    // Snap VIP NPCs & Billboards to actual MNT terrain height
    _vipEntities.forEach(npc => {
        npc.y = getCityGroundHeight(npc.x, npc.z);
        npc.group.position.y = npc.y;
    });
    _billboards.forEach(bb => {
        if (bb.group) bb.group.position.y = getCityGroundHeight(bb.x, bb.z);
    });
}

export function refreshCityBillboards() {
    for (let i = 0; i < _billboards.length; i++) {
        drawBillboardPoster(_billboards[i]);
    }
}

export function initCityNpcs(cityRoot) {
    if (!cityRoot || _npcRoot) return;
    _npcRoot = new THREE.Group();
    _npcRoot.name = 'NantesLivingNpcs';

    buildPedestrians(_npcRoot);
    buildTraffic(_npcRoot);
    buildLoireRiverLife(_npcRoot);
    buildStreetBillboards(_npcRoot);

    _vipGroup = new THREE.Group();
    _vipGroup.name = 'CityVipNpcs';
    _npcRoot.add(_vipGroup);

    syncCityVipNpcs();
    cityRoot.add(_npcRoot);
}

export function tickCityNpcs(tSec, playerPose) {
    if (!_npcRoot) return;
    const dt = 0.016;
    const px = playerPose ? playerPose.x : 9999;
    const pz = playerPose ? playerPose.z : 9999;

    // 1. Update Instanced Pedestrians (refined proportions + hair + swinging arms + day/night density)
    if (_pedMeshes && _pedData.length > 0) {
        const { shadowInst, torsoInst, headInst, hairInst, legLInst, legRInst, armLInst, armRInst } = _pedMeshes;
        const wNow = getCityWeatherState();
        const isLateNight = (wNow.hour >= 23 || wNow.hour < 6);
        const activePedLimit = isLateNight ? Math.floor(_pedData.length * 0.42) : _pedData.length;
        for (let i = 0; i < _pedData.length; i++) {
            const p = _pedData[i];
            if (i >= activePedLimit) {
                _dummy.position.set(0, -500, 0);
                _dummy.scale.set(0.01, 0.01, 0.01);
                _dummy.updateMatrix();
                shadowInst.setMatrixAt(i, _dummy.matrix);
                torsoInst.setMatrixAt(i, _dummy.matrix);
                headInst.setMatrixAt(i, _dummy.matrix);
                hairInst.setMatrixAt(i, _dummy.matrix);
                legLInst.setMatrixAt(i, _dummy.matrix);
                legRInst.setMatrixAt(i, _dummy.matrix);
                armLInst.setMatrixAt(i, _dummy.matrix);
                armRInst.setMatrixAt(i, _dummy.matrix);
                continue;
            }
            const distPlayer = Math.hypot(p.x - px, p.z - pz);
            const paused = distPlayer < 2.6;

            if (!paused) {
                const a = p.pts[p.segIdx];
                const b = p.pts[(p.segIdx + p.dir + p.pts.length) % p.pts.length];
                const dx = b[0] - a[0];
                const dz = b[1] - a[1];
                const segLen = Math.max(1, Math.hypot(dx, dz));
                p.tSeg += (p.speed * dt) / segLen;
                if (p.tSeg >= 1) {
                    p.tSeg -= 1;
                    p.segIdx = (p.segIdx + p.dir + p.pts.length) % p.pts.length;
                }
                const na = p.pts[p.segIdx];
                const nb = p.pts[(p.segIdx + p.dir + p.pts.length) % p.pts.length];
                p.x = na[0] + (nb[0] - na[0]) * p.tSeg;
                p.z = na[1] + (nb[1] - na[1]) * p.tSeg;
                p.yaw = Math.atan2(nb[0] - na[0], nb[1] - na[1]);
                p.phase += p.speed * dt * 4.8;
            }

            const gY = getCityGroundHeight(p.x, p.z);
            const swing = paused ? 0 : Math.sin(p.phase) * 0.45;
            const bob = paused ? 0 : Math.abs(Math.sin(p.phase)) * 0.04;

            _dummy.rotation.set(0, p.yaw, 0);
            _dummy.scale.set(1, 1, 1);

            _dummy.position.set(p.x, gY + 0.03, p.z);
            _dummy.updateMatrix();
            shadowInst.setMatrixAt(i, _dummy.matrix);

            _dummy.position.set(p.x, gY + 0.98 + bob, p.z);
            _dummy.updateMatrix();
            torsoInst.setMatrixAt(i, _dummy.matrix);

            _dummy.position.set(p.x, gY + 1.44 + bob, p.z);
            _dummy.updateMatrix();
            headInst.setMatrixAt(i, _dummy.matrix);

            _dummy.position.set(p.x, gY + 1.46 + bob, p.z);
            _dummy.updateMatrix();
            hairInst.setMatrixAt(i, _dummy.matrix);

            const hipOffsetX = Math.cos(p.yaw) * 0.10;
            const hipOffsetZ = -Math.sin(p.yaw) * 0.10;
            const shOffsetX = Math.cos(p.yaw) * 0.24;
            const shOffsetZ = -Math.sin(p.yaw) * 0.24;

            _legDummy.rotation.order = 'YXZ';
            _legDummy.rotation.set(swing, p.yaw, 0);
            _legDummy.position.set(p.x - hipOffsetX, gY + 0.70 + bob, p.z - hipOffsetZ);
            _legDummy.updateMatrix();
            legLInst.setMatrixAt(i, _legDummy.matrix);

            _legDummy.rotation.set(-swing, p.yaw, 0);
            _legDummy.position.set(p.x + hipOffsetX, gY + 0.70 + bob, p.z + hipOffsetZ);
            _legDummy.updateMatrix();
            legRInst.setMatrixAt(i, _legDummy.matrix);

            _legDummy.rotation.set(-swing * 0.85, p.yaw, 0);
            _legDummy.position.set(p.x - shOffsetX, gY + 1.21 + bob, p.z - shOffsetZ);
            _legDummy.updateMatrix();
            armLInst.setMatrixAt(i, _legDummy.matrix);

            _legDummy.rotation.set(swing * 0.85, p.yaw, 0);
            _legDummy.position.set(p.x + shOffsetX, gY + 1.21 + bob, p.z + shOffsetZ);
            _legDummy.updateMatrix();
            armRInst.setMatrixAt(i, _legDummy.matrix);
        }
        shadowInst.instanceMatrix.needsUpdate = true;
        torsoInst.instanceMatrix.needsUpdate = true;
        headInst.instanceMatrix.needsUpdate = true;
        hairInst.instanceMatrix.needsUpdate = true;
        legLInst.instanceMatrix.needsUpdate = true;
        legRInst.instanceMatrix.needsUpdate = true;
        armLInst.instanceMatrix.needsUpdate = true;
        armRInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Update Instanced Light Traffic on IGN Roads (with simulated traffic-light pauses)
    const redPhase = Math.floor(tSec / 12) % 2 === 1;
    if (_carMeshes && _carData.length > 0) {
        const { chassisInst, cabinInst, axleInst, headInst, tailInst } = _carMeshes;
        for (let i = 0; i < _carData.length; i++) {
            const c = _carData[i];
            const distP = Math.hypot(px - c.x, pz - c.z);
            const atRedLight = redPhase && (i % 3 === 0) && ((c.dist % 95) < 12);
            const targetSpd = (distP < 7.5 || atRedLight) ? 0 : c.baseSpeed;
            c.speed += (targetSpd - c.speed) * Math.min(1, dt * 5.0);

            c.dist += c.dir * c.speed * dt;
            if (c.dist > c.len) { c.dist = c.len; c.dir = -1; }
            if (c.dist < 0) { c.dist = 0; c.dir = 1; }

            const s = samplePolyline(c.pts, c.dist);
            c.x = s.x;
            c.z = s.z;
            c.yaw = c.dir > 0 ? s.yaw : (s.yaw + Math.PI);

            const gy = getCityGroundHeight(c.x, c.z);
            const fwdX = Math.sin(c.yaw);
            const fwdZ = Math.cos(c.yaw);

            _dummy.scale.set(1, 1, 1);
            _dummy.rotation.set(0, c.yaw, 0);

            _dummy.position.set(c.x, gy + 0.45, c.z);
            _dummy.updateMatrix();
            chassisInst.setMatrixAt(i, _dummy.matrix);

            _dummy.position.set(c.x - fwdX * 0.12, gy + 0.94, c.z - fwdZ * 0.12);
            _dummy.updateMatrix();
            cabinInst.setMatrixAt(i, _dummy.matrix);

            [1.32, -1.32].forEach((axOff, ai) => {
                _dummy.position.set(c.x + fwdX * axOff, gy + 0.22, c.z + fwdZ * axOff);
                _dummy.updateMatrix();
                axleInst.setMatrixAt(i * 2 + ai, _dummy.matrix);
            });

            const latX = fwdZ;
            const latZ = -fwdX;
            [-0.64, 0.64].forEach((sideOff, si) => {
                _dummy.position.set(c.x + fwdX * 2.08 + latX * sideOff, gy + 0.48, c.z + fwdZ * 2.08 + latZ * sideOff);
                _dummy.updateMatrix();
                headInst.setMatrixAt(i * 2 + si, _dummy.matrix);

                _dummy.position.set(c.x - fwdX * 2.08 + latX * sideOff, gy + 0.50, c.z - fwdZ * 2.08 + latZ * sideOff);
                _dummy.updateMatrix();
                tailInst.setMatrixAt(i * 2 + si, _dummy.matrix);
            });
        }
        chassisInst.instanceMatrix.needsUpdate = true;
        cabinInst.instanceMatrix.needsUpdate = true;
        axleInst.instanceMatrix.needsUpdate = true;
        headInst.instanceMatrix.needsUpdate = true;
        tailInst.instanceMatrix.needsUpdate = true;
    }

    // 2b. Naolib Chronobus & Urban Cyclists
    if (_busMeshes && _busData.length > 0) {
        const { busBodyInst, busStripInst, busGlassInst } = _busMeshes;
        for (let i = 0; i < _busData.length; i++) {
            const b = _busData[i];
            b.dist += b.dir * b.speed * dt;
            if (b.dist > b.len) { b.dist = b.len; b.dir = -1; }
            if (b.dist < 0) { b.dist = 0; b.dir = 1; }
            const s = samplePolyline(b.pts, b.dist);
            const yaw = b.dir > 0 ? s.yaw : (s.yaw + Math.PI);
            const gy = getCityGroundHeight(s.x, s.z);
            _dummy.scale.set(1, 1, 1); _dummy.rotation.set(0, yaw, 0);
            _dummy.position.set(s.x, gy + 1.38, s.z); _dummy.updateMatrix(); busBodyInst.setMatrixAt(i, _dummy.matrix);
            _dummy.position.set(s.x, gy + 0.65, s.z); _dummy.updateMatrix(); busStripInst.setMatrixAt(i, _dummy.matrix);
            _dummy.position.set(s.x, gy + 1.82, s.z); _dummy.updateMatrix(); busGlassInst.setMatrixAt(i, _dummy.matrix);
        }
        busBodyInst.instanceMatrix.needsUpdate = true;
        busStripInst.instanceMatrix.needsUpdate = true;
        busGlassInst.instanceMatrix.needsUpdate = true;
    }

    if (_bikeMeshes && _bikeData.length > 0) {
        const { bikeFrameInst, bikeRiderInst } = _bikeMeshes;
        for (let i = 0; i < _bikeData.length; i++) {
            const bk = _bikeData[i];
            bk.dist += bk.dir * bk.speed * dt;
            if (bk.dist > bk.len) { bk.dist = bk.len; bk.dir = -1; }
            if (bk.dist < 0) { bk.dist = 0; bk.dir = 1; }
            const s = samplePolyline(bk.pts, bk.dist);
            const yaw = bk.dir > 0 ? s.yaw : (s.yaw + Math.PI);
            const rx = s.x + Math.cos(yaw) * 2.1, rz = s.z - Math.sin(yaw) * 2.1;
            const gy = getCityGroundHeight(rx, rz);
            _dummy.scale.set(1, 1, 1); _dummy.rotation.set(0, yaw, 0);
            _dummy.position.set(rx, gy + 0.45, rz); _dummy.updateMatrix(); bikeFrameInst.setMatrixAt(i, _dummy.matrix);
            _dummy.position.set(rx, gy + 1.08, rz); _dummy.updateMatrix(); bikeRiderInst.setMatrixAt(i, _dummy.matrix);
        }
        bikeFrameInst.instanceMatrix.needsUpdate = true;
        bikeRiderInst.instanceMatrix.needsUpdate = true;
    }

    // 2c. Loire Moored Boats, Navibus Ferries & Soaring Seagulls
    for (let i = 0; i < _boatUnits.length; i++) {
        const bt = _boatUnits[i];
        bt.grp.position.y = 0.05 + Math.sin(tSec * 1.4 + bt.phase) * 0.04;
        bt.grp.rotation.z = Math.sin(tSec * 1.1 + bt.phase) * 0.02;
    }
    for (let i = 0; i < _navibusUnits.length; i++) {
        const nb = _navibusUnits[i];
        const segL = Math.hypot(nb.b[0] - nb.a[0], nb.b[1] - nb.a[1]);
        nb.t += (nb.dir * nb.speed * dt) / Math.max(10, segL);
        if (nb.t >= 1) { nb.t = 1; nb.dir = -1; }
        if (nb.t <= 0) { nb.t = 0; nb.dir = 1; }
        const nx = nb.a[0] + (nb.b[0] - nb.a[0]) * nb.t;
        const nz = nb.a[1] + (nb.b[1] - nb.a[1]) * nb.t;
        nb.grp.position.set(nx, 0.06 + Math.sin(tSec * 1.8 + i) * 0.03, nz);
        nb.grp.rotation.y = Math.atan2((nb.b[0] - nb.a[0]) * nb.dir, (nb.b[1] - nb.a[1]) * nb.dir);
    }
    if (_gullMeshes && _gullData.length > 0) {
        const { wingLInst, wingRInst } = _gullMeshes;
        for (let i = 0; i < _gullData.length; i++) {
            const g = _gullData[i];
            const ang = g.ang + tSec * g.speed;
            const gx = g.cx + Math.cos(ang) * g.rad;
            const gz = g.cz + Math.sin(ang) * g.rad;
            const gy = g.alt + Math.sin(tSec * 0.9 + g.phase) * 1.6;
            const yaw = -ang;
            const flap = Math.sin(tSec * 7.5 + g.phase) * 0.42;
            _legDummy.rotation.order = 'YXZ';
            _legDummy.scale.set(1, 1, 1);
            _legDummy.position.set(gx, gy, gz);
            _legDummy.rotation.set(0, yaw, flap);
            _legDummy.updateMatrix();
            wingLInst.setMatrixAt(i, _legDummy.matrix);
            _legDummy.rotation.set(0, yaw, Math.PI - flap);
            _legDummy.updateMatrix();
            wingRInst.setMatrixAt(i, _legDummy.matrix);
        }
        wingLInst.instanceMatrix.needsUpdate = true;
        wingRInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Update Articulated Nantes TAN Tramways (spline-following cars on right-hand rails + station stops)
    const placeOnRail = (pts, dist, dir, doubleTrack) => {
        const s = samplePolyline(pts, Math.max(0, dist));
        const travelYaw = dir > 0 ? s.yaw : (s.yaw + Math.PI);
        const lat = doubleTrack ? 1.65 : 0;
        const rx = s.x - Math.cos(travelYaw) * lat;
        const rz = s.z + Math.sin(travelYaw) * lat;
        const ry = getCityGroundHeight(rx, rz) + 0.16;
        return { x: rx, y: ry, z: rz, yaw: travelYaw };
    };
    const carStep = 7.65;
    for (let i = 0; i < _tramUnits.length; i++) {
        const tr = _tramUnits[i];
        if (tr.stopCooldown > 0) {
            tr.stopCooldown = Math.max(0, tr.stopCooldown - dt);
        }
        if (tr.stopTimer > 0) {
            tr.stopTimer = Math.max(0, tr.stopTimer - dt);
        } else {
            tr.dist += tr.dir * tr.speed * dt;
            if (tr.dist > tr.len - 10) { tr.dist = tr.len - 10; tr.dir = -1; tr.lastStopDist = -999; tr.stopCooldown = 4.0; }
            if (tr.dist < 10) { tr.dist = 10; tr.dir = 1; tr.lastStopDist = -999; tr.stopCooldown = 4.0; }
        }

        const pFront = placeOnRail(tr.pts, Math.min(tr.len, Math.max(0, tr.dist + tr.dir * carStep)), tr.dir, tr.doubleTrack);
        const pMid = placeOnRail(tr.pts, tr.dist, tr.dir, tr.doubleTrack);
        const pRear = placeOnRail(tr.pts, Math.min(tr.len, Math.max(0, tr.dist - tr.dir * carStep)), tr.dir, tr.doubleTrack);

        // Brief realistic pause at TAN platform station (cooldown + min 45m separation prevents twin-platform lock!)
        if (tr.stopTimer <= 0 && tr.stopCooldown <= 0 && Math.abs(tr.dist - tr.lastStopDist) >= 45 && tr.stops && tr.stops.length > 0) {
            for (let si = 0; si < tr.stops.length; si++) {
                const st = tr.stops[si];
                if (Math.hypot(pMid.x - st[0], pMid.z - st[1]) < 6.0) {
                    tr.stopTimer = 2.2;
                    tr.stopCooldown = 8.0;
                    tr.lastStopDist = tr.dist;
                    break;
                }
            }
        }

        tr.carFront.position.set(pFront.x, pFront.y, pFront.z);
        tr.carFront.rotation.y = pFront.yaw;
        tr.carMid.position.set(pMid.x, pMid.y, pMid.z);
        tr.carMid.rotation.y = pMid.yaw;
        tr.carRear.position.set(pRear.x, pRear.y, pRear.z);
        tr.carRear.rotation.y = pRear.yaw;

        // Position dark accordion bellows cleanly between articulated car sections
        tr.bellowsA.position.set((pFront.x + pMid.x) * 0.5, (pFront.y + pMid.y) * 0.5 + 1.85, (pFront.z + pMid.z) * 0.5);
        tr.bellowsA.rotation.y = Math.atan2(pFront.x - pMid.x, pFront.z - pMid.z);
        tr.bellowsB.position.set((pMid.x + pRear.x) * 0.5, (pMid.y + pRear.y) * 0.5 + 1.85, (pMid.z + pRear.z) * 0.5);
        tr.bellowsB.rotation.y = Math.atan2(pMid.x - pRear.x, pMid.z - pRear.z);
    }

    // 4. VIP NPCs Idle & Face-Player Reactivity
    for (let i = 0; i < _vipEntities.length; i++) {
        const npc = _vipEntities[i];
        const dist = Math.hypot(px - npc.x, pz - npc.z);
        npc.group.position.y = npc.y + Math.sin(tSec * 2.6 + npc.phase) * 0.025;
        const targetYaw = (dist < 7.0) ? Math.atan2(px - npc.x, pz - npc.z) : npc.baseYaw;
        let diff = targetYaw - npc.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        npc.group.rotation.y += diff * Math.min(1, dt * 6);
    }
}

export function getNearestCityNpc(x, z, maxDist = 4.5) {
    let best = null;
    let bestD = maxDist;
    for (let i = 0; i < _vipEntities.length; i++) {
        const npc = _vipEntities[i];
        const d = Math.hypot(npc.x - x, npc.z - z);
        if (d < bestD) {
            bestD = d;
            best = npc;
        }
    }
    return best;
}

export function interactWithCityNpc(npc) {
    if (!npc) return;
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    st.cityNpcMetDay = (st.cityNpcMetDay && typeof st.cityNpcMetDay === 'object') ? st.cityNpcMetDay : {};
    const today = Number(st.day) || 1;
    const alreadyMetToday = st.cityNpcMetDay[npc.id] === today;

    if (typeof globalThis.showToast === 'function') {
        globalThis.showToast(npc.quote, npc.kind === 'rival' ? 'warning' : 'info');
    }

    if (!alreadyMetToday) {
        st.cityNpcMetDay[npc.id] = today;
        st.inspi = Math.min(100, (Number(st.inspi) || 0) + 4);
        st.hype = Math.min(100, (Number(st.hype) || 0) + 2);
        if (npc.kind === 'rapper') {
            st.rapperAffinity = (st.rapperAffinity && typeof st.rapperAffinity === 'object') ? st.rapperAffinity : {};
            st.rapperAffinity[npc.name] = Math.min(100, (Number(st.rapperAffinity[npc.name]) || 0) + 3);
        } else {
            st.rep = (Number(st.rep) || 0) + 1;
        }
        if (typeof globalThis.playSuccess === 'function') globalThis.playSuccess();
        if (typeof globalThis.showToast === 'function') {
            globalThis.showToast(`✨ Rencontre rue (${npc.name}) : +4% INSPI, +2 HYPE`, 'success');
        }
        if (typeof globalThis.updateHUD === 'function') globalThis.updateHUD();
        if (typeof globalThis.saveGame === 'function') globalThis.saveGame();
    } else if (typeof globalThis.playBleep === 'function') {
        globalThis.playBleep();
    }
}

export function getCityVipMinimapDots() {
    return _vipEntities.map(n => ({
        x: n.x,
        z: n.z,
        color: n.accentHex,
        kind: n.kind
    }));
}

void getCityLandmarks;
