import { THREE } from '../core/libs.js';
import { addGroundDetail, getPaving } from './city-materials.js';
import { getDayWeights, setupMaterialForCsm } from './city-postfx.js';

/**
 * Stations du tram : quais qui épousent la courbe de la voie, rampes d'accès, bande podotactile,
 * abris nantais à toit pointu en verre et ossature anthracite, panneaux de nom, totems et distributeurs.
 */
const NAMES = [[-502, -1294, 'BOUCLE NORD'], [-384, -1079, 'LES PLATINES'], [-280, -830, 'SOL MAJEUR'], [-160, -648, 'BREAKBEAT'], [0, -470, 'TOUR 44'], [108, -251, 'HÔTEL DU MIX'], [200, -72, 'PLACE DU MIX'], [312, 106, 'ÎLE FADE-OUT'],
    [415, 262, 'PONT DU BASS'], [549, 466, 'L\'ÎLE DU SON'], [655, 726, 'WAH-WAH'], [745, 936, 'GRAND TEMPO'], [855, 1234, 'TERMINUS SUD'], [60, -461, 'COURS DES 50-BPM'], [64, -698, 'LE SAMPLER'], [219, -854, 'MOTIF ROUGE'], [362, -1260, 'SAINT-LOOP'], [1193, -517, 'GARE DU SYNTH']];
const TERM = { T1: ['STEREONOX', 'BEAUBEAT'], T2: ['TOUR 44', 'GARE DU SYNTH'], T3: ["L'ERDE NORD", 'PLACE DU MIX'] };
const HALF_LEN = 23, IN = 2.93, OUT = 5.75, TOP = 0.27;
const _s = { list: [], x: 1e9, z: 1e9, led: null, screens: [], spots: [] };
/** Emplacements d'attente [x, z, yaw, hauteur] pour la foule. */
export const getStationSpots = () => _s.spots;

function sampler(pts) {
    const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { L: acc[acc.length - 1], at(s) {
        let i = 1; while (i < acc.length - 1 && acc[i] < s) i++; const a = pts[i - 1], b = pts[i], l = acc[i] - acc[i - 1] || 1, t = (s - acc[i - 1]) / l;
        // direction lissée autour des sommets : le quai n'a pas d'arête vive
        const d = (k) => { const p = pts[Math.max(0, k - 1)], q = pts[Math.min(pts.length - 1, k)], m = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / m, (q[1] - p[1]) / m]; };
        const c = d(i), o = t > 0.5 ? d(Math.min(pts.length - 1, i + 1)) : d(Math.max(1, i - 1)), w = Math.abs(t - 0.5); let x = c[0] * (1 - w) + o[0] * w, z = c[1] * (1 - w) + o[1] * w; const m = Math.hypot(x, z) || 1; x /= m; z /= m;
        return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: x, dz: z };
    } };
}
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

function boxes(list) {
    const pos = [], nor = [], col = [], c = new THREE.Color();
    for (const [x, y, z, a, b, d, hex, rx = 0] of list) { const g = new THREE.BoxGeometry(a, b, d).toNonIndexed(); if (rx) g.rotateX(rx); g.translate(x, y, z); c.set(hex); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < 36; i++) col.push(c.r, c.g, c.b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g;
}

export function buildTramStations(root, manifest, ground) {
    const lines = manifest.tramLines || [], stops = manifest.props?.tramStops || []; if (!lines.length) return;
    const slab = getPaving('slab'), mk = (o) => new THREE.MeshStandardMaterial(o);
    const M = {
        deck: addGroundDetail(mk({ color: '#c9c8c5', map: slab.map, bumpMap: slab.bumpMap, bumpScale: 0.9, roughness: 0.84 }), 0, { tile: 2.6 }),
        edge: addGroundDetail(mk({ color: '#b9b6b0', roughness: 0.8, vertexColors: true })), steel: mk({ vertexColors: true, roughness: 0.42, metalness: 0.35 }),
        glass: mk({ color: '#0d1512', transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.1 }), led: _s.led = new THREE.MeshBasicMaterial({ color: '#fff4e0' })
    };
    M.glass.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <premultiplied_alpha_fragment>', ''); };
    [M.deck, M.edge, M.steel].forEach(setupMaterialForCsm);
    // Abris à la nantaise : trois petites « maisons » vitrées, faîtage le long du quai, ossature anthracite
    const FRAME = '#2b3033', WOOD = '#8a5c34', HOUSES = [-4.7, -0.9, 2.9], W = 2.9, D = 1.5, EAVE = 2.38, RIDGE = 3.02, ZB = -0.95, ZF = ZB + D, ZM = ZB + D / 2;
    const pitch = Math.atan2(RIDGE - EAVE, D / 2), slope = Math.hypot(RIDGE - EAVE, D / 2), list = [];
    for (const cx of HOUSES) {
        for (const x of [cx - W / 2, cx + W / 2]) { for (const z of [ZB, ZF]) list.push([x, EAVE / 2, z, 0.075, EAVE, 0.075, FRAME]); list.push([x, EAVE, ZM, 0.075, 0.075, D, FRAME]); for (const e of [-1, 1]) list.push([x, (EAVE + RIDGE) / 2, ZM + e * D / 4, 0.065, 0.065, slope, FRAME, e * pitch]); list.push([x, (EAVE + RIDGE) / 2, ZM, 0.05, RIDGE - EAVE, 0.05, FRAME]); }
        for (const [y, z] of [[EAVE, ZB], [EAVE, ZF], [RIDGE, ZM], [0.18, ZB], [1.08, ZB]]) list.push([cx, y, z, W, 0.06, 0.06, FRAME]);
        list.push([cx, 0.47, ZB + 0.26, 2.0, 0.05, 0.36, WOOD], [cx, 0.82, ZB + 0.09, 2.0, 0.16, 0.04, WOOD, -0.1]); for (const x of [-0.85, 0.85]) list.push([cx + x, 0.23, ZB + 0.26, 0.06, 0.46, 0.3, FRAME]);
    }
    list.push(
        // distributeur, valideur, corbeille, barrière arrière
        [6.4, 0.95, -0.55, 0.62, 1.9, 0.46, '#0f4a38'], [6.4, 1.38, -0.31, 0.44, 0.34, 0.03, '#0a1a22'], [6.4, 0.95, -0.31, 0.44, 0.20, 0.03, '#c9cdca'], [-7.0, 0.48, -0.55, 0.42, 0.96, 0.42, '#1a1e20'],
        // poteaux des panneaux de nom
        ...[-9.6, 9.0].flatMap((x) => [[x - 0.85, 1.5, -0.55, 0.08, 3.0, 0.08, FRAME], [x + 0.85, 1.5, -0.55, 0.08, 3.0, 0.08, FRAME]]),
        ...[-18, -15, -12, 11.5, 14.5, 17.5].flatMap((x) => [[x - 1.2, 0.52, -1.16, 0.05, 1.04, 0.05, '#111415'], [x + 1.2, 0.52, -1.16, 0.05, 1.04, 0.05, '#111415'], [x, 1.02, -1.16, 2.45, 0.05, 0.05, '#111415'], [x, 0.55, -1.16, 2.45, 0.03, 0.03, '#111415']]));
    const shelter = boxes(list);
    const panes = new THREE.BufferGeometry(); { const p = [], n = [], ix = []; const q = (a, b, c, d, nn) => { const o = p.length / 3; p.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) n.push(...nn); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
        for (const cx of HOUSES) {
            const a = cx - W / 2 + 0.05, b = cx + W / 2 - 0.05, ny = Math.cos(pitch), nz = Math.sin(pitch);
            q([a, 0.21, ZB], [b, 0.21, ZB], [b, EAVE - 0.04, ZB], [a, EAVE - 0.04, ZB], [0, 0, 1]);
            q([a, EAVE, ZF], [b, EAVE, ZF], [b, RIDGE, ZM], [a, RIDGE, ZM], [0, ny, nz]); q([b, EAVE, ZB], [a, EAVE, ZB], [a, RIDGE, ZM], [b, RIDGE, ZM], [0, ny, -nz]);
            for (const x of [cx - W / 2, cx + W / 2]) { q([x, EAVE, ZB], [x, EAVE, ZF], [x, RIDGE - 0.02, ZM], [x, RIDGE - 0.02, ZM], [Math.sign(x - cx), 0, 0]); q([x, 0.21, ZB], [x, 0.21, ZB + 0.55], [x, EAVE - 0.04, ZB + 0.55], [x, EAVE - 0.04, ZB], [Math.sign(x - cx), 0, 0]); }
        }
        panes.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); panes.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); panes.setIndex(ix); }
    const ledGeo = boxes(HOUSES.map((x) => [x, EAVE - 0.05, ZF - 0.02, W - 0.2, 0.025, 0.05, '#ffffff'])), totemGeo = boxes([[0, 1.55, 0, 0.62, 3.1, 0.16, '#101415']]), fasciaGeo = new THREE.PlaneGeometry(1.9, 0.72), faceGeo = new THREE.PlaneGeometry(0.54, 2.9);

    for (const [sx, sz] of stops) {
        let best = null;
        for (const ln of lines) for (let i = 1, acc = 0; i < ln.pts.length; i++) {
            const a = ln.pts[i - 1], b = ln.pts[i], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(1, ((sx - a[0]) * dx + (sz - a[1]) * dz) / (l * l))), d = Math.hypot(sx - a[0] - dx * t, sz - a[1] - dz * t);
            if (!best || d < best.d) best = { d, ln, s: acc + l * t, side: Math.sign((sx - a[0]) * -dz + (sz - a[1]) * dx) || 1 }; acc += l;
        }
        if (!best || best.d > 9) continue;
        const S = sampler(best.ln.pts), s0 = Math.max(HALF_LEN + 1, Math.min(S.L - HALF_LEN - 1, best.s)), side = best.side, st = new THREE.Group(), parts = { deck: [[], [], []], edge: [[], [], [], []] };
        st.name = 'TramStation';
        const N = 23, rowD = [], rowE = [];
        for (let i = 0; i <= N; i++) {
            const u = i / N * 2 - 1, q = S.at(s0 + u * HALF_LEN), nx = -q.dz * side, nz = q.dx * side, h = TOP * Math.min(1, Math.max(0.02, (1 - Math.abs(u)) * HALF_LEN / 3.4));
            const P = (d, y) => { const x = q.x + nx * d, z = q.z + nz * d; return [x, ground(x, z) + y, z]; };
            rowD.push([P(IN + 0.42, h), P(OUT - 0.22, h), nx, nz]); rowE.push([P(IN, -0.2), P(IN, h), P(IN + 0.24, h), P(IN + 0.24, h + 0.006), P(IN + 0.42, h + 0.006), P(OUT - 0.22, h), P(OUT, h), P(OUT, -0.2), nx, nz]);
        }
        const dp = parts.deck, ep = parts.edge;
        const quad = (B, a, b, c, d, n, col) => { const o = B[0].length / 3; B[0].push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { B[1].push(...n); if (col) B[3].push(...col); } B[2].push(o, o + 1, o + 2, o, o + 2, o + 3); };
        for (let i = 0; i < N; i++) {
            const a = rowD[i], b = rowD[i + 1], e = rowE[i], f = rowE[i + 1], up = [0, 1, 0]; quad(dp, a[0], a[1], b[1], b[0], up);
            quad(ep, e[0], e[1], f[1], f[0], [-e[8], 0, -e[9]], [0.62, 0.62, 0.62]); quad(ep, e[1], e[2], f[2], f[1], up, [1, 1, 1]); quad(ep, e[3], e[4], f[4], f[3], up, [1.0, 0.99, 0.95]); quad(ep, e[5], e[6], f[6], f[5], up, [0.9, 0.9, 0.9]); quad(ep, e[6], e[7], f[7], f[6], [e[8], 0, e[9]], [0.6, 0.6, 0.6]);
        }
        for (const k of ['deck', 'edge']) {
            const B = parts[k], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B[0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B[1], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(B[0].length / 3 * 2), 2)); if (B[3]) g.setAttribute('color', new THREE.Float32BufferAttribute(B[3], 3));
            const p = B[0], n = B[1], ix = B[2]; for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]; if ((uy * vz - uz * vy) * n[a] + (uz * vx - ux * vz) * n[a + 1] + (ux * vy - uy * vx) * n[a + 2] < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
            g.setIndex(ix); const m = new THREE.Mesh(g, M[k]); m.receiveShadow = true; st.add(m);
        }
        // Mobilier, dans le repère du quai (+Z vers la voie)
        const q = S.at(s0), nx = -q.dz * side, nz = q.dx * side, fx = q.x + nx * (OUT - 1.25), fz = q.z + nz * (OUT - 1.25), fr = new THREE.Group(); fr.position.set(fx, ground(fx, fz) + TOP, fz); fr.rotation.y = Math.atan2(-nx, -nz); st.add(fr);
        const name = NAMES.reduce((a, b) => Math.hypot(b[0] - sx, b[1] - sz) < Math.hypot(a[0] - sx, a[1] - sz) ? b : a)[2], hex = best.ln.color || '#10b981', code = best.ln.line, dest = (TERM[code] || TERM.T1)[side > 0 ? 0 : 1];
        const add = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; fr.add(o); return o; };
        add(shelter, M.steel).castShadow = true; add(panes, M.glass).renderOrder = 2; add(ledGeo, M.led);
        const fascia = new THREE.MeshBasicMaterial({ map: canvasTex(760, 288, (g, W, H) => { g.fillStyle = '#123f4a'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 78px Outfit, Futura, sans-serif'; g.fillText(name, W / 2, 80, W - 40); g.fillStyle = '#f2f4f3'; g.fillRect(14, 160, W - 28, 114); g.fillStyle = hex; g.fillRect(32, 176, 82, 82); g.fillStyle = '#fff'; g.font = '800 56px Outfit, Futura, sans-serif'; g.fillText(code.replace('T', ''), 73, 220); g.fillStyle = '#16262b'; g.textAlign = 'left'; g.font = '600 46px Outfit, Futura, sans-serif'; g.fillText(`${dest}`, 138, 220, W - 170); }) });
        const totem = new THREE.MeshBasicMaterial({ map: canvasTex(216, 1160, (g, W, H) => { g.fillStyle = '#0e1214'; g.fillRect(0, 0, W, H); g.fillStyle = hex; g.beginPath(); g.roundRect(28, 30, 160, 160, 26); g.fill(); g.fillStyle = '#fff'; g.font = '800 92px Outfit, Futura, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(code, 108, 114);
            g.font = '600 26px Outfit, Futura, sans-serif'; name.split(' ').forEach((w, i) => g.fillText(w, 108, 236 + i * 30, 190)); g.fillStyle = '#050505'; g.fillRect(18, 360, 180, 210); g.fillStyle = '#ffb02e'; g.font = '700 24px ui-monospace, Menlo, monospace'; g.fillText(dest, 108, 396, 168); g.fillText('2 min', 108, 440); g.fillText('9 min', 108, 484); g.fillStyle = '#dfe6e2'; g.fillRect(18, 600, 180, 470); g.strokeStyle = hex; g.lineWidth = 7; g.beginPath(); g.moveTo(56, 630); g.lineTo(56, 1040); g.stroke(); for (let i = 0; i < 9; i++) { g.fillStyle = '#fff'; g.beginPath(); g.arc(56, 640 + i * 48, 9, 0, 7); g.fill(); g.lineWidth = 4; g.stroke(); g.fillStyle = '#56615c'; g.fillRect(78, 634 + i * 48, 60 + (i * 37) % 50, 10); } }) });
        _s.screens.push(fascia, totem);
        for (const x of [-9.6, 9.0]) { add(fasciaGeo, fascia, x, 3.05, -0.50); add(fasciaGeo, fascia, x, 3.05, -0.60).rotation.y = Math.PI; } const tt = add(totemGeo, M.steel, -7.6, 0, 0.1); tt.castShadow = true; add(faceGeo, totem, -7.6, 1.58, 0.186); const back = add(faceGeo, totem, -7.6, 1.58, 0.014); back.rotation.y = Math.PI;
        for (let i = 0; i < 9; i++) { const s = s0 + (i - 4) * 3.4 + 0.7, a = S.at(s), d = IN + 0.95 + ((i * 37) % 10) * 0.1, ax = -a.dz * side, az = a.dx * side; _s.spots.push([a.x + ax * d, a.z + az * d, Math.atan2(-ax, -az) + ((i * 53) % 10 - 5) * 0.12, TOP]); }
        st.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
        st.userData.dynamic = true; st.visible = false; root.add(st); _s.list.push({ x: q.x, z: q.z, st, cast: st.children.concat(fr.children).filter((o) => o.castShadow) });
    }
}

export function updateTramStations(hour, x, z) {
    if (!_s.led) return;
    if (Math.hypot(x - _s.x, z - _s.z) > 8) { _s.x = x; _s.z = z; for (const s of _s.list) { const d = Math.hypot(x - s.x, z - s.z); s.st.visible = d < 280; s.cast.forEach((o) => { o.castShadow = d < 80; }); } }
    const w = getDayWeights(hour), n = Math.min(1, w.night + w.golden * 0.6);
    _s.led.color.set('#fff0d6').multiplyScalar(0.8 + n * 3); for (const m of _s.screens) m.color.setScalar(0.62 + n * 0.75);
}
