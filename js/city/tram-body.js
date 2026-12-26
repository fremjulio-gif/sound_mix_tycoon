import { THREE } from '../core/libs.js';
import { setupMaterialForCsm } from './city-postfx.js';

/**
 * Carrosserie du tramway d'après photos du nouveau tram nantais (Alstom Citadis X05) : vert sapin métallisé, nez et montants
 * blancs en biais, grandes baies sombres, points hexagonaux lumineux. Géométrie et matériaux standard uniquement (images
 * peintes au canvas, baies découpées par la transparence) : aucun shader spécial susceptible de ne pas compiler.
 * Repère d'une caisse : +Z = avant, y = 0 au rail. `b` = distance à l'extrémité avant de la caisse.
 */
export const HALF = 1.2, TOP = 3.45, BOW = 0.58;
export const rake = (y) => 0.85 * Math.max(0, Math.min(1, (y - 0.55) / 2.9)) + Math.max(0, 0.55 - y) * 0.35 + 0.30 * Math.pow(Math.max(0, (y - 3.0) / 0.45), 2);
/** Portes (b du centre) : caisse à portes et cabines. */
export const doorsOf = (k, L) => k === 1 ? [L / 2 - 2.1, L / 2 + 2.1] : (k >= 2 ? [4.75, 7.55] : []);
const YS = [0.20, 0.34, 0.55, 0.80, 1.05, 1.30, 1.60, 1.90, 2.20, 2.45, 2.60, 2.75, 2.85, 2.95, 3.05, 3.13, 3.20, 3.27, 3.32, 3.37, 3.40, 3.43, 3.45];
export function halfWidth(y) {
    const P = [[0.20, 1.10], [0.34, 1.185], [0.55, 1.2], [2.60, 1.2], [2.85, 1.175], [3.05, 1.10], [3.20, 0.97], [3.32, 0.78], [3.40, 0.52], [3.44, 0.26], [3.45, 0]];
    for (let i = 1; i < P.length; i++) if (y <= P[i][0]) { const t = (y - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t; }
    return 0;
}

function grid(rows, cols, point, flip) {
    const p = [], u = [], ix = [];
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { const q = point(r, c); p.push(q[0], q[1], q[2]); u.push(q[3], q[4]); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1; if (flip) ix.push(a, d, b, b, d, e); else ix.push(a, b, d, b, e, d); }
    return { p, u, ix };
}
function join(list) {
    const p = [], u = [], ix = []; for (const g of list) { const o = p.length / 3; p.push(...g.p); u.push(...g.u); for (const i of g.ix) ix.push(o + i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
/** Les deux flancs (et le galbe du toit) : uv = (abscisse le long de la caisse, hauteur). */
function sideGeometry(L, cab) {
    return join([1, -1].map((s) => grid(YS.length - 1, 8, (r, c) => { const y = YS[r], end = cab ? L / 2 - rake(y) - BOW : L / 2, z = -L / 2 + (end + L / 2) * c / 8; return [s * halfWidth(y), y, z, (z + L / 2) / L, y / TOP]; }, s > 0)));
}
/** Face bombée de la cabine : uv = (largeur, hauteur). */
function noseGeometry(L) {
    const N = 28;
    return join([grid(YS.length - 1, N, (r, c) => { const y = YS[r], hw = halfWidth(y), th = (0.5 - c / N) * Math.PI, sn = Math.sin(th), cs = Math.cos(th), t = 1 - 2 * c / N; return [hw * Math.sign(sn) * Math.pow(Math.abs(sn), 0.72), y, L / 2 - rake(y) - BOW + BOW * Math.pow(Math.max(0, cs), 0.95) * (0.35 + 0.65 * hw / HALF), (t + 1) / 2, y / TOP]; }, true)]);
}

// --- Peinture ----------------------------------------------------------------------------------------------------------------
const GREEN = '#1a4c40', DARK = '#0c2a23', WHITE = '#eef0ee', BLACK = '#0a0c0d';
function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
const rrect = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); };
const poly = (g, P) => { g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };

/** Baies d'un flanc, en mètres : rectangles {b0,b1,y0,y1,r} ou polygone {P}. */
function sideOpenings(kind, L) {
    const win = (b0, b1) => ({ b0, b1, y0: 1.06, y1: 2.70, r: 0.10 }), door = (c) => ({ b0: c - 0.66, b1: c + 0.66, y0: 0.38, y1: 2.73, r: 0.07, door: true });
    if (kind === 0) return [win(0.29, 2.35), win(2.55, 4.61)];
    if (kind === 1) return [win(L / 2 - 1.22, L / 2 + 1.22), ...doorsOf(1, L).map(door)];
    // cabine : vitre latérale en parallélogramme, deux portes et une baie entre elles
    return [{ P: [[1.72, 1.46], [2.90, 1.46], [3.52, 2.78], [2.30, 2.78]] }, ...doorsOf(kind, L).map(door), win(5.55, 6.75)];
}
function sideTextures(kind, L, whiteRoof) {
    const ppm = 170, W = L * ppm, H = TOP * ppm, X = (b) => (L - b) / L * W, Y = (y) => (1 - y / TOP) * H;
    const open = sideOpenings(kind, L), path = (g, o) => { if (o.P) poly(g, o.P.map(([b, y]) => [X(b), Y(y)])); else rrect(g, X(o.b1), Y(o.y1), X(o.b0) - X(o.b1), Y(o.y0) - Y(o.y1), o.r * ppm); };
    const color = canvas(W, H), g = color.getContext('2d');
    const gr = g.createLinearGradient(0, Y(2.9), 0, Y(0.3)); gr.addColorStop(0, DARK); gr.addColorStop(0.18, GREEN); gr.addColorStop(0.85, GREEN); gr.addColorStop(1, DARK); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // toit, bandeau sombre au-dessus des baies, pli de tôle, bas de caisse
    g.fillStyle = whiteRoof ? WHITE : '#22302c'; g.fillRect(0, 0, W, Y(2.86));
    g.fillStyle = BLACK; g.fillRect(0, Y(2.86), W, Y(2.74) - Y(2.86));
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, Y(0.99), W, 0.014 * ppm); g.fillStyle = 'rgba(255,255,255,0.09)'; g.fillRect(0, Y(0.975), W, 0.008 * ppm);
    g.fillStyle = BLACK; g.fillRect(0, Y(0.34), W, H - Y(0.34));
    g.fillStyle = 'rgba(0,0,0,0.45)'; for (const b of [0.06, L - 0.06]) g.fillRect(X(b) - 1, Y(2.86), 3, Y(0.34) - Y(2.86));
    if (kind >= 2) {
        // cadre blanc de la cabine : grand panneau bas au bord arrière incliné, montant derrière la vitre, raccord au toit
        g.fillStyle = WHITE; poly(g, [[-0.1, 3.5], [3.95, 3.5], [3.95, 2.82], [3.72, 2.82], [3.05, 1.40], [2.35, 0.30], [-0.1, 0.30]].map(([b, y]) => [X(b), Y(y)])); g.fill();
        g.fillStyle = BLACK; g.fillRect(X(2.35), Y(0.34), W - X(2.35), H - Y(0.34));
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(1.55), Y(1.36)); g.lineTo(X(3.0), Y(1.36)); g.stroke();
    }
    // joints des vitrages, puis découpe
    g.strokeStyle = BLACK; g.lineWidth = 0.11 * ppm; g.lineJoin = 'round'; for (const o of open) { path(g, o); g.stroke(); }
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; for (const o of open) { path(g, o); g.fill(); } g.globalCompositeOperation = 'source-over';
    const mask = canvas(W / 2, H / 2), inv = canvas(W / 2, H / 2);
    for (const [c, bg, fg] of [[mask, '#000', '#fff'], [inv, '#fff', '#000']]) { const m = c.getContext('2d'); m.fillStyle = bg; m.fillRect(0, 0, c.width, c.height); m.scale(0.5, 0.5); m.fillStyle = fg; for (const o of open) { path(m, o); m.fill(); } }
    return { map: tex(color), mask: tex(mask, false), inv: tex(inv, false) };
}
/** Face avant ou arrière : points hexagonaux blancs ou rouges, liseré lumineux à la couleur de la ligne. */
function noseTextures(rear, accent) {
    const W = 720, H = 860, X = (t) => (t + 1) / 2 * W, Y = (y) => (1 - y / TOP) * H, color = canvas(W, H), g = color.getContext('2d'), led = canvas(W, H), e = led.getContext('2d');
    e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
    g.fillStyle = WHITE; g.fillRect(0, 0, W, H);                                    // montants et casquette blancs
    g.fillStyle = BLACK; g.fillRect(0, Y(0.34), W, H - Y(0.34));                      // jupe
    const gr = g.createLinearGradient(0, Y(0.72), 0, Y(0.34)); gr.addColorStop(0, '#2a6456'); gr.addColorStop(0.45, GREEN); gr.addColorStop(1, DARK); g.fillStyle = gr; g.fillRect(0, Y(0.72), W, Y(0.34) - Y(0.72));
    g.fillStyle = GREEN; poly(g, [[X(-0.90), Y(1.20)], [X(0.90), Y(1.20)], [X(0.86), Y(1.38)], [X(-0.86), Y(1.38)]]); g.fill();
    // panneau noir des points
    g.fillStyle = BLACK; rrect(g, X(-0.91), Y(1.23), X(0.91) - X(-0.91), Y(0.70) - Y(1.23), 26); g.fill();
    const sx = 0.105 / 1.45, sy = 0.088; let row = 0;
    for (let y = 0.77; y < 1.17; y += sy, row++) for (let t = -0.84 + (row % 2) * sx / 2; t <= 0.85; t += sx) {
        const r = (0.012 + 0.031 * Math.pow(Math.abs(t), 1.6)) * H / TOP, hex = (c, col, k = 1) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 6; i++) c.lineTo(X(t) + Math.cos(i * 1.0472) * r * k, Y(y) + Math.sin(i * 1.0472) * r * k); c.closePath(); c.fill(); };
        hex(g, rear ? '#7a0d10' : '#d9dee0'); hex(e, rear ? '#ff1a10' : '#fff6e2');
    }
    // pare-brise : bord noir, coins arrondis, sommet cintré
    const glass = (m) => { m.beginPath(); m.moveTo(X(-0.83), Y(1.38)); m.lineTo(X(0.83), Y(1.38)); m.quadraticCurveTo(X(0.87), Y(2.3), X(0.80), Y(2.98)); m.quadraticCurveTo(X(0.77), Y(3.12), X(0.64), Y(3.14)); m.quadraticCurveTo(X(0), Y(3.24), X(-0.64), Y(3.14)); m.quadraticCurveTo(X(-0.77), Y(3.12), X(-0.80), Y(2.98)); m.quadraticCurveTo(X(-0.87), Y(2.3), X(-0.83), Y(1.38)); m.closePath(); };
    g.strokeStyle = BLACK; g.lineWidth = 26; g.lineJoin = 'round'; glass(g); g.stroke();
    g.globalCompositeOperation = 'destination-out'; glass(g); g.fill(); g.globalCompositeOperation = 'source-over';
    for (const [c, col] of [[g, accent], [e, accent]]) { c.strokeStyle = col; c.lineWidth = 13; c.lineCap = 'round'; c.beginPath(); c.moveTo(X(-0.72), Y(3.14)); c.quadraticCurveTo(X(0), Y(3.35), X(0.72), Y(3.14)); c.stroke(); }
    const mask = canvas(W / 2, H / 2), inv = canvas(W / 2, H / 2);
    for (const [c, bg, fg] of [[mask, '#000', '#fff'], [inv, '#fff', '#000']]) { const m = c.getContext('2d'); m.fillStyle = bg; m.fillRect(0, 0, c.width, c.height); m.scale(0.5, 0.5); m.fillStyle = fg; glass(m); m.fill(); }
    return { map: tex(color), mask: tex(mask, false), inv: tex(inv, false), led: tex(led) };
}

// --- Matériaux -----------------------------------------------------------------------------------------------------------------
const _c = new Map(), _mats = { far: [], inner: [], glass: [], front: [], rear: [] };
const cached = (k, f) => { if (!_c.has(k)) _c.set(k, f()); return _c.get(k); };
function surface(t, extra = {}, windscreen = false) {
    const near = new THREE.MeshPhysicalMaterial({ map: t.map, roughness: 0.22, metalness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.08, alphaTest: 0.5, alphaToCoverage: true, ...extra });
    const far = new THREE.MeshPhysicalMaterial({ map: t.map, roughness: 0.22, metalness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.08, ...extra });
    if (!t.led) { far.emissive = new THREE.Color('#ffd9a0'); far.emissiveMap = t.mask; far.emissiveIntensity = 0; _mats.far.push(far); }
    const inner = new THREE.MeshStandardMaterial({ color: '#b9bfbc', roughness: 0.75, side: THREE.BackSide, alphaMap: t.inv, alphaTest: 0.5, emissive: '#b9bfbc', emissiveIntensity: 0.1 });
    const glass = new THREE.MeshStandardMaterial({ color: '#05100d', roughness: 0.04, metalness: 0.1, transparent: true, depthWrite: false, alphaMap: t.mask, alphaTest: 0.02, opacity: windscreen ? 0.88 : 0.88, envMapIntensity: 1.2 });
    glass.userData.windscreen = windscreen; _mats.glass.push(glass); _mats.inner.push(inner);
    [near, far, inner].forEach(setupMaterialForCsm);
    return { near, far, inner, glass };
}

/**
 * Pièces de carrosserie d'une caisse : { geo, near, far, inner, glass }.
 * kind 0 baies, 1 portes, 2 cabine avant, 3 cabine arrière (caisse retournée par l'appelant).
 */
export function bodyParts(kind, L, whiteRoof, accent) {
    const cab = kind >= 2, k = cab ? 2 : kind, sideKey = `side${k}${cab || whiteRoof ? 'w' : ''}`;
    const side = cached(sideKey, () => ({ geo: cached(`sg${k}`, () => sideGeometry(L, cab)), ...surface(sideTextures(k, L, cab || whiteRoof)) }));
    const out = [side];
    if (cab) out.push(cached(`nose${kind}${accent}`, () => { const t = noseTextures(kind === 3, accent), s = surface(t, { emissive: '#ffffff', emissiveMap: t.led, emissiveIntensity: 1 }, true); _mats[kind === 3 ? 'rear' : 'front'].push(s.near, s.far); return { geo: cached('ng', () => noseGeometry(L)), ...s }; }));
    return out;
}

/** Éclairage selon l'heure ; `brake` : 0..1 pour les feux arrière. */
export function setBodyLight(night, brake) {
    for (const m of _mats.far) m.emissiveIntensity = night * 0.55;
    for (const m of _mats.inner) m.emissiveIntensity = 0.08 + night * 0.42;
    for (const m of _mats.glass) m.opacity = (m.userData.windscreen ? 0.87 : 0.88) - night * (m.userData.windscreen ? 0.40 : 0.32);
    for (const m of _mats.front) m.emissiveIntensity = 0.7 + night * 2.6;
    for (const m of _mats.rear) m.emissiveIntensity = 0.55 + night * 1.2 + brake * 2.2;
}
