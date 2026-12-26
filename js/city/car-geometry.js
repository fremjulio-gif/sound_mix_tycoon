import { THREE } from '../core/libs.js';

/**
 * Carrosseries générées par sections (loft) : capot plongeant, épaules galbées, passages de roue,
 * vitrage fuyant. Géométries partagées par le trafic instancié et le coupé du joueur.
 * Repère : +Z = avant, y = 0 au sol (décalable via `yOrigin`).
 */
const lerp = THREE.MathUtils.lerp;

function curve(keys, z) {
    if (z <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
        if (z <= keys[i][0]) {
            const t = (z - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
            return lerp(keys[i - 1][1], keys[i][1], t * t * (3 - 2 * t));
        }
    }
    return keys[keys.length - 1][1];
}

/** Relie des demi-sections [x, y] symétriques en une coque fermée à normales lisses. */
function loft(stations) {
    const pos = [], idx = [], n = stations[0].pts.length, ring = n * 2 - 1;
    stations.forEach(({ z, pts }) => {
        for (let i = 0; i < n; i++) pos.push(pts[i][0], pts[i][1], z);
        for (let i = n - 2; i >= 0; i--) pos.push(-pts[i][0], pts[i][1], z);
    });
    for (let s = 0; s < stations.length - 1; s++) {
        for (let i = 0; i < ring - 1; i++) {
            const a = s * ring + i, b = a + 1, c = a + ring, d = c + 1;
            idx.push(a, b, c, b, d, c);
        }
    }
    [0, stations.length - 1].forEach((s, end) => {
        const base = pos.length / 3, src = s * ring;
        let cy = 0;
        for (let i = 0; i < ring; i++) { const k = (src + i) * 3; pos.push(pos[k], pos[k + 1], pos[k + 2]); cy += pos[k + 1] / ring; }
        pos.push(0, cy, stations[s].z);
        for (let i = 0; i < ring - 1; i++) end ? idx.push(base + ring, base + i, base + i + 1) : idx.push(base + ring, base + i + 1, base + i);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

const SHAPES = {
    // Berline compacte du trafic
    sedan: {
        half: 0.92, len: 2.07, axle: 1.32, arch: 0.41, wheelY: 0.33, sill: 0.20,
        shoulder: [[-2.07, 0.74], [-1.7, 0.90], [-0.9, 0.93], [0.7, 0.90], [1.5, 0.80], [2.07, 0.60]],
        width: [[-2.07, 0.80], [-1.5, 0.98], [0, 1.0], [1.4, 0.98], [2.07, 0.76]],
        roof: [[-1.72, 0.88], [-0.95, 1.38], [-0.1, 1.46], [0.35, 1.38], [1.12, 0.84]], cabin: 0.79
    },
    hatch: { half: 0.88, len: 1.98, axle: 1.24, arch: 0.40, wheelY: 0.32, sill: 0.20,
        shoulder: [[-1.98, 0.84], [-1.6, 0.96], [-0.6, 0.94], [0.8, 0.90], [1.45, 0.82], [1.98, 0.62]], width: [[-1.98, 0.86], [-1.5, 0.99], [0, 1.0], [1.3, 0.98], [1.98, 0.78]],
        roof: [[-1.92, 0.98], [-1.55, 1.38], [-0.4, 1.50], [0.25, 1.44], [1.12, 0.86]], cabin: 0.77 },
    suv: { half: 0.95, len: 2.22, axle: 1.36, arch: 0.45, wheelY: 0.37, sill: 0.27,
        shoulder: [[-2.22, 0.92], [-1.8, 1.06], [-0.6, 1.06], [0.8, 1.02], [1.55, 0.96], [2.22, 0.74]], width: [[-2.22, 0.88], [-1.6, 0.99], [0, 1.0], [1.5, 0.99], [2.22, 0.82]],
        roof: [[-2.12, 1.06], [-1.75, 1.52], [-0.5, 1.66], [0.35, 1.60], [1.22, 0.98]], cabin: 0.82 },
    estate: { half: 0.92, len: 2.30, axle: 1.40, arch: 0.41, wheelY: 0.33, sill: 0.20,
        shoulder: [[-2.30, 0.82], [-1.9, 0.94], [-0.9, 0.94], [0.8, 0.90], [1.6, 0.80], [2.30, 0.60]], width: [[-2.30, 0.84], [-1.7, 0.98], [0, 1.0], [1.5, 0.98], [2.30, 0.76]],
        roof: [[-2.22, 0.94], [-1.85, 1.34], [-0.5, 1.46], [0.40, 1.40], [1.26, 0.84]], cabin: 0.79 },
    van: { half: 0.96, len: 2.42, axle: 1.52, arch: 0.42, wheelY: 0.34, sill: 0.26,
        shoulder: [[-2.42, 1.74], [-2.2, 1.90], [0.55, 1.92], [1.05, 1.60], [1.62, 1.10], [2.42, 0.86]], width: [[-2.42, 0.92], [-2.0, 0.99], [0, 1.0], [1.6, 0.98], [2.42, 0.82]],
        roof: [[0.50, 1.88], [0.78, 1.83], [1.05, 1.62], [1.66, 1.08]], cabin: 0.84 },
    // Coupé sportif du joueur : plus bas, plus large, hanches marquées
    coupe: {
        half: 1.0, len: 2.14, axle: 1.34, arch: 0.43, wheelY: 0.34, sill: 0.17,
        shoulder: [[-2.14, 0.78], [-1.75, 0.88], [-1.2, 0.87], [-0.2, 0.76], [0.8, 0.74], [1.35, 0.72], [2.14, 0.44]],
        width: [[-2.14, 0.84], [-1.4, 1.0], [-0.1, 0.93], [1.35, 0.98], [2.14, 0.74]],
        roof: [[-1.85, 0.84], [-1.0, 1.10], [-0.25, 1.21], [0.15, 1.17], [1.05, 0.70]], cabin: 0.78
    }
};

export const carShape = (kind) => SHAPES[kind];
export function buildCarBody(kind = 'sedan', yOrigin = 0, N = 44) {
    const S = SHAPES[kind], st = [];
    for (let i = 0; i <= N; i++) {
        const z = lerp(-S.len, S.len, i / N), w = S.half * curve(S.width, z), top = curve(S.shoulder, z);
        const endLift = Math.max(0, Math.abs(z) / S.len - 0.86) * 0.9;
        let low = S.sill + endLift;
        const dz = Math.abs(Math.abs(z) - S.axle);
        if (dz < S.arch) low = Math.max(low, S.wheelY + Math.sqrt(S.arch * S.arch - dz * dz));
        low = Math.min(low, top - 0.07);
        const mid = lerp(low, top, 0.55);
        st.push({ z, pts: [
            [0, low], [w * 0.66, low], [w * 0.97, low + 0.004], [w, lerp(low, top, 0.28)], [w * 0.985, mid],
            [w * 0.965, lerp(low, top, 0.8)], [w * 0.90, top - 0.012], [w * 0.74, top + 0.012], [w * 0.38, top + 0.032], [0, top + 0.038]
        ] });
    }
    const g = loft(st);
    if (yOrigin) g.translate(0, -yOrigin, 0);
    return g;
}

export function buildCarGlass(kind = 'sedan', yOrigin = 0, N = 22) {
    const S = SHAPES[kind], a = S.roof[0][0], b = S.roof[S.roof.length - 1][0], st = [];
    for (let i = 0; i <= N; i++) {
        const z = lerp(a, b, i / N), base = curve(S.shoulder, z) - 0.04, top = Math.max(base + 0.01, curve(S.roof, z)), h = top - base;
        const w = S.cabin * (1 - 0.10 * Math.pow(Math.abs((z - (a + b) / 2) / ((b - a) / 2)), 3));
        st.push({ z, pts: [[0, base], [w, base], [w - h * 0.16, base + h * 0.45], [w - h * 0.36, base + h * 0.86], [w - h * 0.55, top - h * 0.02], [w * 0.4, top + 0.012], [0, top + 0.018]] });
    }
    const g = loft(st);
    if (yOrigin) g.translate(0, -yOrigin, 0);
    return g;
}

/** Toit peint posé sur le vitrage (montants compris) : évite l'effet bulle entièrement vitrée. */
export function buildCarRoof(kind = 'sedan', yOrigin = 0) {
    const S = SHAPES[kind], a = kind === 'coupe' ? -1.25 : -1.0, b = kind === 'coupe' ? 0.12 : 0.28, st = [], N = 12;
    for (let i = 0; i <= N; i++) {
        const z = lerp(a, b, i / N), base = curve(S.shoulder, z) - 0.04, top = curve(S.roof, z), h = top - base, w = S.cabin - h * 0.44;
        st.push({ z, pts: [[0, top - 0.01], [w, top - h * 0.09], [w - 0.02, top + 0.012], [w * 0.5, top + 0.034], [0, top + 0.038]] });
    }
    const g = loft(st);
    if (yOrigin) g.translate(0, -yOrigin, 0);
    return g;
}

/** Roue pneu + jante à branches, couleurs par sommet (un seul matériau). Axe = X. */
export function buildWheel(radius = 0.34, width = 0.24, spokes = 5) {
    const pos = [], nor = [], col = [];
    const add = (geo, hex, m) => {
        const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(hex);
        if (m) g.applyMatrix4(m);
        pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
        for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
    };
    const r = radius, hw = width / 2;
    const prof = [[r * 0.66, -hw * 0.92], [r * 0.90, -hw], [r, -hw * 0.72], [r, hw * 0.72], [r * 0.90, hw], [r * 0.66, hw * 0.92]].map(([x, y]) => new THREE.Vector2(x, y));
    const toX = new THREE.Matrix4().makeRotationZ(-Math.PI / 2);
    add(new THREE.LatheGeometry(prof, 22), '#0b0c0f', toX);
    [-1, 1].forEach((s) => {
        const face = new THREE.Matrix4().makeRotationY(s * Math.PI / 2);
        add(new THREE.CircleGeometry(r * 0.68, 20), '#15171c', new THREE.Matrix4().makeTranslation(s * hw * 0.45, 0, 0).multiply(face));
        add(new THREE.RingGeometry(r * 0.60, r * 0.69, 22), '#aab0ba', new THREE.Matrix4().makeTranslation(s * hw * 0.93, 0, 0).multiply(face));
        for (let i = 0; i < spokes; i++) {
            const m = new THREE.Matrix4().makeTranslation(s * hw * 0.72, 0, 0).multiply(new THREE.Matrix4().makeRotationX(i / spokes * Math.PI * 2)).multiply(new THREE.Matrix4().makeTranslation(0, r * 0.32, 0));
            add(new THREE.BoxGeometry(hw * 0.32, r * 0.62, r * 0.15), '#b9bfc8', m);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    return g;
}

/** Deux roues d'un essieu en une seule géométrie (instanciation du trafic). */
export function buildAxle(track = 0.80, yOrigin = 0) {
    const l = buildWheel(0.33, 0.22), r = l.clone();
    l.translate(-track, 0.33 - yOrigin, 0); r.translate(track, 0.33 - yOrigin, 0);
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) {
        g.setAttribute(name, new THREE.Float32BufferAttribute([...l.attributes[name].array, ...r.attributes[name].array], size));
    }
    return g;
}
