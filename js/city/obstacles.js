/**
 * Tout ce qu'on ne traverse pas à Bounce City : emprises exactes des immeubles (avec leur hauteur, pour la caméra),
 * et petits obstacles ronds (arbres, poteaux, kiosques...). Rangés par cases pour ne tester que le voisinage.
 */
const CELL = 24, _o = { polys: new Map(), circles: new Map(), ready: false, stamp: 0, loading: null };
const key = (i, j) => (i + 512) * 1024 + (j + 512);

function store(map, item, x0, z0, x1, z1) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = key(i, j); let c = map.get(k); if (!c) map.set(k, c = []); c.push(item); }
}
function collect(map, x0, z0, x1, z1, out) {
    const s = ++_o.stamp;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const c = map.get(key(i, j)); if (c) for (const it of c) if (it.stamp !== s) { it.stamp = s; out.push(it); } }
    return out;
}

export function loadBuildingObstacles() {
    return (_o.loading ||= fetch('./assets/nantes/colliders.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then((list) => {
        for (const d of list) {
            const p = new Float32Array(d.length - 1); let minX = 1e9, minZ = 1e9, maxX = -1e9, maxZ = -1e9;
            for (let i = 0; i < p.length; i += 2) { const x = d[i + 1] / 10, z = d[i + 2] / 10; p[i] = x; p[i + 1] = z; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
            store(_o.polys, { p, top: d[0] / 10, minX, minZ, maxX, maxZ, stamp: 0 }, minX, minZ, maxX, maxZ);
        }
        _o.ready = true;
    }).catch((err) => console.warn('[Obstacles] emprises exactes indisponibles, collisions des tuiles conservées :', err)));
}
export const buildingObstaclesReady = () => _o.ready;

/** Obstacle rond : rayon r, hauteur utile h (au-delà, la caméra passe par-dessus). */
export function addCircle(x, z, r, h = 2.4) { const c = { x, z, r, h, stamp: 0 }; store(_o.circles, c, x - r, z - r, x + r, z + r); return c; }

export const buildingsNear = (x0, z0, x1, z1, out = []) => collect(_o.polys, x0, z0, x1, z1, out);
export const circlesNear = (x0, z0, x1, z1, out = []) => collect(_o.circles, x0, z0, x1, z1, out);
