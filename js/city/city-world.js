import { THREE, GLTFLoader, MeshoptDecoder } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';
import {
    buildNantesMonuments,
    tickNantesMonuments,
    getMonumentColliders,
    getBridgeElevation,
    wgs84ToLocal
} from './nantes-monuments.js';
import { buildNantesPlazas, tickNantesPlazas } from './nantes-plazas.js';

export const CITY_BOUNDS = Object.freeze({
    minX: -1360,
    maxX: 1360,
    minZ: -1360,
    maxZ: 1360
});

export const SIDEWALK_HEIGHT = 0.22;

let _cityRoot = null;
let _tileContainer = null;
let _monumentGroup = null;
let _cityBuilt = false;
let _manifest = null;
let _manifestLoaded = false;

let _loader = null;
const _tileRecords = new Map();
let _activeTileColliders = [];
let _lastPlayerTileKey = '';

const MAX_CONCURRENT_TILE_LOADS = 4;
const _tileLoadQueue = [];
let _inFlightLoads = 0;

let _labelSignMesh = null;
let _labelSignCanvas = null;
let _labelSignTex = null;
let _rivalSignMesh = null;
let _rivalSignCanvas = null;
let _rivalSignTex = null;

const _beacons = [];
const _bldgEmissiveMats = [];
const _streetPointLights = [];
let _lampHaloMat = null;
let _lampConeMat = null;
let _morrisPosterMat = null;
let _waterMat = null;
let _waterBumpTex = null;
let _terrainMat = null;
let _puddleMat = null;
let _puddleInst = null;
let _rainLines = null;
let _rainBasePos = null;
let _trafficRedMat = null;
let _trafficGreenMat = null;
let _catenaryWireMat = null;
const _streetWetTintMats = [];
const _foliageUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 }
};
let _waterMaskBytes = null;
let _waterMaskN = 280;
let _waterMaskStep = 10;
let _lastTimeTickAt = 0;
let _weatherOverride = null;
let _rainEnabled = false;
let _rainIntensity = 0;

const _facadeSourceCache = Object.create(null);
let _barkPair = null;
let _planeBarkPair = null;
let _foliageCardTex = null;
let _magnoliaCardTex = null;
let _morrisPosterTex = null;
let _matLibrary = null;

// Clean obstacle-free Nantes GPS plaza coordinates matched to IGN BD TOPO buildings
const NANTES_LANDMARK_SPECS = [
    {
        id: 'pro_studio',
        title: 'Tour 44 · Studio Pro',
        subtitle: 'Mon Penthouse / Label HQ',
        district: 'CENTRE · TOUR 44',
        pos: { x: -20.3, z: -516.9 },
        accentHex: '#fbbf24',
        billboardTag: 'LABEL HQ · TOUR 44',
        billboardKind: 'label'
    },
    {
        id: 'showcase_club',
        title: 'Stéréonox · Bounce Live',
        subtitle: 'Lancer un Showcase CCTV',
        district: "L'ÎLE DU SON · QUARTIER PROD",
        pos: { x: -501.2, z: 756.4 },
        accentHex: '#a855f7',
        billboardTag: 'BOUNCE LIVE · STÉRÉONOX'
    },
    {
        id: 'vinyl_shop',
        title: 'Disquaire Buffay / Basslin',
        subtitle: 'Digger des Samples & Licences',
        district: 'BUFFAY · BASSLIN',
        pos: { x: 356.2, z: -224.2 },
        accentHex: '#10b981',
        billboardTag: 'VINYLS & SAMPLES 44'
    },
    {
        id: 'gear_shop',
        title: 'Studio+ · Quartier Prod',
        subtitle: 'Acheter du Matos & Plugins',
        district: "L'ÎLE DU SON · QUARTIER PROD",
        pos: { x: -196.7, z: 581.6 },
        accentHex: '#38bdf8',
        billboardTag: 'HARDWARE STORE · BOUNCE CITY'
    },
    {
        id: 'bedroom',
        title: "Chambre · Les Oliv'Beats",
        subtitle: 'Rentrer dans ta Chambre',
        district: "LES OLIV'BEATS · ESTUAIRE",
        pos: { x: 680.8, z: 97.8 },
        accentHex: '#f59e0b',
        billboardTag: "SAFEHOUSE · OLIV'BEATS"
    },
    {
        id: 'rival_hq',
        title: 'QG Rival · Quai de la Basse',
        subtitle: 'Beat Battle & Top 10 Rival',
        district: 'QUAI DE LA BASSE · LOYRE',
        pos: { x: -617.2, z: 256.4 },
        accentHex: '#fb7185',
        billboardTag: 'QG RIVAL · QUAI DE LA BASSE',
        billboardKind: 'rival'
    }
];

const _landmarks = NANTES_LANDMARK_SPECS.map(s => ({
    id: s.id,
    title: s.title,
    subtitle: s.subtitle,
    district: s.district,
    x: s.pos.x,
    z: s.pos.z,
    tx: s.pos.x,
    tz: s.pos.z,
    accentHex: s.accentHex
}));

export function getNantesManifest() {
    return _manifest;
}

export function getNantesDistrictAt(x, z) {
    if (z > 320 && z < 470 && Math.abs(x) < 950) return { name: 'PONT & LOYRE · ESTUAIRE', color: '#06b6d4' };
    if (z > 960 && x < -450) return { name: 'HANGAR À PLATINES · LOYRE', color: '#f43f5e' };
    if (z >= 450 && x < -380) return { name: 'PARC DES NEFS · STUDIO', color: '#a855f7' };
    if (z >= 380) return { name: "L'ÎLE DU SON · QUARTIER PROD", color: '#38bdf8' };
    if (x < -380 && z >= 80 && z < 380) return { name: 'QUAI DE LA BASSE · LOYRE', color: '#fb7185' };
    if (x > 520 && z >= -120 && z < 380) return { name: "LES OLIV'BEATS · ESTUAIRE", color: '#f59e0b' };
    if (x > 650 && z < -250) return { name: 'JARDIN DES SAMPLES · GARE', color: '#10b981' };
    if (z < -920 && x > -250 && x < 550) return { name: "ÎLE DU CANAL · L'ERDE", color: '#34d399' };
    if (x > 120 && x < 720 && z < 60 && z > -650) return { name: 'BUFFAY · FORT DES DUCS', color: '#f59e0b' };
    return { name: 'CENTRE · TOUR 44', color: '#fbbf24' };
}

export function sampleNantesMnt(x, z) {
    if (!_manifest || !_manifest.mnt) return 2.5;
    const { n, step, heightsDm } = _manifest.mnt;
    const half = 1400;
    const fx = Math.max(0, Math.min(n - 1.001, (x + half) / step));
    const fz = Math.max(0, Math.min(n - 1.001, (z + half) / step));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h00 = heightsDm[iz * n + ix] * 0.1;
    const h10 = heightsDm[iz * n + ix + 1] * 0.1;
    const h01 = heightsDm[(iz + 1) * n + ix] * 0.1;
    const h11 = heightsDm[(iz + 1) * n + ix + 1] * 0.1;
    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return Math.max(0.0, h0 + (h1 - h0) * tz);
}

export function getCityGroundHeight(x, z) {
    const bridgeY = getBridgeElevation(x, z);
    if (bridgeY !== null) return bridgeY;
    return Math.max(0.12, sampleNantesMnt(x, z) + 0.08);
}

function decodeWaterMask(wm) {
    if (!wm || !wm.b64) {
        _waterMaskBytes = null;
        return;
    }
    const bin = atob(wm.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    _waterMaskBytes = bytes;
    _waterMaskN = Number(wm.n) || 280;
    _waterMaskStep = Number(wm.step) || 10;
}

function isRawWaterBit(x, z) {
    if (!_waterMaskBytes) return false;
    const ix = Math.floor((x + 1400) / _waterMaskStep);
    const iz = Math.floor((z + 1400) / _waterMaskStep);
    if (ix < 0 || ix >= _waterMaskN || iz < 0 || iz >= _waterMaskN) return false;
    const bitIdx = iz * _waterMaskN + ix;
    return ((_waterMaskBytes[bitIdx >> 3] >> (bitIdx & 7)) & 1) === 1;
}

export function isPointInWater(x, z) {
    if (getBridgeElevation(x, z) !== null) return false;
    if (!_waterMaskBytes) return sampleNantesMnt(x, z) <= 0.04;
    return isRawWaterBit(x, z);
}

function makeScaledCanvasTexture(canvas, isSrgb, rx = 1, ry = 1) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = 4;
    if (isSrgb && 'colorSpace' in tex && THREE.SRGBColorSpace) {
        tex.colorSpace = THREE.SRGBColorSpace;
    }
    return tex;
}

function getDistrictFacadeCanvases(style) {
    if (_facadeSourceCache[style]) return _facadeSourceCache[style];

    const isShop = style === 'shopfront';
    const W = 1024;
    const H = isShop ? 512 : 1024;
    const colC = document.createElement('canvas'); colC.width = W; colC.height = H;
    const bumpC = document.createElement('canvas'); bumpC.width = W; bumpC.height = H;
    const roughC = document.createElement('canvas'); roughC.width = W; roughC.height = H;
    const emC = document.createElement('canvas'); emC.width = W; emC.height = H;

    const cCtx = colC.getContext('2d');
    const bCtx = bumpC.getContext('2d');
    const rCtx = roughC.getContext('2d');
    const eCtx = emC.getContext('2d');

    eCtx.fillStyle = '#000000'; eCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = 'rgb(224,224,224)'; rCtx.fillRect(0, 0, W, H);
    bCtx.fillStyle = 'rgb(150,150,150)'; bCtx.fillRect(0, 0, W, H);

    // Ground-Floor Commercial Storefronts & Historic Carriage Doors (8 bays x 128px on 1024x512)
    if (isShop) {
        cCtx.fillStyle = '#dfd6c2';
        cCtx.fillRect(0, 0, W, H);
        // Mineral tuffeau stone texture across ground floor pilasters
        for (let i = 0; i < 1600; i++) {
            const sx = (i * 197) % W, sy = (i * 113) % H;
            cCtx.fillStyle = i % 2 === 0 ? 'rgba(255,250,240,0.08)' : 'rgba(90,78,60,0.07)';
            cCtx.fillRect(sx, sy, 6, 4);
        }
        // Granite plinth kickplate & upper molded stringcourse
        cCtx.fillStyle = '#4e4b47';
        cCtx.fillRect(0, H - 54, W, 54);
        cCtx.fillStyle = '#d3c9b3';
        cCtx.fillRect(0, 0, W, 36);
        bCtx.fillStyle = 'rgb(230,230,230)';
        bCtx.fillRect(0, 0, W, 36);
        bCtx.fillRect(0, H - 54, W, 54);

        const shopColors = ['#1f342b', '#4d2326', '#212b3d', '#3e2d20', '#2b3329', '#382a38'];
        const awningColors = [
            ['#6b2429', '#e2dccf'],
            ['#1d4537', '#e0dbd0'],
            null,
            ['#26344a', '#26344a'],
            ['#5c381c', '#e6dcc8'],
            null
        ];
        const shopSigns = ['BOULANGERIE', 'LIBRAIRIE', 'PORTE COCHÈRE', 'CAFÉ DES ARTS', 'TORRÉFACTEUR', 'PORTE COCHÈRE', 'DISQUAIRE', 'FLEURISTE'];
        for (let b = 0; b < 8; b++) {
            const bx = b * 128;
            const isDoorBay = (b === 2 || b === 5);

            if (isDoorBay) {
                // Historic arched tuffeau stone carriage entrance (porte cochère)
                cCtx.fillStyle = '#cfc4ae';
                cCtx.fillRect(bx + 12, 52, 104, H - 106);
                cCtx.fillStyle = '#e7dfd0';
                cCtx.fillRect(bx + 20, 62, 88, H - 116);
                cCtx.fillStyle = '#38261a';
                cCtx.fillRect(bx + 28, 86, 72, H - 140);
                // Fanlight transom + carved stone keystone
                cCtx.fillStyle = '#1b2633';
                cCtx.beginPath();
                cCtx.arc(bx + 64, 130, 36, Math.PI, 0);
                cCtx.fill();
                eCtx.fillStyle = 'rgba(255, 214, 150, 0.35)';
                eCtx.beginPath();
                eCtx.arc(bx + 64, 130, 32, Math.PI, 0);
                eCtx.fill();
                cCtx.fillStyle = '#efe8d8';
                cCtx.fillRect(bx + 58, 72, 12, 18);
                // Twin wooden door leaves + brass knockers
                cCtx.strokeStyle = '#24170f';
                cCtx.lineWidth = 3;
                cCtx.beginPath(); cCtx.moveTo(bx + 64, 132); cCtx.lineTo(bx + 64, H - 54); cCtx.stroke();
                cCtx.fillStyle = '#d4af37';
                cCtx.fillRect(bx + 56, H * 0.56, 4, 6);
                cCtx.fillRect(bx + 68, H * 0.56, 4, 6);
                continue;
            }

            const sIdx = b > 5 ? b - 2 : (b > 2 ? b - 1 : b);
            cCtx.fillStyle = shopColors[sIdx % shopColors.length];
            cCtx.fillRect(bx + 6, 42, 116, H - 96);
            cCtx.fillStyle = '#15181e';
            cCtx.fillRect(bx + 10, 48, 108, 24);
            cCtx.fillStyle = '#ede4d2';
            cCtx.font = 'bold 10px sans-serif';
            cCtx.textAlign = 'center';
            cCtx.fillText(shopSigns[b], bx + 64, 64);
            eCtx.fillStyle = 'rgba(255, 224, 170, 0.32)';
            eCtx.fillRect(bx + 16, 52, 96, 14);

            const awn = awningColors[sIdx % awningColors.length];
            if (awn) {
                for (let s = 0; s < 8; s++) {
                    cCtx.fillStyle = (s % 2 === 0) ? awn[0] : awn[1];
                    cCtx.fillRect(bx + 6 + s * 14.5, 76, 14.5, 30);
                }
            }

            const vx = bx + 16, vy = awn ? 114 : 84, vw = 96, vh = H - 62 - (awn ? 114 : 84);
            const vGrad = cCtx.createLinearGradient(vx, vy, vx, vy + vh);
            vGrad.addColorStop(0, sIdx % 2 === 0 ? '#2b333d' : '#352a1e');
            vGrad.addColorStop(0.55, sIdx % 2 === 0 ? '#50422f' : '#634b2b');
            vGrad.addColorStop(1, '#191410');
            cCtx.fillStyle = vGrad;
            cCtx.fillRect(vx, vy, vw, vh);
            rCtx.fillStyle = 'rgb(28,28,28)';
            rCtx.fillRect(vx, vy, vw, vh);
            bCtx.fillStyle = 'rgb(48,48,48)';
            bCtx.fillRect(vx, vy, vw, vh);

            const eGrad = eCtx.createLinearGradient(vx, vy, vx, vy + vh);
            eGrad.addColorStop(0, sIdx % 3 === 0 ? '#f6b352' : '#fcd894');
            eGrad.addColorStop(0.62, '#7d4316');
            eGrad.addColorStop(1, '#241408');
            eCtx.fillStyle = eGrad;
            eCtx.fillRect(vx + 3, vy + 3, vw - 6, vh - 6);

            // Subtle display shelves / tables silhouettes + thin mullions
            cCtx.fillStyle = 'rgba(18, 14, 11, 0.65)';
            eCtx.fillStyle = '#090705';
            cCtx.fillRect(vx + 6, vy + vh * 0.62, vw - 12, vh * 0.36);
            eCtx.fillRect(vx + 6, vy + vh * 0.62, vw - 12, vh * 0.36);
            cCtx.fillStyle = '#1c1917';
            cCtx.fillRect(vx + vw * 0.65, vy, 4, vh);
            cCtx.fillRect(vx, vy + vh * 0.25, vw, 4);
            eCtx.fillStyle = '#000000';
            eCtx.fillRect(vx + vw * 0.65, vy, 4, vh);
            eCtx.fillRect(vx, vy + vh * 0.25, vw, 4);
        }
        const res = { colC, bumpC, roughC, emC };
        _facadeSourceCache[style] = res;
        return res;
    }

    const cfg = {
        tuffeau: {
            base: '#e4dcc9', mortar: '#cfc6b1', ledge: '#efe8d8', frame: '#383028', shutter: '#58676d',
            rows: 3, cols: 4, sillH: 18, hasBalcony: true, hasShutters: true, archedTop: false,
            glassTop: '#1c2b3a', glassBot: '#355069', emCol: '#ffdf9e'
        },
        feydeau: {
            base: '#e5dcc6', mortar: '#c9bfaa', ledge: '#f2ecdc', frame: '#332b22', shutter: '#5c695e',
            rows: 3, cols: 4, sillH: 20, hasBalcony: true, hasShutters: true, archedTop: true,
            glassTop: '#182736', glassBot: '#314b64', emCol: '#ffd895'
        },
        colombage: {
            base: '#dfd0b3', mortar: '#bfa885', ledge: '#432e21', frame: '#35251a', shutter: '#523b2c',
            rows: 3, cols: 4, sillH: 18, hasBalcony: false, hasShutters: true, archedTop: false,
            glassTop: '#182430', glassBot: '#2e4154', emCol: '#ffd089'
        },
        haussmann: {
            base: '#d4cab6', mortar: '#b8ae99', ledge: '#e5ded0', frame: '#302c28', shutter: '#4d5866',
            rows: 3, cols: 4, sillH: 18, hasBalcony: true, hasShutters: false, archedTop: false,
            glassTop: '#1c2c3c', glassBot: '#39526b', emCol: '#ffd89a'
        },
        brick: {
            base: '#8d5644', mortar: '#6e625a', ledge: '#dfd6c4', frame: '#242830', shutter: '#3e4e57',
            rows: 4, cols: 4, sillH: 14, hasBalcony: false, hasShutters: false, archedTop: false,
            glassTop: '#172330', glassBot: '#2f455c', emCol: '#ffe2a8'
        },
        beton50: {
            base: '#aeb4bd', mortar: '#8d949e', ledge: '#c8cdd6', frame: '#222833', shutter: '#475569',
            rows: 4, cols: 4, sillH: 14, hasBalcony: false, hasShutters: false, archedTop: false,
            glassTop: '#1b2838', glassBot: '#344b64', emCol: '#fdecc4'
        },
        modern: {
            base: '#4e5766', mortar: '#363d4a', ledge: '#6e798c', frame: '#151a24', shutter: null,
            rows: 4, cols: 4, sillH: 12, hasBalcony: false, hasShutters: false, archedTop: false,
            glassTop: '#172739', glassBot: '#2d445f', emCol: '#fde68a'
        },
        tower: {
            base: '#253142', mortar: '#192230', ledge: '#4a5a72', frame: '#111926', shutter: null,
            rows: 4, cols: 5, sillH: 10, hasBalcony: false, hasShutters: false, archedTop: false,
            glassTop: '#16283e', glassBot: '#345376', emCol: '#e2f0ff'
        }
    }[style] || {
        base: '#9ca3af', mortar: '#6b7280', ledge: '#cbd5e1', frame: '#111827', shutter: null,
        rows: 4, cols: 4, sillH: 12, hasBalcony: false, hasShutters: false, archedTop: false,
        glassTop: '#172434', glassBot: '#2e455d', emCol: '#fde68a'
    };

    cCtx.fillStyle = cfg.base;
    cCtx.fillRect(0, 0, W, H);

    if (style === 'tuffeau' || style === 'haussmann' || style === 'feydeau') {
        const stoneH = 44, stoneW = 128;
        cCtx.strokeStyle = cfg.mortar;
        cCtx.lineWidth = 1.6;
        for (let sy = 0; sy < H; sy += stoneH) {
            const off = (Math.floor(sy / stoneH) % 2) * (stoneW / 2);
            cCtx.beginPath(); cCtx.moveTo(0, sy); cCtx.lineTo(W, sy); cCtx.stroke();
            for (let sx = -stoneW; sx < W + stoneW; sx += stoneW) {
                const tint = (((sy * 11 + sx) % 9) - 4) * 1.8;
                const baseRGB = style === 'feydeau' ? [232, 223, 202] : (style === 'tuffeau' ? [228, 220, 201] : [212, 202, 182]);
                cCtx.fillStyle = `rgb(${Math.round(baseRGB[0] + tint)}, ${Math.round(baseRGB[1] + tint)}, ${Math.round(baseRGB[2] + tint)})`;
                cCtx.fillRect(sx + off + 1, sy + 1, stoneW - 2, stoneH - 2);
                bCtx.fillStyle = 'rgb(164,164,164)';
                bCtx.fillRect(sx + off + 1, sy + 1, stoneW - 2, stoneH - 2);
            }
        }
        // Subtle mineral limestone speckles
        for (let i = 0; i < 3600; i++) {
            const hx = (i * 193) % W, hy = (i * 317) % H;
            cCtx.fillStyle = i % 2 === 0 ? 'rgba(255,252,244,0.06)' : 'rgba(84,72,56,0.05)';
            cCtx.fillRect(hx, hy, 4, 3);
        }
        cCtx.fillStyle = 'rgba(28, 24, 20, 0.05)';
        cCtx.fillRect(0, 0, W, 28);
    } else if (style === 'colombage') {
        cCtx.fillStyle = '#3b281c';
        bCtx.fillStyle = 'rgb(215,215,215)';
        for (let x = 0; x <= W; x += 256) {
            cCtx.fillRect(x - 10, 0, 20, H);
            bCtx.fillRect(x - 10, 0, 20, H);
        }
        for (let x = 0; x < W; x += 128) {
            cCtx.fillRect(x - 5, 0, 10, H);
        }
        const rH = H / cfg.rows;
        cCtx.strokeStyle = '#3b281c';
        cCtx.lineWidth = 11;
        for (let r = 0; r < cfg.rows; r++) {
            const y0 = r * rH;
            cCtx.beginPath();
            for (let cIdx = 0; cIdx < cfg.cols; cIdx++) {
                const x0 = cIdx * 256;
                cCtx.moveTo(x0, y0); cCtx.lineTo(x0 + 256, y0 + rH);
                cCtx.moveTo(x0 + 256, y0); cCtx.lineTo(x0, y0 + rH);
            }
            cCtx.stroke();
        }
    } else if (style === 'brick') {
        const bH = 20, bW = 56;
        const shades = ['#8c5443', '#7d4838', '#99604d', '#734235'];
        cCtx.fillStyle = cfg.mortar;
        cCtx.fillRect(0, 0, W, H);
        let rowNum = 0;
        for (let by = 0; by < H; by += bH) {
            const off = (rowNum % 2) * (bW / 2);
            for (let bx = -bW; bx < W + bW; bx += bW) {
                cCtx.fillStyle = shades[Math.abs((rowNum * 5 + Math.floor(bx / bW) * 11) % shades.length)];
                cCtx.fillRect(bx + off + 2, by + 2, bW - 4, bH - 4);
            }
            rowNum++;
        }
        for (let by = 0; by < H; by += 52) {
            cCtx.fillStyle = '#dfd6c2';
            cCtx.fillRect(0, by, 36, 46);
            cCtx.fillRect(W - 36, by, 36, 46);
        }
    } else if (style === 'beton50') {
        // Postwar concrete grid with varied panel joints & textured spandrels
        for (let y = 0; y < H; y += 64) {
            cCtx.strokeStyle = 'rgba(70,76,86,0.22)';
            cCtx.lineWidth = 2;
            cCtx.beginPath(); cCtx.moveTo(0, y); cCtx.lineTo(W, y); cCtx.stroke();
        }
        cCtx.fillStyle = '#9aa1ab';
        for (let x = 0; x < W; x += 256) {
            cCtx.fillRect(x, 0, 32, H);
            bCtx.fillStyle = 'rgb(220,220,220)';
            bCtx.fillRect(x, 0, 32, H);
        }
    } else if (style === 'modern') {
        // Architectural cladding bands + subtle anodized panels
        for (let x = 0; x < W; x += 128) {
            cCtx.fillStyle = (x / 128) % 2 === 0 ? '#4d5766' : '#576171';
            cCtx.fillRect(x, 0, 126, H);
        }
    } else if (style === 'tower') {
        rCtx.fillStyle = 'rgb(115,115,115)';
        rCtx.fillRect(0, 0, W, H);
    }

    const rowH = H / cfg.rows;
    const colW = W / cfg.cols;

    for (let r = 0; r < cfg.rows; r++) {
        const fTop = r * rowH;
        cCtx.fillStyle = cfg.ledge;
        cCtx.fillRect(0, fTop, W, cfg.sillH);
        const ao = cCtx.createLinearGradient(0, fTop + cfg.sillH, 0, fTop + cfg.sillH + 18);
        ao.addColorStop(0, 'rgba(0,0,0,0.24)');
        ao.addColorStop(1, 'rgba(0,0,0,0)');
        cCtx.fillStyle = ao;
        cCtx.fillRect(0, fTop + cfg.sillH, W, 18);
        bCtx.fillStyle = 'rgb(232,232,232)';
        bCtx.fillRect(0, fTop, W, cfg.sillH);

        for (let col = 0; col < cfg.cols; col++) {
            // Authentic Nantes stone-to-glass ratio (~55-60% limestone around tall 1:1.95 casements)
            const isClassic = (style === 'tuffeau' || style === 'feydeau' || style === 'haussmann' || style === 'colombage' || style === 'brick');
            const padX = style === 'tower' ? 14 : (isClassic ? Math.round(colW * 0.275) : Math.round(colW * 0.16));
            const padY = style === 'tower' ? 18 : (isClassic ? Math.round(rowH * 0.145) : Math.round(rowH * 0.14));
            const asymShift = (style === 'beton50' || style === 'modern') ? (((r + col) % 2) * 10 - 5) : 0;
            const wx = col * colW + padX + asymShift;
            const wy = fTop + cfg.sillH + padY;
            const ww = colW - padX * 2;
            const wh = rowH - cfg.sillH - padY * 1.65;

            if (style !== 'tower' && style !== 'modern') {
                const streak = cCtx.createLinearGradient(wx, wy + wh, wx, wy + wh + 28);
                streak.addColorStop(0, 'rgba(30, 25, 20, 0.20)');
                streak.addColorStop(1, 'rgba(30, 25, 20, 0)');
                cCtx.fillStyle = streak;
                cCtx.fillRect(wx - 4, wy + wh + 3, ww + 8, 28);
            }

            const winHash = Math.abs(Math.sin((r * 23 + col * 41 + style.length * 11) * 12.9898) * 43758.5453) % 1;

            if (cfg.hasShutters && cfg.shutter && winHash > 0.22) {
                const sw = 22;
                cCtx.fillStyle = cfg.shutter;
                cCtx.fillRect(wx - sw - 8, wy + 4, sw, wh - 4);
                cCtx.fillRect(wx + ww + 8, wy + 4, sw, wh - 4);
                bCtx.fillStyle = 'rgb(195,195,195)';
                bCtx.fillRect(wx - sw - 8, wy + 4, sw, wh - 4);
                bCtx.fillRect(wx + ww + 8, wy + 4, sw, wh - 4);
                cCtx.fillStyle = 'rgba(0,0,0,0.22)';
                for (let ly = wy + 12; ly < wy + wh - 8; ly += 10) {
                    cCtx.fillRect(wx - sw - 6, ly, sw - 4, 3);
                    cCtx.fillRect(wx + ww + 10, ly, sw - 4, 3);
                }
            }

            if (style === 'brick' || style === 'tuffeau' || style === 'feydeau' || style === 'haussmann') {
                cCtx.fillStyle = style === 'feydeau' ? '#f1ead8' : '#ece4d2';
                cCtx.fillRect(wx - 9, wy - 10, ww + 18, wh + 18);
                bCtx.fillStyle = 'rgb(205,205,205)';
                bCtx.fillRect(wx - 9, wy - 10, ww + 18, wh + 18);
            }
            if (cfg.archedTop) {
                cCtx.fillStyle = '#ddd3be';
                cCtx.beginPath();
                cCtx.arc(wx + ww * 0.5, wy + 10, ww * 0.48, Math.PI, 0);
                cCtx.fill();
                cCtx.fillStyle = '#f3ede0';
                cCtx.fillRect(wx + ww * 0.5 - 10, wy - 24, 20, 24);
                bCtx.fillStyle = 'rgb(245,245,245)';
                bCtx.fillRect(wx + ww * 0.5 - 10, wy - 24, 20, 24);
            }

            cCtx.fillStyle = cfg.frame;
            cCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

            const gGrad = cCtx.createLinearGradient(wx, wy, wx + ww * 0.4, wy + wh);
            gGrad.addColorStop(0, cfg.glassTop);
            gGrad.addColorStop(0.55, cfg.glassBot);
            gGrad.addColorStop(1, '#101824');
            cCtx.fillStyle = gGrad;
            cCtx.fillRect(wx, wy, ww, wh);

            cCtx.fillStyle = 'rgba(205, 228, 255, 0.14)';
            cCtx.beginPath();
            cCtx.moveTo(wx, wy + wh * 0.25);
            cCtx.lineTo(wx + ww * 0.65, wy);
            cCtx.lineTo(wx + ww, wy);
            cCtx.lineTo(wx, wy + wh * 0.65);
            cCtx.closePath();
            cCtx.fill();

            rCtx.fillStyle = 'rgb(24, 24, 24)';
            rCtx.fillRect(wx, wy, ww, wh);
            bCtx.fillStyle = 'rgb(42, 42, 42)';
            bCtx.fillRect(wx, wy, ww, wh);

            // Fine French 6-pane casement sash mullions (cream/off-white for historic styles)
            const sashCol = isClassic ? '#e4dfd2' : cfg.frame;
            cCtx.fillStyle = sashCol;
            cCtx.fillRect(wx + ww * 0.5 - 2.5, wy, 5, wh);
            cCtx.fillRect(wx, wy + wh * 0.34, ww, 4);
            cCtx.fillRect(wx, wy + wh * 0.68, ww, 3.5);

            // Ornate wrought-iron Nantes guardrails / balcony grilles
            if (cfg.hasBalcony) {
                const railTop = wy + wh * 0.66;
                cCtx.fillStyle = '#18181b';
                cCtx.fillRect(wx - 7, railTop, ww + 14, 5);
                cCtx.fillRect(wx - 7, wy + wh + 2, ww + 14, 4);
                for (let rx = wx; rx <= wx + ww; rx += 13) {
                    cCtx.fillRect(rx, railTop, 2.5, wy + wh - railTop + 2);
                    if (rx + 6 <= wx + ww) {
                        cCtx.beginPath();
                        cCtx.arc(rx + 6.5, (railTop + wy + wh) * 0.5, 4.5, 0, Math.PI * 2);
                        cCtx.strokeStyle = '#18181b';
                        cCtx.lineWidth = 1.6;
                        cCtx.stroke();
                    }
                }
            }

            if (winHash > 0.50) {
                const isTvBlue = winHash > 0.90 && style !== 'tower';
                const roomGrad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
                if (isTvBlue) {
                    roomGrad.addColorStop(0, '#1f3b5c');
                    roomGrad.addColorStop(0.5, '#72c2f5');
                    roomGrad.addColorStop(1, '#1a324d');
                } else {
                    const warmMid = winHash > 0.78 ? '#fae1b3' : (winHash > 0.65 ? '#f5b864' : '#e69b48');
                    roomGrad.addColorStop(0, '#442c13');
                    roomGrad.addColorStop(0.45, warmMid);
                    roomGrad.addColorStop(1, '#543211');
                }
                eCtx.fillStyle = roomGrad;
                eCtx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
                if ((r + col) % 2 === 0) {
                    const curtW = Math.max(8, ww * 0.19);
                    eCtx.fillStyle = 'rgba(15, 10, 5, 0.76)';
                    eCtx.fillRect(wx + 4, wy + 4, curtW, wh - 8);
                    eCtx.fillRect(wx + ww - 4 - curtW, wy + 4, curtW, wh - 8);
                } else if (winHash < 0.66) {
                    eCtx.fillStyle = 'rgba(12, 9, 6, 0.70)';
                    eCtx.fillRect(wx + 4, wy + 4, ww - 8, wh * 0.36);
                }
                eCtx.fillStyle = '#000000';
                eCtx.fillRect(wx + ww * 0.5 - 2.5, wy, 5, wh);
                eCtx.fillRect(wx, wy + wh * 0.34, ww, 4);
                eCtx.fillRect(wx, wy + wh * 0.68, ww, 3.5);
                if (cfg.hasBalcony) {
                    const railTop = wy + wh * 0.66;
                    eCtx.fillRect(wx - 7, railTop, ww + 14, 5);
                    for (let rx = wx; rx <= wx + ww; rx += 13) {
                        eCtx.fillRect(rx, railTop, 2.5, wy + wh - railTop + 2);
                    }
                }
            }
        }
    }

    const res = { colC, bumpC, roughC, emC };
    _facadeSourceCache[style] = res;
    return res;
}

function makeBuildingMat(style) {
    const src = getDistrictFacadeCanvases(style);
    const mat = new THREE.MeshStandardMaterial({
        map: makeScaledCanvasTexture(src.colC, true, 1, 1),
        bumpMap: makeScaledCanvasTexture(src.bumpC, false, 1, 1),
        bumpScale: 0.16,
        roughnessMap: makeScaledCanvasTexture(src.roughC, false, 1, 1),
        roughness: 1.0,
        metalness: style === 'tower' ? 0.38 : 0.08,
        vertexColors: true,
        emissiveMap: makeScaledCanvasTexture(src.emC, true, 1, 1),
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.06
    });
    _bldgEmissiveMats.push(mat);
    _streetWetTintMats.push(mat);
    return mat;
}

function getMaterialLibrary() {
    if (_matLibrary) return _matLibrary;

    const roadC = document.createElement('canvas'); roadC.width = 256; roadC.height = 256;
    const rCtx = roadC.getContext('2d');
    rCtx.fillStyle = '#202530'; rCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
        rCtx.fillStyle = (i % 3 === 0) ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.24)';
        rCtx.fillRect((i * 73) % 256, (i * 139) % 256, 2, 2);
    }
    // Tire-wear tracks & subtle bituminous tar crack repair patina
    rCtx.fillStyle = 'rgba(10, 12, 18, 0.22)';
    rCtx.fillRect(48, 0, 22, 256);
    rCtx.fillRect(88, 0, 22, 256);
    rCtx.fillRect(146, 0, 22, 256);
    rCtx.fillRect(186, 0, 22, 256);
    rCtx.strokeStyle = 'rgba(12, 14, 18, 0.55)';
    rCtx.lineWidth = 2;
    rCtx.beginPath(); rCtx.moveTo(64, 18); rCtx.lineTo(79, 86); rCtx.lineTo(72, 168); rCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(192, 95); rCtx.lineTo(176, 188); rCtx.stroke();
    // Crisp Nantes granite sidewalk curbs & dark rain gutters flanking both sides of carriageway
    rCtx.fillStyle = '#a4aab6';
    rCtx.fillRect(0, 0, 15, 256);
    rCtx.fillRect(241, 0, 15, 256);
    rCtx.fillStyle = 'rgba(20, 24, 32, 0.5)';
    for (let y = 0; y < 256; y += 32) {
        rCtx.fillRect(0, y, 15, 2);
        rCtx.fillRect(241, y, 15, 2);
    }
    rCtx.fillStyle = '#10141d';
    rCtx.fillRect(15, 0, 6, 256);
    rCtx.fillRect(235, 0, 6, 256);
    // Worn white edge lines & weathered dashed center road divider
    rCtx.fillStyle = 'rgba(226, 232, 240, 0.42)';
    rCtx.fillRect(25, 0, 4, 256);
    rCtx.fillRect(227, 0, 4, 256);
    rCtx.fillStyle = 'rgba(226, 232, 240, 0.52)';
    for (let y = 0; y < 256; y += 64) rCtx.fillRect(126, y + 8, 4, 34);

    // Historic Nantes granite-cobble roadway (Bouffay / Graslin / Château) with light granite curbs
    const roadCobbleC = document.createElement('canvas'); roadCobbleC.width = 256; roadCobbleC.height = 256;
    const roadCobbleB = document.createElement('canvas'); roadCobbleB.width = 256; roadCobbleB.height = 256;
    const rcCtx = roadCobbleC.getContext('2d');
    const rcbCtx = roadCobbleB.getContext('2d');
    rcCtx.fillStyle = '#333945'; rcCtx.fillRect(0, 0, 256, 256);
    rcbCtx.fillStyle = 'rgb(75,75,75)'; rcbCtx.fillRect(0, 0, 256, 256);
    let rcRow = 0;
    for (let y = 0; y < 256; y += 16) {
        const off = (rcRow % 2) * 12;
        for (let x = -24; x < 280; x += 24) {
            const v = (((rcRow * 17 + Math.floor(x / 24) * 29) % 17) - 8) * 1.6;
            const g = Math.max(66, Math.min(110, Math.round(86 + v)));
            rcCtx.fillStyle = `rgb(${g}, ${g + 4}, ${g + 12})`;
            rcCtx.fillRect(x + off + 1, y + 1, 22, 14);
            rcbCtx.fillStyle = 'rgb(195,195,195)';
            rcbCtx.fillRect(x + off + 1, y + 1, 22, 14);
        }
        rcRow++;
    }
    rcCtx.fillStyle = '#a8aeb9';
    rcCtx.fillRect(0, 0, 16, 256);
    rcCtx.fillRect(240, 0, 16, 256);
    rcCtx.fillStyle = '#181c26';
    rcCtx.fillRect(16, 0, 5, 256);
    rcCtx.fillRect(235, 0, 5, 256);
    rcbCtx.fillStyle = 'rgb(230,230,230)';
    rcbCtx.fillRect(0, 0, 16, 256);
    rcbCtx.fillRect(240, 0, 16, 256);

    const waterBumpC = document.createElement('canvas'); waterBumpC.width = 256; waterBumpC.height = 256;
    const wbCtx = waterBumpC.getContext('2d');
    const wbImg = wbCtx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
        const v = (y / 256) * Math.PI * 2;
        for (let x = 0; x < 256; x++) {
            const u = (x / 256) * Math.PI * 2;
            const wv = Math.sin(u * 4 + v * 2) * 0.4 + Math.cos(u * 7 - v * 5) * 0.35 + Math.sin(v * 9 + u) * 0.25;
            const g = Math.max(0, Math.min(255, Math.round(128 + wv * 58)));
            const idx = (y * 256 + x) * 4;
            wbImg.data[idx] = g;
            wbImg.data[idx + 1] = g;
            wbImg.data[idx + 2] = g;
            wbImg.data[idx + 3] = 255;
        }
    }
    wbCtx.putImageData(wbImg, 0, 0);
    _waterBumpTex = makeScaledCanvasTexture(waterBumpC, false, 45, 45);

    _waterMat = new THREE.MeshStandardMaterial({
        color: '#0e3c50',
        emissive: '#071c2b',
        emissiveIntensity: 0.22,
        bumpMap: _waterBumpTex,
        bumpScale: 0.16,
        roughness: 0.24,
        metalness: 0.26,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
    });

    const parkC = document.createElement('canvas'); parkC.width = 512; parkC.height = 512;
    const pCtx = parkC.getContext('2d');
    const parkB = document.createElement('canvas'); parkB.width = 512; parkB.height = 512;
    const pbCtx = parkB.getContext('2d');
    pCtx.fillStyle = '#36653a'; pCtx.fillRect(0, 0, 512, 512);
    pbCtx.fillStyle = 'rgb(126,126,126)'; pbCtx.fillRect(0, 0, 512, 512);
    // Soft low-contrast soil & turf patches (no crisp square blocks)
    for (let i = 0; i < 420; i++) {
        const hx = Math.abs(Math.sin(i * 19.31 + 0.7) * 43758.5453) % 1;
        const hy = Math.abs(Math.sin(i * 41.73 + 2.3) * 43758.5453) % 1;
        const r = 12 + (i % 18);
        const cx = hx * 512, cy = hy * 512;
        const g = pCtx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, i % 2 === 0 ? 'rgba(68,116,66,0.14)' : 'rgba(38,74,42,0.14)');
        g.addColorStop(1, 'rgba(54,101,58,0)');
        pCtx.fillStyle = g;
        pCtx.beginPath(); pCtx.arc(cx, cy, r, 0, Math.PI * 2); pCtx.fill();
    }
    // Fine dense grass blades
    const grassBlades = ['rgba(66,118,64,0.34)', 'rgba(42,84,46,0.32)', 'rgba(84,132,72,0.28)', 'rgba(52,98,56,0.34)'];
    for (let i = 0; i < 16000; i++) {
        const hx = Math.abs(Math.sin(i * 12.9898 + 1.23) * 43758.5453) % 1;
        const hy = Math.abs(Math.sin(i * 78.233 + 4.56) * 43758.5453) % 1;
        const gx = hx * 512, gy = hy * 512;
        const tilt = (((i % 7) - 3) * 0.45);
        pCtx.strokeStyle = grassBlades[i % grassBlades.length];
        pCtx.lineWidth = 1.1;
        pCtx.beginPath();
        pCtx.moveTo(gx, gy);
        pCtx.lineTo(gx + tilt, gy - (2.4 + (i % 3) * 0.9));
        pCtx.stroke();
        if (i % 2 === 0) {
            pbCtx.fillStyle = (i % 4 === 0) ? 'rgba(155,155,155,0.25)' : 'rgba(100,100,100,0.25)';
            pbCtx.fillRect(gx, gy, 1.4, 2.6);
        }
    }

    const slateC = document.createElement('canvas'); slateC.width = 512; slateC.height = 512;
    const sCtx = slateC.getContext('2d');
    const slateB = document.createElement('canvas'); slateB.width = 512; slateB.height = 512;
    const sbCtx = slateB.getContext('2d');
    sCtx.fillStyle = '#252f3f'; sCtx.fillRect(0, 0, 512, 512);
    sbCtx.fillStyle = 'rgb(85,85,85)'; sbCtx.fillRect(0, 0, 512, 512);
    const slateTones = ['#2b3648', '#242e3d', '#333f52', '#1f2836', '#2e3a4c'];
    for (let y = 0; y < 512; y += 22) {
        const off = (Math.floor(y / 22) % 2) * 18;
        for (let x = -36; x < 548; x += 36) {
            const idx = Math.abs((x * 13 + y * 7) % slateTones.length);
            sCtx.fillStyle = slateTones[idx];
            sCtx.fillRect(x + off + 1, y + 1, 34, 20);
            sCtx.fillStyle = 'rgba(195, 210, 232, 0.10)';
            sCtx.fillRect(x + off + 1, y + 19, 34, 1.5);
            sbCtx.fillStyle = 'rgb(185,185,185)';
            sbCtx.fillRect(x + off + 1, y + 1, 34, 20);
        }
    }

    const tileC = document.createElement('canvas'); tileC.width = 256; tileC.height = 256;
    const tCtx = tileC.getContext('2d');
    const tileB = document.createElement('canvas'); tileB.width = 256; tileB.height = 256;
    const tbCtx = tileB.getContext('2d');
    tCtx.fillStyle = '#7e3b2c'; tCtx.fillRect(0, 0, 256, 256);
    tbCtx.fillStyle = 'rgb(80,80,80)'; tbCtx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 22) {
        for (let x = 0; x < 256; x += 20) {
            const v = (((x * 7 + y * 11) % 14) - 7) * 1.8;
            tCtx.fillStyle = `rgb(${Math.round(145 + v)}, ${Math.round(73 + v * 0.6)}, ${Math.round(56 + v * 0.5)})`;
            tCtx.fillRect(x + 2, y + 1, 16, 19);
            tbCtx.fillStyle = 'rgb(200,200,200)';
            tbCtx.fillRect(x + 3, y + 1, 14, 19);
        }
    }

    const zincC = document.createElement('canvas'); zincC.width = 256; zincC.height = 256;
    const zCtx = zincC.getContext('2d');
    const zincB = document.createElement('canvas'); zincB.width = 256; zincB.height = 256;
    const zbCtx = zincB.getContext('2d');
    zCtx.fillStyle = '#75828e'; zCtx.fillRect(0, 0, 256, 256);
    zbCtx.fillStyle = 'rgb(120,120,120)'; zbCtx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 24) {
        const tint = ((x / 24) % 3 - 1) * 5;
        zCtx.fillStyle = `rgb(${120 + tint}, ${132 + tint}, ${144 + tint})`;
        zCtx.fillRect(x + 2, 0, 20, 256);
        zbCtx.fillStyle = 'rgb(215,215,215)';
        zbCtx.fillRect(x, 0, 3, 256);
    }

    const curbC = document.createElement('canvas'); curbC.width = 128; curbC.height = 128;
    const cuCtx = curbC.getContext('2d');
    cuCtx.fillStyle = '#9aa1ab'; cuCtx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 32) {
        cuCtx.fillStyle = 'rgba(30,36,44,0.32)';
        cuCtx.fillRect(0, y, 128, 2);
    }
    for (let i = 0; i < 650; i++) {
        cuCtx.fillStyle = (i % 2 === 0) ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
        cuCtx.fillRect((i * 37) % 128, (i * 71) % 128, 2, 2);
    }

    _matLibrary = {
        mat_tuffeau: makeBuildingMat('tuffeau'),
        mat_feydeau: makeBuildingMat('feydeau'),
        mat_colombage: makeBuildingMat('colombage'),
        mat_haussmann: makeBuildingMat('haussmann'),
        mat_brick: makeBuildingMat('brick'),
        mat_beton50: makeBuildingMat('beton50'),
        mat_modern: makeBuildingMat('modern'),
        mat_tower: makeBuildingMat('tower'),
        mat_shopfront: makeBuildingMat('shopfront'),
        mat_roof_slate: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(slateC, true, 1.5, 1.5),
            bumpMap: makeScaledCanvasTexture(slateB, false, 1.5, 1.5),
            bumpScale: 0.09,
            vertexColors: true,
            roughness: 0.58,
            metalness: 0.24
        }),
        mat_roof_tile: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(tileC, true, 1.5, 1.5),
            bumpMap: makeScaledCanvasTexture(tileB, false, 1.5, 1.5),
            bumpScale: 0.11,
            vertexColors: true,
            roughness: 0.80,
            metalness: 0.04
        }),
        mat_roof_zinc: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(zincC, true, 2, 2),
            bumpMap: makeScaledCanvasTexture(zincB, false, 2, 2),
            bumpScale: 0.08,
            vertexColors: true,
            roughness: 0.44,
            metalness: 0.56
        }),
        mat_roof_flat: new THREE.MeshStandardMaterial({ color: '#333b48', vertexColors: true, roughness: 0.88, metalness: 0.12 }),
        mat_road: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(roadC, true, 1, 1),
            vertexColors: true,
            roughness: 0.76,
            metalness: 0.08,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
        }),
        mat_road_cobble: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(roadCobbleC, true, 1, 1),
            bumpMap: makeScaledCanvasTexture(roadCobbleB, false, 1, 1),
            bumpScale: 0.09,
            vertexColors: true,
            roughness: 0.84,
            metalness: 0.06,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
        }),
        mat_curb: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(curbC, true, 1, 2),
            vertexColors: true,
            roughness: 0.84,
            metalness: 0.04
        }),
        mat_tram_bed: (() => {
            const tbC = document.createElement('canvas'); tbC.width = 256; tbC.height = 256;
            const tbB = document.createElement('canvas'); tbB.width = 256; tbB.height = 256;
            const tCtx = tbC.getContext('2d');
            const bCtx = tbB.getContext('2d');
            // Nantes granite-paved / concrete-sleeper dedicated tramway platform
            tCtx.fillStyle = '#474e59'; tCtx.fillRect(0, 0, 256, 256);
            bCtx.fillStyle = 'rgb(125,125,125)'; bCtx.fillRect(0, 0, 256, 256);
            // Outer stone curbs framing the tram corridor
            tCtx.fillStyle = '#8b93a2';
            tCtx.fillRect(0, 0, 14, 256);
            tCtx.fillRect(242, 0, 14, 256);
            bCtx.fillStyle = 'rgb(215,215,215)';
            bCtx.fillRect(0, 0, 14, 256);
            bCtx.fillRect(242, 0, 14, 256);
            // Transverse paving / sleeper joints
            for (let y = 0; y < 256; y += 24) {
                tCtx.fillStyle = 'rgba(20, 24, 31, 0.38)';
                tCtx.fillRect(14, y, 228, 3);
                bCtx.fillStyle = 'rgb(75,75,75)';
                bCtx.fillRect(14, y, 228, 3);
            }
            // Subtle dark recessed rail-channel grooves
            tCtx.fillStyle = 'rgba(10, 14, 20, 0.65)';
            [36, 94, 162, 220].forEach(gx => tCtx.fillRect(gx - 4, 0, 8, 256));
            return new THREE.MeshStandardMaterial({
                map: makeScaledCanvasTexture(tbC, true, 1, 1),
                bumpMap: makeScaledCanvasTexture(tbB, false, 1, 1),
                bumpScale: 0.06,
                vertexColors: true,
                roughness: 0.85,
                metalness: 0.06,
                polygonOffset: true,
                polygonOffsetFactor: -3,
                polygonOffsetUnits: -3
            });
        })(),
        mat_tram: new THREE.MeshStandardMaterial({
            color: '#f1f5f9',
            vertexColors: true,
            roughness: 0.18,
            metalness: 0.94,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4
        }),
        mat_water: _waterMat,
        mat_park: new THREE.MeshStandardMaterial({
            map: makeScaledCanvasTexture(parkC, true, 3.6, 3.6),
            bumpMap: makeScaledCanvasTexture(parkB, false, 3.6, 3.6),
            bumpScale: 0.05,
            vertexColors: true,
            roughness: 0.90,
            metalness: 0.02,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1
        })
    };
    return _matLibrary;
}

function getCobblestoneTextures() {
    const S = 512;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const b = document.createElement('canvas'); b.width = S; b.height = S;
    const ctx = c.getContext('2d');
    const bCtx = b.getContext('2d');

    // Authentic fine Nantes pedestrian granite sidewalk slabs (~0.38m real slab scale via 920x920 repeat)
    ctx.fillStyle = '#757c87'; ctx.fillRect(0, 0, S, S);
    bCtx.fillStyle = 'rgb(95,95,95)'; bCtx.fillRect(0, 0, S, S);

    const slabH = 64, slabW = 64;
    let rN = 0;
    for (let y = 0; y < S; y += slabH) {
        const off = (rN % 2) * (slabW / 2);
        for (let x = -slabW; x < S + slabW; x += slabW) {
            const v = (((rN * 19 + Math.floor(x / slabW) * 31) % 19) - 9) * 1.6;
            const g = Math.max(134, Math.min(184, Math.round(160 + v)));
            ctx.fillStyle = `rgb(${g}, ${g - 1}, ${g - 4})`;
            ctx.fillRect(x + off + 2, y + 2, slabW - 4, slabH - 4);
            bCtx.fillStyle = 'rgb(205,205,205)';
            bCtx.fillRect(x + off + 2, y + 2, slabW - 4, slabH - 4);
        }
        rN++;
    }
    for (let i = 0; i < 900; i++) {
        ctx.fillStyle = (i % 3 === 0) ? 'rgba(255,255,255,0.04)' : 'rgba(24,28,36,0.06)';
        ctx.fillRect((i * 97) % S, (i * 151) % S, 6, 4);
    }
    return {
        map: makeScaledCanvasTexture(c, true, 920, 920),
        bumpMap: makeScaledCanvasTexture(b, false, 920, 920)
    };
}

function getBarkTextures() {
    if (_barkPair) return _barkPair;
    const W = 256, H = 512;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const b = document.createElement('canvas'); b.width = W; b.height = H;
    const ctx = c.getContext('2d');
    const bCtx = b.getContext('2d');
    ctx.fillStyle = '#4f4338'; ctx.fillRect(0, 0, W, H);
    bCtx.fillStyle = 'rgb(140,140,140)'; bCtx.fillRect(0, 0, W, H);

    for (let i = 0; i < 520; i++) {
        const hx = Math.abs(Math.sin(i * 12.9898 + 0.7) * 43758.5453) % 1;
        const hy = Math.abs(Math.sin(i * 78.233 + 1.9) * 43758.5453) % 1;
        const x = hx * W, y = hy * H, w = 3 + (i % 7), h = 24 + (i % 44);
        const dark = (i % 3 === 0);
        ctx.fillStyle = dark ? '#342b23' : ((i % 5 === 0) ? '#685b4c' : '#584b3e');
        ctx.fillRect(x, y, w, h);
        bCtx.fillStyle = dark ? 'rgb(55,55,55)' : 'rgb(205,205,205)';
        bCtx.fillRect(x, y, w, h);
    }
    _barkPair = {
        map: makeScaledCanvasTexture(c, true, 1, 3),
        bumpMap: makeScaledCanvasTexture(b, false, 1, 3)
    };
    return _barkPair;
}

function getPlaneBarkTextures() {
    if (_planeBarkPair) return _planeBarkPair;
    const W = 256, H = 512;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const b = document.createElement('canvas'); b.width = W; b.height = H;
    const ctx = c.getContext('2d');
    const bCtx = b.getContext('2d');
    // Authentic Nantes Platanus mottled exfoliating bark (soft subtle taupe/olive/cream flakes, no camouflage contrast)
    ctx.fillStyle = '#7e7769'; ctx.fillRect(0, 0, W, H);
    bCtx.fillStyle = 'rgb(142,142,142)'; bCtx.fillRect(0, 0, W, H);
    const plates = ['#968f7f', '#898172', '#706a5c', '#a29b8a', '#7c7666'];
    for (let i = 0; i < 420; i++) {
        const hx = Math.abs(Math.sin(i * 19.31 + 2.1) * 43758.5453) % 1;
        const hy = Math.abs(Math.sin(i * 43.17 + 0.5) * 43758.5453) % 1;
        const rx = 4 + (i % 10), ry = 10 + (i % 20);
        ctx.fillStyle = plates[i % plates.length];
        ctx.beginPath();
        ctx.ellipse(hx * W, hy * H, rx, ry, (i % 5) * 0.16, 0, Math.PI * 2);
        ctx.fill();
        bCtx.fillStyle = (i % 3 === 0) ? 'rgb(112,112,112)' : 'rgb(168,168,168)';
        bCtx.beginPath();
        bCtx.ellipse(hx * W, hy * H, rx, ry, 0, 0, Math.PI * 2);
        bCtx.fill();
    }
    ctx.strokeStyle = 'rgba(48, 42, 34, 0.18)';
    ctx.lineWidth = 1.5;
    for (let x = 8; x < W; x += 14) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + ((x % 28) ? 3 : -3), H); ctx.stroke();
    }
    _planeBarkPair = {
        map: makeScaledCanvasTexture(c, true, 1, 3),
        bumpMap: makeScaledCanvasTexture(b, false, 1, 3)
    };
    return _planeBarkPair;
}

function createFoliageCardTexture() {
    if (_foliageCardTex) return _foliageCardTex;
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);

    ctx.strokeStyle = '#3b2e22';
    ctx.lineCap = 'round';
    [
        [256, 468, 256, 90, 6], [256, 370, 125, 200, 4.5], [256, 355, 390, 195, 4.5],
        [256, 260, 145, 115, 3.5], [256, 250, 365, 118, 3.5], [256, 400, 95, 310, 3.5],
        [256, 395, 415, 305, 3.5], [175, 250, 82, 165, 2.5], [335, 245, 430, 160, 2.5]
    ].forEach(([x0, y0, x1, y1, lw]) => {
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 14, x1, y1);
        ctx.stroke();
    });

    // Lobed, irregular silhouette (580 leaves) — no circular perimeter
    const shades = ['#1a3015', '#24401d', '#2e4e24', '#395d2c', '#456d34', '#547d3f', '#658f49', '#779e55'];
    const totalLeaves = 580;
    for (let i = 0; i < totalLeaves; i++) {
        const ang = i * 2.39996;
        const t = i / totalLeaves;
        const lobeMod = 0.72 + 0.34 * Math.sin(ang * 5.0 + 0.6) + 0.16 * Math.cos(ang * 3.0 - 0.8);
        const rad = (14 + Math.sqrt(t) * 172) * lobeMod;
        const jitter = ((Math.sin(i * 17.3) * 0.5 + 0.5) - 0.5) * 34;
        const lx = 256 + Math.cos(ang) * (rad + jitter);
        const ly = 248 + Math.sin(ang) * (rad + jitter) * 0.88;
        if (lx < 16 || lx > 496 || ly < 16 || ly > 496) continue;
        const lLen = 15 + (i % 5) * 3.4;
        const lWid = lLen * 0.54;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang + ((i % 9) - 4) * 0.36);
        const shadeIdx = Math.min(shades.length - 1, Math.floor((t * 0.55 + (1 - ly / 512) * 0.45) * shades.length));
        ctx.fillStyle = shades[Math.max(0, shadeIdx)];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(lWid, lLen * 0.32, lWid * 0.72, lLen * 0.82, 0, lLen);
        ctx.bezierCurveTo(-lWid * 0.72, lLen * 0.82, -lWid, lLen * 0.32, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    _foliageCardTex = tex;
    return tex;
}

function createMagnoliaCardTexture() {
    if (_magnoliaCardTex) return _magnoliaCardTex;
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    const leafShades = ['#1a3822', '#22472b', '#2c5636', '#386641', '#46784e'];
    for (let i = 0; i < 460; i++) {
        const ang = i * 2.39996;
        const t = i / 460;
        const lobeMod = 0.74 + 0.30 * Math.sin(ang * 4.0 + 1.1) + 0.14 * Math.cos(ang * 3.0);
        const rad = (16 + Math.sqrt(t) * 168) * lobeMod;
        const lx = 256 + Math.cos(ang) * rad;
        const ly = 252 + Math.sin(ang) * rad * 0.88;
        if (lx < 16 || lx > 496 || ly < 16 || ly > 496) continue;
        const lLen = 17 + (i % 4) * 3.8;
        const lWid = lLen * 0.50;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang + ((i % 7) - 3) * 0.32);
        ctx.fillStyle = leafShades[Math.min(leafShades.length - 1, Math.floor((t * 0.6 + (1 - ly / 512) * 0.4) * leafShades.length))];
        ctx.beginPath();
        ctx.ellipse(0, lLen * 0.5, lWid * 0.55, lLen * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    for (let i = 0; i < 24; i++) {
        const ang = i * 2.39996 + 0.5;
        const rad = 40 + (i / 24) * 135;
        const bx = 256 + Math.cos(ang) * rad;
        const by = 240 + Math.sin(ang) * rad * 0.85;
        ctx.fillStyle = (i % 3 === 0) ? '#f7dce7' : '#fff8f2';
        for (let p = 0; p < 5; p++) {
            const pa = (p / 5) * Math.PI * 2;
            ctx.beginPath();
            ctx.ellipse(bx + Math.cos(pa) * 5, by + Math.sin(pa) * 5, 6.5, 3.8, pa, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(bx, by, 3, 0, Math.PI * 2);
        ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    _magnoliaCardTex = tex;
    return tex;
}

function buildCrossedFoliageGeo(size) {
    // Merge 3 non-coplanar quads (0 deg, 90 deg, +35 deg tilted canopy plane) so foliage never looks like a flat disc
    const base = new THREE.PlaneGeometry(size, size);
    const rotMats = [
        new THREE.Matrix4().makeRotationY(0),
        new THREE.Matrix4().makeRotationY(Math.PI * 0.5),
        new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().makeRotationY(Math.PI * 0.25), new THREE.Matrix4().makeRotationX(0.62))
    ];
    const posArr = [], normArr = [], uvArr = [], idxArr = [];
    let vOff = 0;
    const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const m of rotMats) {
        nm.getNormalMatrix(m);
        const pAttr = base.attributes.position, nAttr = base.attributes.normal, uAttr = base.attributes.uv;
        for (let i = 0; i < pAttr.count; i++) {
            p.fromBufferAttribute(pAttr, i).applyMatrix4(m);
            n.fromBufferAttribute(nAttr, i).applyMatrix3(nm).normalize();
            posArr.push(p.x, p.y, p.z);
            normArr.push(n.x, n.y, n.z);
            uvArr.push(uAttr.getX(i), uAttr.getY(i));
        }
        const iAttr = base.index;
        for (let i = 0; i < iAttr.count; i++) idxArr.push(iAttr.getX(i) + vOff);
        vOff += pAttr.count;
    }
    base.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    g.setIndex(idxArr);
    return g;
}

function createTreeGrateTexture() {
    const S = 256;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2b241d'; ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#1e242c';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, S - 10, S - 10);
    for (let r = 36; r <= 116; r += 26) {
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(128, 128, r, 0, Math.PI * 2); ctx.stroke();
    }
    for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(ang) * 32, 128 + Math.sin(ang) * 32);
        ctx.lineTo(128 + Math.cos(ang) * 124, 128 + Math.sin(ang) * 124);
        ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function createMorrisPosterTexture() {
    if (_morrisPosterTex) return _morrisPosterTex;
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fef3c7'; ctx.fillRect(0, 0, 512, 512);
    const posters = [
        { bg: '#991b1b', ac: '#fde047', t1: 'OPÉRA', t2: 'BASSLIN' },
        { bg: '#1e3a8a', ac: '#38bdf8', t1: 'LE LIEU', t2: 'SONIQUE' },
        { bg: '#065f46', ac: '#a7f3d0', t1: 'BOUNCE CITY', t2: 'OPEN WORLD' },
        { bg: '#6d28d9', ac: '#f472b6', t1: 'STÉRÉONOX', t2: 'BOUNCE LIVE' }
    ];
    posters.forEach((p, idx) => {
        const px = idx * 128;
        ctx.fillStyle = '#064e3b'; ctx.fillRect(px, 0, 128, 512);
        ctx.fillStyle = p.bg; ctx.fillRect(px + 8, 18, 112, 476);
        ctx.fillStyle = p.ac; ctx.fillRect(px + 18, 54, 92, 160);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 17px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(p.t1, px + 64, 280);
        ctx.font = '900 18px sans-serif';
        ctx.fillText(p.t2, px + 64, 315);
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(px + 24, 355, 80, 5);
        ctx.fillRect(px + 28, 372, 72, 4);
    });
    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    _morrisPosterTex = tex;
    return tex;
}

function paintDynamicBillboard(canvas, tex, topTag, mainText, accentHex) {
    if (!canvas || !tex) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#07090f';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.fillStyle = accentHex;
    ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(topTag, W / 2, 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 38px Outfit, sans-serif';
    ctx.fillText(String(mainText || '').toUpperCase().slice(0, 22), W / 2, 92);
    tex.needsUpdate = true;
}

export function refreshCityDynamicSigns() {
    if (!_cityBuilt) return;
    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : {};
    const labelName = (st.labelName && String(st.labelName).trim()) ? st.labelName : '42E RECORDS';
    const rivalName = (st.rivalState && st.rivalState.name) ? st.rivalState.name : 'KROWN // 808';
    paintDynamicBillboard(_labelSignCanvas, _labelSignTex, 'LABEL HQ · TOUR 44', labelName, '#fbbf24');
    paintDynamicBillboard(_rivalSignCanvas, _rivalSignTex, 'QG RIVAL · QUAI DE LA BASSE', rivalName, '#fb7185');
    if (typeof window._refreshCityBillboards === 'function') {
        window._refreshCityBillboards();
    }
}

function buildMntTerrainMesh(root) {
    if (!_manifest || !_manifest.mnt) return;
    const { n, heightsDm } = _manifest.mnt;
    const geo = new THREE.PlaneGeometry(2800, 2800, n - 1, n - 1);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const lowCol = new THREE.Color('#787e88');
    const midCol = new THREE.Color('#8c919b');
    const highCol = new THREE.Color('#9da1aa');

    for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const ix = Math.max(0, Math.min(n - 1, Math.round((vx + 1400) / 50)));
        const iz = Math.max(0, Math.min(n - 1, Math.round((vz + 1400) / 50)));
        let h = (heightsDm[iz * n + ix] * 0.1) - 0.24;
        const nearWater = isRawWaterBit(vx, vz) || (h < 0.15 && (
            isRawWaterBit(vx + 10, vz) || isRawWaterBit(vx - 10, vz) ||
            isRawWaterBit(vx, vz + 10) || isRawWaterBit(vx, vz - 10)
        ));
        if (nearWater) h = Math.min(h, -1.4);
        pos.setY(i, h);

        const c = h < 1.2 ? lowCol : (h < 6.0 ? midCol : highCol);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const cobble = getCobblestoneTextures();
    _terrainMat = new THREE.MeshStandardMaterial({
        map: cobble.map,
        bumpMap: cobble.bumpMap,
        bumpScale: 0.08,
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.05
    });
    setupMaterialForCsm(_terrainMat);
    const terrainMesh = new THREE.Mesh(geo, _terrainMat);
    terrainMesh.receiveShadow = true;
    root.add(terrainMesh);

    // Seamless outer horizon skirt blending map perimeter smoothly into distance fog
    const skirtGeo = new THREE.RingGeometry(1385, 2700, 48);
    skirtGeo.rotateX(-Math.PI / 2);
    const horizonSkirt = new THREE.Mesh(
        skirtGeo,
        new THREE.MeshStandardMaterial({ color: '#161e2b', roughness: 0.96, metalness: 0.02 })
    );
    horizonSkirt.position.y = -0.35;
    root.add(horizonSkirt);

    // Subtle Ligne Verte du Voyage a Nantes trail linking Tour LU -> Chateau -> Bouffay -> Tour Bretagne -> Stereolux
    const greenTrailWgs = [
        [-1.5458, 47.2156], [-1.5496, 47.2162], [-1.5535, 47.2148],
        [-1.5582, 47.2144], [-1.5581, 47.2173], [-1.5636, 47.2094], [-1.5634, 47.2054]
    ];
    const greenMat = new THREE.MeshBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.72, side: THREE.DoubleSide });
    for (let i = 0; i < greenTrailWgs.length - 1; i++) {
        const a = wgs84ToLocal(greenTrailWgs[i][0], greenTrailWgs[i][1]);
        const b = wgs84ToLocal(greenTrailWgs[i + 1][0], greenTrailWgs[i + 1][1]);
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const gy = getCityGroundHeight(mx, mz) + 0.14;
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.45, segLen), greenMat);
        strip.rotation.order = 'YXZ';
        strip.rotation.x = -Math.PI / 2;
        strip.rotation.z = -Math.atan2(b.x - a.x, b.z - a.z);
        strip.position.set(mx, gy, mz);
        root.add(strip);
    }
}

function buildOsmPropsInstances(root) {
    if (!_manifest || !_manifest.props) return;
    const {
        trees = [],
        lamps = [],
        tramStops = [],
        tramCatenary = [],
        benches = [],
        bicloo = [],
        morris = [],
        streetSigns = [],
        crosswalks = [],
        bollards = [],
        trashBins = [],
        trafficLights = [],
        manholes = [],
        puddles = [],
        plazas = []
    } = _manifest.props;

    const dummy = new THREE.Object3D();
    const darkIronMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.35 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#855836', roughness: 0.75 });
    setupMaterialForCsm(darkIronMat);
    setupMaterialForCsm(woodMat);

    // 1. Enrich urban tree alignments (Cours 50-Otages, Feydeau, Quai de la Fosse, Commerce, Chateau, Jardin des Plantes)
    const rawTrees = Array.isArray(trees) ? trees.map(t => [...t]) : [];
    const tileCollidersAll = [];
    if (Array.isArray(_manifest.tiles)) {
        for (const tm of _manifest.tiles) {
            if (Array.isArray(tm.colliders)) {
                for (let ci = 0; ci < tm.colliders.length; ci++) tileCollidersAll.push(tm.colliders[ci]);
            }
        }
    }
    const occupiedTreeCells = new Map();
    const regTreeCell = (tx, tz) => {
        const k = `${Math.floor(tx / 8)},${Math.floor(tz / 8)}`;
        if (!occupiedTreeCells.has(k)) occupiedTreeCells.set(k, []);
        occupiedTreeCells.get(k).push([tx, tz]);
    };
    rawTrees.forEach(t => regTreeCell(t[0], t[1]));
    const isClearStaticTree = (tx, tz) => {
        if (Math.abs(tx) > 1340 || Math.abs(tz) > 1340) return false;
        if (isPointInWater(tx, tz) || sampleNantesMnt(tx, tz) < 0.25) return false;
        for (let ci = 0; ci < tileCollidersAll.length; ci++) {
            const c = tileCollidersAll[ci];
            if (tx >= c.minX - 3.6 && tx <= c.maxX + 3.6 && tz >= c.minZ - 3.6 && tz <= c.maxZ + 3.6) return false;
        }
        const gx = Math.floor(tx / 8), gz = Math.floor(tz / 8);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const arr = occupiedTreeCells.get(`${gx + dx},${gz + dz}`);
                if (!arr) continue;
                for (let k = 0; k < arr.length; k++) {
                    if (Math.hypot(arr[k][0] - tx, arr[k][1] - tz) < 7.5) return false;
                }
            }
        }
        return true;
    };
    const pushExtraTrees = (pts, spIdx, hScale) => {
        for (const [tx, tz] of pts) {
            if (rawTrees.length >= 2450) break;
            if (isClearStaticTree(tx, tz)) {
                rawTrees.push([tx, tz, spIdx, hScale]);
                regTreeCell(tx, tz);
            }
        }
    };
    // Cours des 50-Otages & Tour Bretagne boulevards (Platanus / Tilia)
    const c50 = [];
    for (let z = -560; z <= -340; z += 18) {
        c50.push([78, z], [108, z]);
    }
    pushExtraTrees(c50, 0, 1.15);
    // Square Feydeau & Cours Franklin Roosevelt (Magnolia & Tilia)
    const feyTrees = [];
    for (let x = 135; x <= 305; x += 18) {
        feyTrees.push([x, 14], [x, 48]);
    }
    pushExtraTrees(feyTrees, 2, 0.92);
    // Quai de la Fosse alignment (Platanus)
    const qfTrees = [];
    for (let x = -540; x <= -240; x += 20) qfTrees.push([x, 282]);
    pushExtraTrees(qfTrees, 0, 1.18);
    // Esplanade Chateau / Miroir d'Eau / Place du Commerce perimeter / Bouffay edge
    const plazaPerimeter = [];
    for (let z = -390; z <= -305; z += 18) plazaPerimeter.push([524, z], [592, z]);
    for (let z = -88; z <= -24; z += 16) plazaPerimeter.push([-38, z], [12, z]);
    plazaPerimeter.push([316, -196], [316, -216], [356, -196], [356, -216]);
    pushExtraTrees(plazaPerimeter, 1, 1.05);
    // Jardin des Plantes lush groves (Magnolia + Oaks + Planes)
    const jdpPts = [];
    for (let x = 1105; x <= 1255; x += 16) {
        for (let z = -755; z <= -625; z += 16) {
            if (Math.hypot(x - 1165, z + 690) < 16) continue; // Keep central pond open
            jdpPts.push([x + ((z % 7) - 3), z + ((x % 7) - 3)]);
        }
    }
    pushExtraTrees(jdpPts, 2, 1.12);

    // 1b. Realistic Proportional Nantes Trees (10-18m Architectural Scale + 5 Limbs + Stratified Foliage)
    if (rawTrees.length > 0) {
        const barkPair = getPlaneBarkTextures();
        const barkMat = new THREE.MeshStandardMaterial({
            map: barkPair.map,
            bumpMap: barkPair.bumpMap,
            bumpScale: 0.14,
            roughness: 0.92,
            metalness: 0.0
        });
        setupMaterialForCsm(barkMat);
        const grateMat = new THREE.MeshStandardMaterial({
            map: createTreeGrateTexture(),
            roughness: 0.72,
            metalness: 0.45
        });
        setupMaterialForCsm(grateMat);
        const grateInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.75, 0.24, 1.75), grateMat, rawTrees.length);
        const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 5.4, 8);
        trunkGeo.translate(0, 2.7, 0);
        const trunkInst = new THREE.InstancedMesh(trunkGeo, barkMat, rawTrees.length);

        const limbGeo = new THREE.CylinderGeometry(0.06, 0.16, 3.2, 6);
        limbGeo.translate(0, 1.6, 0);
        const limbInst = new THREE.InstancedMesh(limbGeo, barkMat, rawTrees.length * 5);

        const regularTrees = [];
        const magnoliaTrees = [];
        rawTrees.forEach((tr, i) => {
            if (Number(tr[2]) === 2) magnoliaTrees.push({ tr, i });
            else regularTrees.push({ tr, i });
        });

        const makeLeafShaderHook = (mat) => {
            mat.onBeforeCompile = (shader) => {
                shader.uniforms.uTime = _foliageUniforms.uTime;
                shader.uniforms.uWindStrength = _foliageUniforms.uWindStrength;
                shader.vertexShader = 'uniform float uTime;\nuniform float uWindStrength;\n' + shader.vertexShader;
                shader.vertexShader = shader.vertexShader.replace(
                    '#include <begin_vertex>',
                    `#include <begin_vertex>
                    vec3 instOrigin = vec3(0.0);
                    #ifdef USE_INSTANCING
                        instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
                    #endif
                    float swayPhase = instOrigin.x * 0.27 + instOrigin.z * 0.31 + uTime * 1.65;
                    float swayAmt = (0.05 + max(0.0, uv.y - 0.15) * 0.11) * uWindStrength;
                    transformed.x += sin(swayPhase) * swayAmt;
                    transformed.z += cos(swayPhase * 0.83) * swayAmt * 0.65;`
                );
            };
            setupMaterialForCsm(mat);
        };

        const leafMat = new THREE.MeshStandardMaterial({
            map: createFoliageCardTexture(),
            alphaTest: 0.42,
            side: THREE.DoubleSide,
            roughness: 0.86,
            metalness: 0.0,
            color: '#ffffff'
        });
        makeLeafShaderHook(leafMat);

        const magLeafMat = new THREE.MeshStandardMaterial({
            map: createMagnoliaCardTexture(),
            alphaTest: 0.42,
            side: THREE.DoubleSide,
            roughness: 0.72,
            metalness: 0.02,
            color: '#ffffff'
        });
        makeLeafShaderHook(magLeafMat);

        const cardsPerTree = 10;
        const leafInst = regularTrees.length > 0
            ? new THREE.InstancedMesh(buildCrossedFoliageGeo(3.6), leafMat, regularTrees.length * cardsPerTree)
            : null;
        const magInst = magnoliaTrees.length > 0
            ? new THREE.InstancedMesh(buildCrossedFoliageGeo(3.0), magLeafMat, magnoliaTrees.length * cardsPerTree)
            : null;

        const limbDummy = new THREE.Object3D(); limbDummy.rotation.order = 'YXZ';
        const cardDummy = new THREE.Object3D(); cardDummy.rotation.order = 'YXZ';
        const speciesPalettes = [
            // 0: Platanus (12-18m plane tree: shaded core -> olive-sage -> warm sun top)
            [new THREE.Color('#394f2d'), new THREE.Color('#6a8b4d'), new THREE.Color('#9ec274')],
            // 1: Tilia (10-15m lush lime-green)
            [new THREE.Color('#365728'), new THREE.Color('#689b44'), new THREE.Color('#9ecc68')],
            // 2: Magnolia (7-11m deep glossy foliage preserving white blossom colors)
            [new THREE.Color('#738275'), new THREE.Color('#b8c4b8'), new THREE.Color('#ffffff')],
            // 3: Quercus (12-17m Atlantic forest oak)
            [new THREE.Color('#2b4527'), new THREE.Color('#4f733f'), new THREE.Color('#789d5b')]
        ];

        let regCursor = 0;
        let magCursor = 0;
        rawTrees.forEach((tr, i) => {
            const tx = tr[0], tz = tr[1];
            const spIdx = Math.max(0, Math.min(3, Number(tr[2]) || 0));
            const hSc = Number(tr[3]) || 1.0;
            const gy = sampleNantesMnt(tx, tz) - 0.15;
            const speciesHeightBias = spIdx === 0 ? 1.24 : (spIdx === 3 ? 1.16 : (spIdx === 1 ? 1.05 : 0.84));
            const sc = (0.90 + ((i * 37) % 10) * 0.022) * hSc * speciesHeightBias;
            const yaw = i * 1.15;
            const crownSpread = spIdx === 0 ? 1.22 : (spIdx === 2 ? 0.94 : 1.06);
            const pal = speciesPalettes[spIdx];

            // Omit iron tree grates inside grassy parks; ground grates deeply (-0.23m) so none ever float on slopes
            const inParkLawn = (tx > 940 && tz < -500) || (tx >= 120 && tx <= 320 && tz >= 5 && tz <= 65) || (tz > 580 && tx < -440);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(inParkLawn ? 0.001 : 1, inParkLawn ? 0.001 : 1, inParkLawn ? 0.001 : 1);
            dummy.position.set(tx, sampleNantesMnt(tx, tz) - 0.11, tz);
            dummy.updateMatrix();
            grateInst.setMatrixAt(i, dummy.matrix);

            // Trunk embedded deep (-0.30m) so slopes never leave floating roots
            dummy.position.set(tx, gy - 0.25, tz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(sc, sc, sc);
            dummy.updateMatrix();
            trunkInst.setMatrixAt(i, dummy.matrix);

            for (let b = 0; b < 5; b++) {
                limbDummy.position.set(tx, gy + 4.0 * sc, tz);
                limbDummy.rotation.set(0.56 + (b % 2) * 0.16, yaw + b * (Math.PI * 2 / 5), 0);
                limbDummy.scale.set(sc, sc, sc);
                limbDummy.updateMatrix();
                limbInst.setMatrixAt(i * 5 + b, limbDummy.matrix);
            }

            const targetInst = (spIdx === 2) ? magInst : leafInst;
            const baseIdx = (spIdx === 2) ? (magCursor++ * cardsPerTree) : (regCursor++ * cardsPerTree);
            for (let cIdx = 0; cIdx < cardsPerTree; cIdx++) {
                const isInner = cIdx < 3;
                const ang = yaw + cIdx * 2.39996;
                const layerT = cIdx / (cardsPerTree - 1);
                const r = (isInner ? 0.55 : (1.15 + (cIdx % 3) * 0.55)) * sc * crownSpread;
                const hOff = (5.0 + layerT * 4.5) * sc;
                cardDummy.position.set(tx + Math.cos(ang) * r, gy + hOff, tz + Math.sin(ang) * r);
                cardDummy.rotation.set(((cIdx % 3) - 1) * 0.22, ang, ((cIdx % 5) - 2) * 0.12);
                const cs = (0.90 + ((cIdx + i) % 4) * 0.12) * sc;
                cardDummy.scale.set(cs, cs, cs);
                cardDummy.updateMatrix();
                const outIdx = baseIdx + cIdx;
                targetInst.setMatrixAt(outIdx, cardDummy.matrix);
                targetInst.setColorAt(outIdx, isInner ? pal[0] : (layerT > 0.62 ? pal[2] : pal[1]));
            }
        });
        [grateInst, trunkInst, limbInst, leafInst, magInst].forEach(inst => {
            if (!inst) return;
            inst.castShadow = inst !== grateInst;
            inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true;
            if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
            root.add(inst);
        });
    }

    // 2. Authentic Dual-Style Nantes Streetlamps (Heritage Lanterns in Historic Center vs Sleek Masts on Boulevards)
    if (lamps.length > 0) {
        const historicLamps = [];
        const modernLamps = [];
        lamps.forEach((pt, i) => {
            if (pt[0] >= -460 && pt[0] <= 680 && pt[1] >= -660 && pt[1] <= 140) historicLamps.push({ pt, i });
            else modernLamps.push({ pt, i });
        });
        const bulbColorMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
        const glassLanternMat = new THREE.MeshBasicMaterial({ color: '#fde68a' });
        const modernGreyMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.72, roughness: 0.34 });
        setupMaterialForCsm(modernGreyMat);

        if (historicLamps.length > 0) {
            const hBase = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.22, 0.9, 8), darkIronMat, historicLamps.length);
            const hShaft = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.11, 4.3, 8), darkIronMat, historicLamps.length);
            const hArm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.08, 0.85), darkIronMat, historicLamps.length);
            const hGlass = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.16, 0.52, 6), glassLanternMat, historicLamps.length);
            const hCap = new THREE.InstancedMesh(new THREE.ConeGeometry(0.28, 0.26, 6), darkIronMat, historicLamps.length);
            historicLamps.forEach(({ pt: [lx, lz], i }, idx) => {
                const gy = sampleNantesMnt(lx, lz) - 0.05;
                const yaw = (i * 0.9) % (Math.PI * 2);
                const dx = Math.sin(yaw), dz = Math.cos(yaw);
                dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1);
                dummy.position.set(lx, gy + 0.45, lz); dummy.updateMatrix(); hBase.setMatrixAt(idx, dummy.matrix);
                dummy.position.set(lx, gy + 2.75, lz); dummy.updateMatrix(); hShaft.setMatrixAt(idx, dummy.matrix);
                dummy.position.set(lx + dx * 0.35, gy + 4.82, lz + dz * 0.35); dummy.updateMatrix(); hArm.setMatrixAt(idx, dummy.matrix);
                dummy.position.set(lx + dx * 0.78, gy + 4.55, lz + dz * 0.78); dummy.updateMatrix(); hGlass.setMatrixAt(idx, dummy.matrix);
                dummy.position.set(lx + dx * 0.78, gy + 4.92, lz + dz * 0.78); dummy.updateMatrix(); hCap.setMatrixAt(idx, dummy.matrix);
            });
            [hBase, hShaft, hArm, hGlass, hCap].forEach(inst => { inst.castShadow = inst !== hGlass; inst.instanceMatrix.needsUpdate = true; root.add(inst); });
        }
        if (modernLamps.length > 0) {
            const mPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.13, 6.2, 8), modernGreyMat, modernLamps.length);
            const mArm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.10, 0.09, 1.5), modernGreyMat, modernLamps.length);
            const mHead = new THREE.InstancedMesh(new THREE.BoxGeometry(0.40, 0.10, 0.56), bulbColorMat, modernLamps.length);
            modernLamps.forEach(({ pt: [lx, lz], i }, idx) => {
                const gy = sampleNantesMnt(lx, lz) - 0.05;
                const yaw = (i * 0.9) % (Math.PI * 2);
                const dx = Math.sin(yaw), dz = Math.cos(yaw);
                dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1);
                dummy.position.set(lx, gy + 3.1, lz); dummy.updateMatrix(); mPole.setMatrixAt(idx, dummy.matrix);
                dummy.rotation.set(-0.18, yaw, 0);
                dummy.position.set(lx + dx * 0.65, gy + 6.18, lz + dz * 0.65); dummy.updateMatrix(); mArm.setMatrixAt(idx, dummy.matrix);
                dummy.rotation.set(0, yaw, 0);
                dummy.position.set(lx + dx * 1.32, gy + 6.28, lz + dz * 1.32); dummy.updateMatrix(); mHead.setMatrixAt(idx, dummy.matrix);
            });
            [mPole, mArm, mHead].forEach(inst => { inst.castShadow = inst !== mHead; inst.instanceMatrix.needsUpdate = true; root.add(inst); });
        }

        const coneC = document.createElement('canvas'); coneC.width = 128; coneC.height = 128;
        const cGradCtx = coneC.getContext('2d');
        const cGrad = cGradCtx.createLinearGradient(0, 0, 0, 128);
        cGrad.addColorStop(0.0, 'rgba(255, 214, 140, 0.85)');
        cGrad.addColorStop(0.35, 'rgba(255, 195, 105, 0.36)');
        cGrad.addColorStop(0.85, 'rgba(255, 165, 70, 0.04)');
        cGrad.addColorStop(1.0, 'rgba(255, 150, 50, 0.0)');
        cGradCtx.fillStyle = cGrad;
        cGradCtx.fillRect(0, 0, 128, 128);
        const coneTex = new THREE.CanvasTexture(coneC);
        if ('colorSpace' in coneTex && THREE.SRGBColorSpace) coneTex.colorSpace = THREE.SRGBColorSpace;

        _lampConeMat = new THREE.MeshBasicMaterial({
            map: coneTex,
            color: '#ffd690',
            transparent: true,
            opacity: 0.09,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        const coneInst = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 5.2, 12, 1, true), _lampConeMat, lamps.length);

        const haloC = document.createElement('canvas');
        haloC.width = 128; haloC.height = 128;
        const hCtx = haloC.getContext('2d');
        const hGrad = hCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
        hGrad.addColorStop(0, 'rgba(255, 196, 105, 0.95)');
        hGrad.addColorStop(0.45, 'rgba(255, 170, 70, 0.35)');
        hGrad.addColorStop(1, 'rgba(255, 140, 40, 0)');
        hCtx.fillStyle = hGrad;
        hCtx.fillRect(0, 0, 128, 128);
        const haloTex = new THREE.CanvasTexture(haloC);
        if ('colorSpace' in haloTex && THREE.SRGBColorSpace) haloTex.colorSpace = THREE.SRGBColorSpace;

        _lampHaloMat = new THREE.MeshBasicMaterial({
            map: haloTex,
            color: '#ffffff',
            transparent: true,
            opacity: 0.44,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        const haloInst = new THREE.InstancedMesh(new THREE.CircleGeometry(4.2, 14), _lampHaloMat, lamps.length);

        lamps.forEach(([lx, lz], i) => {
            const gy = sampleNantesMnt(lx, lz) + 0.08;
            const yaw = (i * 0.9) % (Math.PI * 2);
            const dx = Math.sin(yaw), dz = Math.cos(yaw);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.position.set(lx + dx * 0.95, gy + 2.6, lz + dz * 0.95); dummy.updateMatrix(); coneInst.setMatrixAt(i, dummy.matrix);

            dummy.position.set(lx + dx * 0.95, gy + 0.12, lz + dz * 0.95);
            dummy.rotation.set(-Math.PI / 2, 0, 0);
            dummy.updateMatrix();
            haloInst.setMatrixAt(i, dummy.matrix);
        });
        [coneInst, haloInst].forEach(inst => {
            inst.instanceMatrix.needsUpdate = true;
            root.add(inst);
        });

        // 6 Pooled real THREE.PointLights dynamically tracking the 6 closest streetlamps
        _streetPointLights.length = 0;
        for (let k = 0; k < 6; k++) {
            const pl = new THREE.PointLight('#ffbd6b', 0, 44, 1.45);
            root.add(pl);
            _streetPointLights.push(pl);
        }
    }

    // 3. Stations Tramway TAN (Quais granit + Abri Naolib vitré profilé + Plan rétro-éclairé + Banc bois)
    if (tramStops.length > 0) {
        const glassMat = new THREE.MeshStandardMaterial({ color: '#bae6fd', transparent: true, opacity: 0.34, roughness: 0.08, metalness: 0.65 });
        const tanGreenMat = new THREE.MeshBasicMaterial({ color: '#10b981' });
        const platformMat = new THREE.MeshStandardMaterial({ color: '#949ca8', roughness: 0.78 });
        const tactileMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.6 });
        const displayMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
        [platformMat, tactileMat].forEach(m => setupMaterialForCsm(m));
        tramStops.forEach(([sx, sz, facingYaw]) => {
            const gy = sampleNantesMnt(sx, sz) + 0.06;
            const st = new THREE.Group();
            st.position.set(sx, gy, sz);
            st.rotation.y = facingYaw;
            const plat = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.34, 2.5), platformMat); plat.position.set(0, 0.16, 0);
            const curb = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.36, 0.14), darkIronMat); curb.position.set(0, 0.17, 1.21);
            const tactile = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.04, 0.22), tactileMat); tactile.position.set(0, 0.34, 1.04);
            const roof = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.09, 2.0), darkIronMat); roof.position.set(-0.4, 2.78, -0.12);
            const tanStrip = new THREE.Mesh(new THREE.BoxGeometry(6.64, 0.16, 0.10), tanGreenMat); tanStrip.position.set(-0.4, 2.78, 0.85);
            const back = new THREE.Mesh(new THREE.BoxGeometry(6.1, 2.25, 0.05), glassMat); back.position.set(-0.4, 1.44, -0.94);
            const sideInfo = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.25, 1.15), darkIronMat); sideInfo.position.set(-3.55, 1.44, -0.35);
            const sideMap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 0.88), displayMat); sideMap.position.set(-3.55, 1.55, -0.35);
            const pM = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.48, 0.08), darkIronMat); pM.position.set(-0.4, 1.44, -0.94);
            const pR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.48, 0.08), darkIronMat); pR.position.set(2.70, 1.44, -0.94);
            const seat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.07, 0.42), woodMat); seat.position.set(-0.4, 0.74, -0.56);
            const totem = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.05, 0.20), darkIronMat); totem.position.set(4.2, 1.68, 0.25);
            const totemTop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.22), tanGreenMat); totemTop.position.set(4.2, 2.95, 0.25);
            const totemDisp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.24), displayMat); totemDisp.position.set(4.2, 2.34, 0.25);
            [plat, curb, tactile, roof, sideInfo, pM, pR, seat, totem].forEach(m => { m.castShadow = true; m.receiveShadow = true; });
            st.add(plat, curb, tactile, roof, tanStrip, back, sideInfo, sideMap, pM, pR, seat, totem, totemTop, totemDisp);
            root.add(st);
        });
    }

    // 3b. Tramway Overhead Catenary Masts & Contact Wires (LAC)
    if (tramCatenary.length > 0) {
        const mastInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.13, 5.7, 6), darkIronMat, tramCatenary.length);
        const armInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.8, 0.09, 0.09), darkIronMat, tramCatenary.length);
        tramCatenary.forEach(([cx, cz, yaw, isDbl], i) => {
            const gy = sampleNantesMnt(cx, cz) + 0.08;
            const armLen = isDbl ? 1.45 : 0.72;
            dummy.scale.set(1, 1, 1);
            dummy.rotation.set(0, yaw, 0);
            dummy.position.set(cx, gy + 2.85, cz);
            dummy.updateMatrix();
            mastInst.setMatrixAt(i, dummy.matrix);

            // Cantilever arm extending inward over the tramway tracks (-local X)
            const inwardX = -Math.cos(yaw) * (isDbl ? 2.75 : 1.35);
            const inwardZ = Math.sin(yaw) * (isDbl ? 2.75 : 1.35);
            dummy.scale.set(armLen, 1, 1);
            dummy.position.set(cx + inwardX, gy + 5.25, cz + inwardZ);
            dummy.updateMatrix();
            armInst.setMatrixAt(i, dummy.matrix);
        });
        [mastInst, armInst].forEach(inst => {
            inst.instanceMatrix.needsUpdate = true;
            root.add(inst);
        });
    }
    if (Array.isArray(_manifest.tramRoutes) && _manifest.tramRoutes.length > 0) {
        const wirePos = [];
        for (const line of _manifest.tramRoutes) {
            if (!line || line.length < 2) continue;
            for (let i = 0; i < line.length - 1; i++) {
                const a = line[i], b = line[i + 1];
                const dx = b[0] - a[0], dz = b[1] - a[1];
                const len = Math.hypot(dx, dz);
                if (len < 0.5 || len > 45) continue;
                const nx = -dz / len, nz = dx / len;
                const yA = getCityGroundHeight(a[0], a[1]) + 5.15;
                const yB = getCityGroundHeight(b[0], b[1]) + 5.15;
                [-1.65, 1.65].forEach(lat => {
                    wirePos.push(a[0] + nx * lat, yA, a[1] + nz * lat, b[0] + nx * lat, yB, b[1] + nz * lat);
                });
            }
        }
        if (wirePos.length > 0) {
            const wireGeo = new THREE.BufferGeometry();
            wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
            _catenaryWireMat = new THREE.LineBasicMaterial({ color: '#303846', transparent: true, opacity: 0.48 });
            const wireLines = new THREE.LineSegments(wireGeo, _catenaryWireMat);
            root.add(wireLines);
        }
    }

    // 4. Bancs Nantais Authentiques (deux fins piètements fonte + 3 lames bois + 2 lames dossier + accoudoirs)
    if (benches.length > 0) {
        const seatInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.92, 0.06, 0.14), woodMat, benches.length * 3);
        const backInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.92, 0.13, 0.05), woodMat, benches.length * 2);
        const legInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.46, 0.50), darkIronMat, benches.length * 2);
        const armInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.05, 0.46), darkIronMat, benches.length * 2);
        benches.forEach(([bx, bz, rot], i) => {
            const gy = sampleNantesMnt(bx, bz) + 0.04;
            const cx = Math.cos(rot), cz = -Math.sin(rot);
            const fx = Math.sin(rot), fz = Math.cos(rot);
            dummy.scale.set(1, 1, 1);
            [-0.14, 0.02, 0.18].forEach((latF, si) => {
                dummy.rotation.set(0, rot, 0);
                dummy.position.set(bx + fx * latF, gy + 0.45, bz + fz * latF);
                dummy.updateMatrix();
                seatInst.setMatrixAt(i * 3 + si, dummy.matrix);
            });
            [0.64, 0.80].forEach((bh, bi) => {
                dummy.rotation.set(-0.14, rot, 0);
                dummy.position.set(bx - fx * 0.23, gy + bh, bz - fz * 0.23);
                dummy.updateMatrix();
                backInst.setMatrixAt(i * 2 + bi, dummy.matrix);
            });
            [-0.82, 0.82].forEach((lx, li) => {
                dummy.rotation.set(0, rot, 0);
                dummy.position.set(bx + cx * lx, gy + 0.23, bz + cz * lx);
                dummy.updateMatrix();
                legInst.setMatrixAt(i * 2 + li, dummy.matrix);
                dummy.position.set(bx + cx * lx, gy + 0.62, bz + cz * lx);
                dummy.updateMatrix();
                armInst.setMatrixAt(i * 2 + li, dummy.matrix);
            });
        });
        [seatInst, backInst, legInst, armInst].forEach(inst => {
            inst.castShadow = true;
            inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true;
            root.add(inst);
        });
    }

    // 5. Stations Bicloo (Tubular Steel Bike-Share Docks + Two-Wheeled Bicycles + Compact Totem)
    if (bicloo.length > 0) {
        const steelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.25 });
        const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.36, metalness: 0.25 });
        const tireMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.78, metalness: 0.1 });
        [steelMat, redMat, tireMat].forEach(m => setupMaterialForCsm(m));

        const railInst = new THREE.InstancedMesh(new THREE.BoxGeometry(5.8, 0.08, 0.18), steelMat, bicloo.length);
        const pylonInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.13, 2.05, 8), darkIronMat, bicloo.length);
        const pylonHeadInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.65, 0.12), redMat, bicloo.length);
        const bikeFrameInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.34, 0.92), redMat, bicloo.length * 4);
        const bikeBarInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), steelMat, bicloo.length * 4);
        const wheelGeo = new THREE.TorusGeometry(0.28, 0.04, 6, 12);
        wheelGeo.rotateY(Math.PI / 2);
        const wheelInst = new THREE.InstancedMesh(wheelGeo, tireMat, bicloo.length * 8);

        bicloo.forEach(([bx, bz, rot], i) => {
            const gy = sampleNantesMnt(bx, bz) + 0.08;
            const dx = Math.cos(rot), dz = -Math.sin(rot);
            const fx = Math.sin(rot), fz = Math.cos(rot);
            dummy.scale.set(1, 1, 1);
            dummy.rotation.set(0, rot, 0);
            dummy.position.set(bx, gy + 0.05, bz); dummy.updateMatrix(); railInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(bx - dx * 3.1, gy + 1.02, bz - dz * 3.1); dummy.updateMatrix(); pylonInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(bx - dx * 3.1, gy + 1.55, bz - dz * 3.1); dummy.updateMatrix(); pylonHeadInst.setMatrixAt(i, dummy.matrix);
            [-1.8, -0.6, 0.6, 1.8].forEach((lat, bi) => {
                const cx = bx + dx * lat, cz = bz + dz * lat;
                dummy.rotation.set(0, rot, 0);
                dummy.position.set(cx, gy + 0.50, cz); dummy.updateMatrix();
                bikeFrameInst.setMatrixAt(i * 4 + bi, dummy.matrix);
                dummy.rotation.set(0, rot, Math.PI * 0.5);
                dummy.position.set(cx + fx * 0.35, gy + 0.84, cz + fz * 0.35); dummy.updateMatrix();
                bikeBarInst.setMatrixAt(i * 4 + bi, dummy.matrix);
                dummy.rotation.set(0, rot, 0);
                dummy.position.set(cx + fx * 0.44, gy + 0.30, cz + fz * 0.44); dummy.updateMatrix();
                wheelInst.setMatrixAt(i * 8 + bi * 2, dummy.matrix);
                dummy.position.set(cx - fx * 0.44, gy + 0.30, cz - fz * 0.44); dummy.updateMatrix();
                wheelInst.setMatrixAt(i * 8 + bi * 2 + 1, dummy.matrix);
            });
        });
        [railInst, pylonInst, pylonHeadInst, bikeFrameInst, bikeBarInst, wheelInst].forEach(inst => {
            inst.castShadow = true;
            inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true;
            root.add(inst);
        });
    }

    // 6. Colonnes Morris (affiches culturelles nantaises + corniche moulurée + dôme vert & fleuron doré)
    if (morris.length > 0) {
        const morrisGreen = new THREE.MeshStandardMaterial({ color: '#064e3b', roughness: 0.45, metalness: 0.35 });
        const morrisGold = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.28, metalness: 0.78 });
        [morrisGreen, morrisGold].forEach(m => setupMaterialForCsm(m));
        const posterTex = createMorrisPosterTexture();
        _morrisPosterMat = new THREE.MeshStandardMaterial({
            map: posterTex,
            emissiveMap: posterTex,
            emissive: '#ffffff',
            emissiveIntensity: 0.28,
            roughness: 0.42
        });
        setupMaterialForCsm(_morrisPosterMat);
        const bodyInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.68, 1.25, 14), morrisGreen, morris.length);
        const posterInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.56, 0.56, 2.25, 14), _morrisPosterMat, morris.length);
        const corniceInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.76, 0.64, 0.28, 14), morrisGreen, morris.length);
        const domeInst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.78, 0.92, 14), morrisGreen, morris.length);
        const finialInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.12, 0.45, 8), morrisGold, morris.length);
        morris.forEach(([mx, mz], i) => {
            const gy = sampleNantesMnt(mx, mz) + 0.04;
            dummy.scale.set(1, 1, 1);
            dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
            dummy.position.set(mx, gy + 0.62, mz); dummy.updateMatrix(); bodyInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(mx, gy + 2.36, mz); dummy.updateMatrix(); posterInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(mx, gy + 3.55, mz); dummy.updateMatrix(); corniceInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(mx, gy + 4.14, mz); dummy.updateMatrix(); domeInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(mx, gy + 4.78, mz); dummy.updateMatrix(); finialInst.setMatrixAt(i, dummy.matrix);
        });
        [bodyInst, posterInst, corniceInst, domeInst, finialInst].forEach(inst => {
            inst.castShadow = true;
            inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true;
            root.add(inst);
        });
    }

    // 7. Terrasses de Cafés secondaires hors grandes places (gérées spécifiquement par nantes-plazas.js)
    const cafeSpot = plazas.slice(6, 18);
    if (cafeSpot.length > 0) {
        const marbleMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.25 });
        const chairMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.55, metalness: 0.35 });
        const parasolMat = new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.78 });
        [marbleMat, chairMat, parasolMat].forEach(m => setupMaterialForCsm(m));
        const tGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.05, 12);
        const pGeo = new THREE.CylinderGeometry(0.05, 0.16, 0.72, 8);
        const chairGeo = new THREE.BoxGeometry(0.38, 0.44, 0.38);
        const paraPoleGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.3, 6);
        const paraCapGeo = new THREE.ConeGeometry(1.18, 0.45, 8);
        cafeSpot.forEach(([px, pz], pIdx) => {
            const gy = sampleNantesMnt(px, pz) + 0.08;
            [[1.2, 1.2], [-1.2, 1.2]].forEach(([ox, oz], subIdx) => {
                const tx = px + ox, tz = pz + oz;
                const top = new THREE.Mesh(tGeo, marbleMat); top.position.set(tx, gy + 0.74, tz);
                const ped = new THREE.Mesh(pGeo, darkIronMat); ped.position.set(tx, gy + 0.36, tz);
                const cL = new THREE.Mesh(chairGeo, chairMat); cL.position.set(tx - 0.62, gy + 0.22, tz);
                const cR = new THREE.Mesh(chairGeo, chairMat); cR.position.set(tx + 0.62, gy + 0.22, tz);
                [top, ped, cL, cR].forEach(m => { m.castShadow = true; m.receiveShadow = true; root.add(m); });
                if ((pIdx + subIdx) % 2 === 0) {
                    const pp = new THREE.Mesh(paraPoleGeo, darkIronMat); pp.position.set(tx, gy + 1.15, tz);
                    const pc = new THREE.Mesh(paraCapGeo, parasolMat); pc.position.set(tx, gy + 2.35, tz);
                    pp.castShadow = true; pc.castShadow = true; pc.receiveShadow = true;
                    root.add(pp, pc);
                }
            });
        });
    }

    // 8. Urban Micro-Details: Crosswalks, Nantes Bollards, Trash Bins, Manholes & Traffic Signals
    if (crosswalks.length > 0) {
        const stripeMat = new THREE.MeshStandardMaterial({
            color: '#d8dee9',
            roughness: 0.78,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4
        });
        setupMaterialForCsm(stripeMat);
        const stripesPerWalk = 5;
        const cwInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.55, 2.3), stripeMat, crosswalks.length * stripesPerWalk);
        crosswalks.forEach(([cx, cz, yaw, roadW], i) => {
            const gy = sampleNantesMnt(cx, cz) + 0.17;
            const nx = Math.cos(yaw), nz = -Math.sin(yaw);
            const span = Math.max(3.2, Math.min(8.4, roadW || 5.2));
            for (let s = 0; s < stripesPerWalk; s++) {
                const frac = (s / (stripesPerWalk - 1)) - 0.5;
                dummy.position.set(cx + nx * frac * (span - 0.9), gy, cz + nz * frac * (span - 0.9));
                dummy.rotation.order = 'YXZ';
                dummy.rotation.set(-Math.PI / 2, yaw, 0);
                dummy.scale.set(1, 1, 1);
                dummy.updateMatrix();
                cwInst.setMatrixAt(i * stripesPerWalk + s, dummy.matrix);
            }
        });
        cwInst.receiveShadow = true;
        cwInst.instanceMatrix.needsUpdate = true;
        root.add(cwInst);
    }

    if (bollards.length > 0) {
        const refBandMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4, metalness: 0.2 });
        setupMaterialForCsm(refBandMat);
        const bPostInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.065, 0.85, 8), darkIronMat, bollards.length);
        const bBandInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.058, 0.058, 0.10, 8), refBandMat, bollards.length);
        bollards.forEach(([bx, bz], i) => {
            const gy = sampleNantesMnt(bx, bz) + 0.08;
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1, 1, 1);
            dummy.position.set(bx, gy + 0.42, bz); dummy.updateMatrix(); bPostInst.setMatrixAt(i, dummy.matrix);
            dummy.position.set(bx, gy + 0.72, bz); dummy.updateMatrix(); bBandInst.setMatrixAt(i, dummy.matrix);
        });
        [bPostInst, bBandInst].forEach(inst => {
            inst.castShadow = true; inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true; root.add(inst);
        });
    }

    if (trashBins.length > 0) {
        const binMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.45 });
        setupMaterialForCsm(binMat);
        const binBody = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.21, 0.88, 10), binMat, trashBins.length);
        const binLid = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), darkIronMat, trashBins.length);
        trashBins.forEach(([tx, tz], i) => {
            const gy = sampleNantesMnt(tx, tz) + 0.08;
            dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
            dummy.position.set(tx, gy + 0.44, tz); dummy.updateMatrix(); binBody.setMatrixAt(i, dummy.matrix);
            dummy.position.set(tx, gy + 0.88, tz); dummy.updateMatrix(); binLid.setMatrixAt(i, dummy.matrix);
        });
        [binBody, binLid].forEach(inst => {
            inst.castShadow = true; inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true; root.add(inst);
        });
    }

    if (manholes.length > 0) {
        const mhMat = new THREE.MeshStandardMaterial({ color: '#272c35', roughness: 0.65, metalness: 0.72 });
        setupMaterialForCsm(mhMat);
        const mhInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.025, 12), mhMat, manholes.length);
        manholes.forEach(([mx, mz], i) => {
            const gy = sampleNantesMnt(mx, mz) + 0.155;
            dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
            dummy.position.set(mx, gy, mz); dummy.updateMatrix(); mhInst.setMatrixAt(i, dummy.matrix);
        });
        mhInst.receiveShadow = true;
        mhInst.instanceMatrix.needsUpdate = true;
        root.add(mhInst);
    }

    if (trafficLights.length > 0) {
        _trafficRedMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
        _trafficGreenMat = new THREE.MeshBasicMaterial({ color: '#10b981' });
        const tlPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.08, 3.4, 8), darkIronMat, trafficLights.length);
        const tlBox = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.74, 0.24), darkIronMat, trafficLights.length);
        const tlGreen = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 8, 6), _trafficGreenMat, trafficLights.length);
        const tlRed = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 8, 6), _trafficRedMat, trafficLights.length);
        trafficLights.forEach(([tx, tz, yaw], i) => {
            const gy = sampleNantesMnt(tx, tz) + 0.08;
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1);
            dummy.position.set(tx, gy + 1.7, tz); dummy.updateMatrix(); tlPole.setMatrixAt(i, dummy.matrix);
            dummy.position.set(tx, gy + 2.95, tz); dummy.updateMatrix(); tlBox.setMatrixAt(i, dummy.matrix);
            dummy.position.set(tx - fx * 0.13, gy + 2.76, tz - fz * 0.13); dummy.updateMatrix(); tlGreen.setMatrixAt(i, dummy.matrix);
            dummy.position.set(tx - fx * 0.13, gy + 3.14, tz - fz * 0.13); dummy.updateMatrix(); tlRed.setMatrixAt(i, dummy.matrix);
        });
        [tlPole, tlBox, tlGreen, tlRed].forEach(inst => {
            inst.castShadow = inst === tlPole || inst === tlBox;
            inst.instanceMatrix.needsUpdate = true; root.add(inst);
        });
    }

    // 9. French Enameled Street-Name Plaques from Real IGN BD TOPO Road Names (Batched Atlas = 1 Draw Call)
    if (streetSigns.length > 0) {
        const cols = 4, rows = Math.ceil(streetSigns.length / cols);
        const cw = 256, ch = 64;
        const atlasC = document.createElement('canvas');
        atlasC.width = cols * cw;
        atlasC.height = rows * ch;
        const aCtx = atlasC.getContext('2d');
        aCtx.fillStyle = '#143264';
        aCtx.fillRect(0, 0, atlasC.width, atlasC.height);

        const sPos = [], sNorm = [], sUv = [], sIdx = [];
        const sPostInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.05, 2.75, 6), darkIronMat, streetSigns.length);

        streetSigns.forEach(([sx, sz, yaw, roadName], i) => {
            const col = i % cols, row = Math.floor(i / cols);
            const px = col * cw, py = row * ch;
            aCtx.fillStyle = '#153974';
            aCtx.fillRect(px + 2, py + 2, cw - 4, ch - 4);
            aCtx.strokeStyle = '#f8fafc';
            aCtx.lineWidth = 4;
            aCtx.strokeRect(px + 6, py + 6, cw - 12, ch - 12);
            aCtx.fillStyle = '#cbd5e1';
            aCtx.font = 'bold 11px sans-serif';
            aCtx.textAlign = 'center';
            aCtx.fillText('BOUNCE CITY', px + cw * 0.5, py + 22);
            aCtx.fillStyle = '#ffffff';
            aCtx.font = 'bold 18px sans-serif';
            aCtx.fillText(String(roadName || '').slice(0, 22), px + cw * 0.5, py + 47);

            const gy = sampleNantesMnt(sx, sz) + 0.08;
            dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1);
            dummy.position.set(sx, gy + 1.38, sz); dummy.updateMatrix();
            sPostInst.setMatrixAt(i, dummy.matrix);

            const u0 = px / atlasC.width, u1 = (px + cw) / atlasC.width;
            const v1 = 1.0 - py / atlasC.height, v0 = 1.0 - (py + ch) / atlasC.height;
            const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
            const hw = 0.54, hh = 0.14, cy = gy + 2.68;
            const base = sPos.length / 3;
            sPos.push(
                sx - cosY * hw, cy - hh, sz + sinY * hw,
                sx + cosY * hw, cy - hh, sz - sinY * hw,
                sx + cosY * hw, cy + hh, sz - sinY * hw,
                sx - cosY * hw, cy + hh, sz + sinY * hw
            );
            const nx = Math.sin(yaw), nz = Math.cos(yaw);
            for (let k = 0; k < 4; k++) sNorm.push(nx, 0, nz);
            sUv.push(u0, v0, u1, v0, u1, v1, u0, v1);
            sIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        });

        sPostInst.castShadow = true; sPostInst.instanceMatrix.needsUpdate = true; root.add(sPostInst);
        const signGeo = new THREE.BufferGeometry();
        signGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        signGeo.setAttribute('normal', new THREE.Float32BufferAttribute(sNorm, 3));
        signGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
        signGeo.setIndex(sIdx);
        const atlasTex = new THREE.CanvasTexture(atlasC);
        atlasTex.anisotropy = 4;
        if ('colorSpace' in atlasTex && THREE.SRGBColorSpace) atlasTex.colorSpace = THREE.SRGBColorSpace;
        const signMat = new THREE.MeshStandardMaterial({ map: atlasTex, roughness: 0.35, metalness: 0.15, side: THREE.DoubleSide });
        setupMaterialForCsm(signMat);
        root.add(new THREE.Mesh(signGeo, signMat));
    }

    // 10. Dynamic Rain Puddle Decals & Camera-Local Rain Streak Curtain
    if (puddles.length > 0) {
        const pudC = document.createElement('canvas'); pudC.width = 128; pudC.height = 128;
        const pCtx = pudC.getContext('2d');
        const pGrad = pCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
        pGrad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
        pGrad.addColorStop(0.62, 'rgba(220,220,220,0.85)');
        pGrad.addColorStop(0.88, 'rgba(90,90,90,0.28)');
        pGrad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
        pCtx.fillStyle = pGrad;
        pCtx.fillRect(0, 0, 128, 128);
        const pudTex = new THREE.CanvasTexture(pudC);

        _puddleMat = new THREE.MeshStandardMaterial({
            color: '#1b2636',
            alphaMap: pudTex,
            transparent: true,
            opacity: 0.0,
            roughness: 0.04,
            metalness: 0.65,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -5,
            polygonOffsetUnits: -5
        });
        _puddleInst = new THREE.InstancedMesh(new THREE.CircleGeometry(1.0, 14), _puddleMat, puddles.length);
        puddles.forEach(([px, pz, rx, rz, yaw], i) => {
            const gy = sampleNantesMnt(px, pz) + 0.155;
            dummy.position.set(px, gy, pz);
            dummy.rotation.order = 'YXZ';
            dummy.rotation.set(-Math.PI / 2, yaw, 0);
            dummy.scale.set(rx, rz, 1);
            dummy.updateMatrix();
            _puddleInst.setMatrixAt(i, dummy.matrix);
        });
        _puddleInst.visible = false;
        _puddleInst.instanceMatrix.needsUpdate = true;
        root.add(_puddleInst);
    }

    const dropCount = 1600;
    const dropPos = new Float32Array(dropCount * 6);
    for (let i = 0; i < dropCount; i++) {
        const dx = (((i * 73) % 1000) / 1000 - 0.5) * 38;
        const dy = (((i * 197) % 1000) / 1000) * 18;
        const dz = (((i * 337) % 1000) / 1000 - 0.5) * 38;
        dropPos[i * 6] = dx;
        dropPos[i * 6 + 1] = dy;
        dropPos[i * 6 + 2] = dz;
        dropPos[i * 6 + 3] = dx - 0.08;
        dropPos[i * 6 + 4] = dy - 0.62;
        dropPos[i * 6 + 5] = dz + 0.04;
    }
    _rainBasePos = new Float32Array(dropPos);
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(dropPos, 3));
    _rainLines = new THREE.LineSegments(
        rainGeo,
        new THREE.LineBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.36, depthWrite: false })
    );
    _rainLines.frustumCulled = false;
    _rainLines.visible = false;
    root.add(_rainLines);
}

function buildLandmarkSignages(root) {
    _beacons.length = 0;
    const mats = getMaterialLibrary();

    NANTES_LANDMARK_SPECS.forEach((spec, idx) => {
        const { x, z } = spec.pos;
        const gy = getCityGroundHeight(x, z);
        const lm = _landmarks[idx];
        lm.y = gy;

        const ring = new THREE.Mesh(
            new THREE.RingGeometry(2.6, 3.5, 32),
            new THREE.MeshBasicMaterial({ color: spec.accentHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, gy + 0.12, z);
        root.add(ring);

        const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.48, 22, 10, 1, true),
            new THREE.MeshBasicMaterial({ color: spec.accentHex, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false })
        );
        beam.position.set(x, gy + 11.0, z);
        root.add(beam);
        _beacons.push({ ring, beam });

        if (spec.billboardKind) {
            const c = document.createElement('canvas'); c.width = 512; c.height = 128;
            const tex = new THREE.CanvasTexture(c);
            if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
            paintDynamicBillboard(c, tex, spec.billboardTag, spec.title, spec.accentHex);

            if (spec.billboardKind === 'label') {
                _labelSignCanvas = c;
                _labelSignTex = tex;
                const mesh = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.5), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
                const tbPos = wgs84ToLocal(-1.5581, 47.2176);
                mesh.position.set(tbPos.x, gy + 24, tbPos.z + 15.2);
                _labelSignMesh = mesh;
                root.add(mesh);
            } else if (spec.billboardKind === 'rival') {
                _rivalSignCanvas = c;
                _rivalSignTex = tex;
                const mesh = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.75), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
                mesh.position.set(x + 6, gy + 12, z - 6);
                mesh.rotation.y = Math.PI * 0.15;
                _rivalSignMesh = mesh;
                root.add(mesh);
            }
        }
    });

    void mats;
}

function applyLoadedTileLods(rec) {
    const targetNow = rec.desiredLod || rec.activeLod;
    if (rec.meshes.lod0) rec.meshes.lod0.visible = (targetNow === 'lod0');
    if (rec.meshes.lod1) rec.meshes.lod1.visible = (targetNow === 'lod1');
    rec.activeLod = (targetNow && rec.meshes[targetNow]) ? targetNow : rec.activeLod;
}

function pumpTileLoadQueue() {
    if (!_loader || !_tileContainer) return;
    while (_inFlightLoads < MAX_CONCURRENT_TILE_LOADS && _tileLoadQueue.length > 0) {
        _tileLoadQueue.sort((a, b) => a.prio - b.prio);
        const job = _tileLoadQueue.shift();
        const { rec, wantLod } = job;
        rec.queuedLod = null;

        if (rec.desiredLod !== wantLod || rec.loading || rec.meshes[wantLod]) {
            if (rec.desiredLod && rec.meshes[rec.desiredLod]) applyLoadedTileLods(rec);
            continue;
        }

        const file = wantLod === 'lod0' ? rec.meta.lod0 : rec.meta.lod1;
        if (!file) continue;

        rec.loading = true;
        _inFlightLoads++;
        const matLib = getMaterialLibrary();
        const loadAttempt = (attempt) => {
            _loader.load(
                `./assets/nantes/tiles/${file}`,
                (gltf) => {
                    _inFlightLoads = Math.max(0, _inFlightLoads - 1);
                    rec.loading = false;
                    const grp = gltf.scene;
                    grp.traverse(obj => {
                        if (obj.isMesh) {
                            const name = obj.material && obj.material.name;
                            if (name && matLib[name]) obj.material = matLib[name];
                            if (name === 'mat_water') obj.name = 'NantesWaterSurface';
                            obj.receiveShadow = true;
                            obj.castShadow = (
                                wantLod === 'lod0' &&
                                name !== 'mat_water' &&
                                name !== 'mat_road' &&
                                name !== 'mat_road_cobble' &&
                                name !== 'mat_curb' &&
                                name !== 'mat_park' &&
                                name !== 'mat_tram_bed' &&
                                name !== 'mat_tram'
                            );
                            setupMaterialForCsm(obj.material);
                        }
                    });
                    rec.meshes[wantLod] = grp;
                    _tileContainer.add(grp);
                    applyLoadedTileLods(rec);
                    pumpTileLoadQueue();
                },
                undefined,
                (err) => {
                    if (attempt < 2) {
                        setTimeout(() => loadAttempt(attempt + 1), 350);
                        return;
                    }
                    _inFlightLoads = Math.max(0, _inFlightLoads - 1);
                    rec.loading = false;
                    console.warn(`[Nantes] Failed loading tile ${file}:`, err);
                    pumpTileLoadQueue();
                }
            );
        };
        loadAttempt(0);
    }
}

function requestTileLod(rec, wantLod, distSq) {
    if (rec.meshes[wantLod]) {
        applyLoadedTileLods(rec);
        return;
    }
    if (rec.loading || rec.queuedLod === wantLod) return;

    rec.queuedLod = wantLod;
    const prio = (wantLod === 'lod0' ? 0 : 1000) + distSq;
    const existing = _tileLoadQueue.find(j => j.rec === rec);
    if (existing) {
        existing.wantLod = wantLod;
        existing.prio = prio;
    } else {
        _tileLoadQueue.push({ rec, wantLod, prio });
    }
    pumpTileLoadQueue();
}

function updateStreamingTiles(playerX, playerZ) {
    if (!_manifest || !_manifest.tiles) return;
    const tileSize = _manifest.tileSize || 400;
    const grid = _manifest.grid || 7;
    const half = 1400;
    const ptx = Math.max(0, Math.min(grid - 1, Math.floor((playerX + half) / tileSize)));
    const ptz = Math.max(0, Math.min(grid - 1, Math.floor((playerZ + half) / tileSize)));
    const pKey = `${ptx}_${ptz}`;

    const needRebuildCols = (pKey !== _lastPlayerTileKey);
    if (needRebuildCols) {
        _lastPlayerTileKey = pKey;
        _activeTileColliders = [];
    }

    for (const rec of _tileRecords.values()) {
        const dx = rec.meta.tx - ptx;
        const dz = rec.meta.tz - ptz;
        const cd = Math.max(Math.abs(dx), Math.abs(dz));
        const want = cd <= 1 ? 'lod0' : (cd <= 2 ? 'lod1' : null);
        rec.desiredLod = want;

        if (needRebuildCols && cd <= 1 && Array.isArray(rec.meta.colliders)) {
            for (let i = 0; i < rec.meta.colliders.length; i++) {
                _activeTileColliders.push(rec.meta.colliders[i]);
            }
        }

        if (want === null) {
            if (rec.meshes.lod0) rec.meshes.lod0.visible = false;
            if (rec.meshes.lod1) rec.meshes.lod1.visible = false;
            rec.activeLod = null;
        } else if (rec.activeLod !== want) {
            requestTileLod(rec, want, dx * dx + dz * dz);
        }
    }
}

function updateNearestStreetPointLights(playerPos, isNight, isGolden) {
    if (_streetPointLights.length === 0 || !_manifest || !_manifest.props || !playerPos) return;
    const intensity = isNight ? 62 : (isGolden ? 28 : 0);
    if (intensity <= 0) {
        for (let k = 0; k < _streetPointLights.length; k++) _streetPointLights[k].intensity = 0;
        return;
    }

    const lamps = _manifest.props.lamps || [];
    const closest = [];
    for (let i = 0; i < lamps.length; i++) {
        const lx = lamps[i][0];
        const lz = lamps[i][1];
        const d2 = (lx - playerPos.x) * (lx - playerPos.x) + (lz - playerPos.z) * (lz - playerPos.z);
        if (d2 > 6400) continue; // > 80m radius ignore
        closest.push({ lx, lz, d2 });
    }
    closest.sort((a, b) => a.d2 - b.d2);

    for (let k = 0; k < _streetPointLights.length; k++) {
        const pl = _streetPointLights[k];
        if (k < closest.length) {
            const { lx, lz } = closest[k];
            const gy = sampleNantesMnt(lx, lz);
            pl.position.set(lx, gy + 5.2, lz);
            pl.intensity = intensity;
        } else {
            pl.intensity = 0;
        }
    }
}

export function buildCityWorld(scene) {
    if (_cityBuilt && _cityRoot) return _cityRoot;

    const root = new THREE.Group();
    root.name = 'NantesCityWorld';
    root.visible = false;

    _tileContainer = new THREE.Group();
    _tileContainer.name = 'NantesStreamingTiles';
    root.add(_tileContainer);

    _monumentGroup = new THREE.Group();
    _monumentGroup.name = 'NantesMonuments';
    root.add(_monumentGroup);

    _loader = new GLTFLoader();
    if (MeshoptDecoder) {
        _loader.setMeshoptDecoder(MeshoptDecoder);
    }

    getMaterialLibrary();
    buildLandmarkSignages(root);

    scene.add(root);
    _cityRoot = root;
    _cityBuilt = true;
    refreshCityDynamicSigns();

    fetch('./assets/nantes/nantes_manifest.json')
        .then(r => r.json())
        .then(manifest => {
            _manifest = manifest;
            decodeWaterMask(manifest.waterMask);
            _manifestLoaded = true;
            buildMntTerrainMesh(root);
            buildNantesMonuments(_monumentGroup, (x, z) => sampleNantesMnt(x, z));
            buildNantesPlazas(root, (x, z) => sampleNantesMnt(x, z));
            buildOsmPropsInstances(root);

            _tileRecords.clear();
            for (const tm of (manifest.tiles || [])) {
                _tileRecords.set(`${tm.tx}_${tm.tz}`, {
                    meta: tm,
                    desiredLod: null,
                    activeLod: null,
                    queuedLod: null,
                    loading: false,
                    meshes: { lod0: null, lod1: null }
                });
            }

            _beacons.forEach((b, i) => {
                const lm = _landmarks[i];
                const gy = getCityGroundHeight(lm.tx, lm.tz);
                lm.y = gy;
                b.ring.position.y = gy + 0.12;
                b.beam.position.y = gy + 11.0;
            });
            if (_labelSignMesh) _labelSignMesh.position.y = sampleNantesMnt(_labelSignMesh.position.x, _labelSignMesh.position.z) + 24;
            if (_rivalSignMesh) _rivalSignMesh.position.y = sampleNantesMnt(_rivalSignMesh.position.x, _rivalSignMesh.position.z) + 12;

            const pose = (typeof window._getCityPose === 'function') ? window._getCityPose() : { x: -20.3, z: -512.0 };
            updateStreamingTiles(pose.x, pose.z);
            if (typeof window._onNantesManifestReady === 'function') {
                window._onNantesManifestReady(manifest);
            }
        })
        .catch(err => console.error('[Nantes] Failed loading manifest:', err));

    return _cityRoot;
}

export function getCityColliders() {
    const monCols = getMonumentColliders();
    if (_activeTileColliders.length === 0) return monCols;
    return monCols.concat(_activeTileColliders);
}

export function getCityLandmarks() {
    return _landmarks;
}

export function isCityStreamingIdle() {
    if (!_manifestLoaded) return false;
    if (_inFlightLoads > 0 || _tileLoadQueue.length > 0) return false;
    for (const rec of _tileRecords.values()) {
        if (rec.desiredLod && !rec.meshes[rec.desiredLod]) return false;
    }
    return true;
}

export function forceStreamTilesAt(x, z) {
    if (_manifestLoaded) updateStreamingTiles(x, z);
}

export function setCityWeatherOverride(override = null) {
    _weatherOverride = override;
    if (override && typeof override.rain === 'number') {
        _rainIntensity = Math.max(0, Math.min(1, override.rain));
        _rainEnabled = _rainIntensity > 0.2;
    }
}

export function toggleCityRain() {
    _rainEnabled = !_rainEnabled;
    if (_weatherOverride) _weatherOverride.rain = _rainEnabled ? 1.0 : 0.0;
    return _rainEnabled;
}

export function getCityWeatherState() {
    let hr = 10.0;
    if (_weatherOverride && typeof _weatherOverride.hour === 'number') {
        hr = _weatherOverride.hour;
    } else if (typeof globalThis.state === 'object' && globalThis.state && typeof globalThis.state.timeMins === 'number') {
        hr = (((globalThis.state.timeMins % 1440) + 1440) % 1440) / 60;
    }
    const targetRain = (_weatherOverride && typeof _weatherOverride.rain === 'number')
        ? _weatherOverride.rain
        : (_rainEnabled ? 1.0 : 0.0);
    return {
        hour: hr,
        rain: _rainIntensity,
        targetRain,
        isNight: (hr >= 20.5 || hr < 6),
        isGolden: (hr >= 17 && hr < 20.5) || (hr >= 6 && hr < 8.5)
    };
}

export function updateCityEnvironment(tSec, playerPos) {
    const nowMs = performance.now();
    if (!_lastTimeTickAt) _lastTimeTickAt = nowMs;
    if (!_weatherOverride && nowMs - _lastTimeTickAt >= 2400) {
        _lastTimeTickAt = nowMs;
        if (typeof globalThis.state === 'object' && globalThis.state) {
            globalThis.state.timeMins = (Number(globalThis.state.timeMins) || 480) + 1;
            if (globalThis.state.timeMins >= 1440) {
                globalThis.state.timeMins -= 1440;
                if (typeof globalThis.dailyReset === 'function') {
                    try { globalThis.dailyReset(); } catch (e) {}
                }
            }
            if (typeof globalThis.updateHUD === 'function') globalThis.updateHUD();
        }
    }

    const wState = getCityWeatherState();
    const hr = wState.hour;
    const isNight = wState.isNight;
    const isGolden = wState.isGolden;
    if (_weatherOverride && typeof _weatherOverride.rain === 'number') {
        _rainIntensity = wState.targetRain;
    } else {
        _rainIntensity += (wState.targetRain - _rainIntensity) * 0.08;
    }

    if (_manifestLoaded && playerPos) {
        updateStreamingTiles(playerPos.x, playerPos.z);
        updateNearestStreetPointLights(playerPos, isNight, isGolden);
    }
    tickNantesMonuments(tSec, playerPos, isNight, isGolden);
    tickNantesPlazas(tSec, isNight, isGolden);

    for (let i = 0; i < _beacons.length; i++) {
        const b = _beacons[i];
        const s = 1 + Math.sin(tSec * 3.0 + i) * 0.12;
        b.ring.scale.set(s, s, 1);
        b.beam.material.opacity = 0.18 + Math.sin(tSec * 2.5 + i) * 0.08;
    }

    if (window.skyDomeMesh && playerPos) {
        window.skyDomeMesh.position.set(playerPos.x, 0, playerPos.z);
    }

    const zenHex = isNight ? '#070b18' : (isGolden ? '#2c3563' : '#2e63a8');
    const horHex = isNight ? '#1b2644' : (isGolden ? '#eb956a' : '#b7d7f4');
    const fogHex = isNight ? '#0a0f1f' : (isGolden ? '#3f3246' : '#89acd1');

    if (window.exteriorSkyUniforms) {
        const u = window.exteriorSkyUniforms;
        u.uTime.value = tSec;
        u.uZenithColor.value.set(zenHex);
        u.uHorizonColor.value.set(horHex);
        u.uSunColor.value.set(isNight ? '#a5c0ff' : (isGolden ? '#ffbc7d' : '#fff7e6'));
        u.uNight.value = isNight ? 1.0 : (isGolden ? 0.38 : 0.0);
        u.uSunPos.value.y = isNight ? 0.72 : (isGolden ? 0.35 : 0.68);
        u.uStorm.value = 0.0;
    }
    if (globalThis.scene) {
        if (!globalThis.scene.fog) globalThis.scene.fog = new THREE.FogExp2(fogHex, 0.0022);
        globalThis.scene.fog.color.set(fogHex);
        globalThis.scene.fog.density = isNight ? 0.0025 : 0.0017;
    }
    if (globalThis.hemiLight) {
        globalThis.hemiLight.intensity = isNight ? 0.78 : (isGolden ? 1.05 : 1.24);
        globalThis.hemiLight.color.set(isNight ? '#7b94cf' : (isGolden ? '#b5c6e8' : '#dbeafe'));
        globalThis.hemiLight.groundColor.set(isNight ? '#422a1b' : (isGolden ? '#6b452a' : '#5e5b54'));
    }
    if (globalThis.dirLight) {
        globalThis.dirLight.position.set(160, 220, 120);
        globalThis.dirLight.intensity = isNight ? 0.55 : (isGolden ? 1.45 : 1.9);
        globalThis.dirLight.color.set(isNight ? '#9fb9ff' : (isGolden ? '#ffc38a' : '#fff8ec'));
    }
    if (globalThis.ceilingLight) globalThis.ceilingLight.intensity = 0;
    if (globalThis.deskBiasLight) globalThis.deskBiasLight.intensity = 0;
    if (globalThis.windowBounceLight) globalThis.windowBounceLight.intensity = 0;

    const emBoost = isNight ? 0.68 : (isGolden ? 0.34 : 0.05);
    for (let i = 0; i < _bldgEmissiveMats.length; i++) {
        _bldgEmissiveMats[i].emissiveIntensity = emBoost;
    }
    if (_lampHaloMat) {
        _lampHaloMat.opacity = isNight ? 0.44 : (isGolden ? 0.22 : 0.01);
    }
    if (_lampConeMat) {
        _lampConeMat.opacity = isNight ? 0.08 : (isGolden ? 0.04 : 0.0);
    }
    if (_morrisPosterMat) {
        _morrisPosterMat.emissiveIntensity = isNight ? 0.85 : (isGolden ? 0.45 : 0.08);
    }
    if (_catenaryWireMat) {
        _catenaryWireMat.color.set(isNight ? '#0c111a' : '#303846');
        _catenaryWireMat.opacity = isNight ? 0.22 : 0.48;
    }

    // Botanical Wind Sway & Traffic Light Phases
    _foliageUniforms.uTime.value = tSec;
    _foliageUniforms.uWindStrength.value = 1.0 + _rainIntensity * 1.6;
    if (_trafficGreenMat && _trafficRedMat) {
        const go = Math.floor(tSec / 12) % 2 === 0;
        _trafficGreenMat.color.setHex(go ? 0x10b981 : 0x0b2e22);
        _trafficRedMat.color.setHex(go ? 0x451212 : 0xef4444);
    }

    // Dynamic Rain Curtain & Wet Surface Physics
    if (_rainLines) {
        if (_rainIntensity > 0.03) {
            _rainLines.visible = true;
            _rainLines.material.opacity = 0.18 + _rainIntensity * 0.28;
            const camP = globalThis.camera ? globalThis.camera.position : playerPos;
            if (camP) {
                const gy = playerPos ? getCityGroundHeight(playerPos.x, playerPos.z) : 0;
                _rainLines.position.set(camP.x, gy - 1.0, camP.z);
            }
            const posAttr = _rainLines.geometry.attributes.position;
            const arr = posAttr.array;
            const fallShift = (tSec * 19.5) % 18.0;
            for (let i = 0; i < _rainBasePos.length; i += 6) {
                let yTop = _rainBasePos[i + 1] - fallShift;
                if (yTop < 0) yTop += 18.0;
                arr[i + 1] = yTop;
                arr[i + 4] = yTop - 0.68;
            }
            posAttr.needsUpdate = true;
        } else {
            _rainLines.visible = false;
        }
    }

    if (_matLibrary) {
        if (_matLibrary.mat_road) _matLibrary.mat_road.roughness = 0.76 - _rainIntensity * 0.60;
        if (_matLibrary.mat_road_cobble) _matLibrary.mat_road_cobble.roughness = 0.84 - _rainIntensity * 0.64;
        if (_matLibrary.mat_tram_bed) _matLibrary.mat_tram_bed.roughness = 0.85 - _rainIntensity * 0.58;
        if (_matLibrary.mat_curb) _matLibrary.mat_curb.roughness = 0.84 - _rainIntensity * 0.55;
    }
    if (_terrainMat) _terrainMat.roughness = 0.90 - _rainIntensity * 0.60;
    if (_puddleInst && _puddleMat) {
        _puddleInst.visible = _rainIntensity > 0.02;
        _puddleMat.opacity = _rainIntensity * 0.64;
    }
    if (_streetWetTintMats.length > 0) {
        const dryCol = 1.0 - _rainIntensity * 0.18;
        for (let i = 0; i < _streetWetTintMats.length; i++) {
            _streetWetTintMats[i].color.setRGB(dryCol, dryCol, Math.min(1.0, dryCol + _rainIntensity * 0.02));
        }
    }

    if (_waterMat) {
        _waterMat.color.set(isNight ? '#081726' : (isGolden ? '#25384a' : '#0f3f52'));
        if (_rainIntensity > 0.1) {
            const wetGrey = 1.0 - _rainIntensity * 0.25;
            _waterMat.color.multiplyScalar(0.85 + 0.15 * wetGrey);
        }
        _waterMat.emissive.set(isNight ? '#04101c' : (isGolden ? '#2b2024' : '#071c2b'));
        _waterMat.emissiveIntensity = isNight ? 0.20 : (isGolden ? 0.28 : 0.16);
        _waterMat.bumpScale = 0.16 + _rainIntensity * 0.12;
    }
    if (_waterBumpTex) {
        _waterBumpTex.offset.set((tSec * 0.014) % 1, (tSec * 0.008) % 1);
    }
}
