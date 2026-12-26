import { THREE } from '../core/libs.js';

/**
 * Réduction du coût CPU/GPU de la ville, sans changer l'image :
 * - batchStaticMeshes : fusionne les petits meshes opaques immobiles par matériau et par cellule.
 * - registerInstancedLod : ne garde que les instances (arbres, lampadaires...) proches du joueur,
 *   et sépare celles qui projettent une ombre de celles qui sont trop loin pour ça.
 */

const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _v = new THREE.Vector3();

function isDynamic(obj, root) {
    for (let o = obj; o && o !== root; o = o.parent) if (o.userData && o.userData.dynamic) return true;
    return false;
}

function isBatchable(o) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length > 0 || !o.visible) return false;
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent || o.renderOrder !== 0) return false;
    const g = o.geometry;
    if (!g || !g.attributes.position || !g.attributes.normal || g.morphAttributes?.position) return false;
    const r = g.drawRange;
    return r.start === 0 && r.count === Infinity;
}

function mergeInto(list, toLocal) {
    let vCount = 0, iCount = 0, withColor = false;
    for (const o of list) {
        const g = o.geometry;
        vCount += g.attributes.position.count;
        iCount += g.index ? g.index.count : g.attributes.position.count;
        if (o.material.vertexColors && g.attributes.color) withColor = true;
    }
    const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
    const col = withColor ? new Float32Array(vCount * 3).fill(1) : null;
    const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
    let vo = 0, io = 0;
    for (const o of list) {
        const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, c = g.attributes.color;
        _m.multiplyMatrices(toLocal, o.matrixWorld);
        _nm.getNormalMatrix(_m);
        const flip = _m.determinant() < 0;
        for (let i = 0; i < p.count; i++) {
            const k = (vo + i) * 3;
            _v.fromBufferAttribute(p, i).applyMatrix4(_m); pos[k] = _v.x; pos[k + 1] = _v.y; pos[k + 2] = _v.z;
            _v.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize(); nor[k] = _v.x; nor[k + 1] = _v.y; nor[k + 2] = _v.z;
            if (t) { uv[(vo + i) * 2] = t.getX(i); uv[(vo + i) * 2 + 1] = t.getY(i); }
            if (col && c) { col[k] = c.getX(i); col[k + 1] = c.getY(i); col[k + 2] = c.getZ(i); }
        }
        const cnt = g.index ? g.index.count : p.count;
        for (let i = 0; i < cnt; i += 3) {
            const a = g.index ? g.index.getX(i) : i, b = g.index ? g.index.getX(i + 1) : i + 1, d = g.index ? g.index.getX(i + 2) : i + 2;
            idx[io + i] = vo + a; idx[io + i + 1] = vo + (flip ? d : b); idx[io + i + 2] = vo + (flip ? b : d);
        }
        vo += p.count; io += cnt;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
}

/**
 * Fusionne les descendants statiques de `group` dans son repère local.
 * Un sous-arbre marqué userData.dynamic = true est laissé intact.
 */
export function batchStaticMeshes(group, cell = 140) {
    if (!group) return { before: 0, after: 0 };
    group.updateWorldMatrix(true, true);
    _inv.copy(group.matrixWorld).invert();
    const toLocal = _inv.clone();
    const buckets = new Map();
    group.traverseVisible((o) => {
        if (o === group || !isBatchable(o) || isDynamic(o, group)) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        _v.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld);
        if (!Number.isFinite(_v.x + _v.z)) return;
        const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${Math.floor(_v.x / cell)}|${Math.floor(_v.z / cell)}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(o);
    });
    let before = 0, after = 0;
    for (const list of buckets.values()) {
        if (list.length < 2) continue;
        const merged = new THREE.Mesh(mergeInto(list, toLocal), list[0].material);
        merged.castShadow = list[0].castShadow;
        merged.receiveShadow = list[0].receiveShadow;
        merged.name = 'Batched';
        before += list.length; after++;
        for (const o of list) o.parent.remove(o);
        group.add(merged);
    }
    return { before, after };
}

// ---------------------------------------------------------------------------
const _lods = [];
let _lastX = Infinity, _lastZ = Infinity, _lastDist = 0;

function makeTwin(inst) {
    const far = new THREE.InstancedMesh(inst.geometry, inst.material, inst.instanceMatrix.count);
    if (inst.instanceColor) far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(inst.instanceColor.array.length), 3);
    far.castShadow = false;
    far.receiveShadow = inst.receiveShadow;
    far.frustumCulled = false;
    far.renderOrder = inst.renderOrder;
    far.name = `${inst.name || 'Inst'}_Far`;
    far.count = 0;
    inst.parent.add(far);
    return far;
}

export function registerInstancedLod(inst, radius, shadowRadius = 0) {
    if (!inst || !inst.isInstancedMesh || inst.userData.lodRegistered) return;
    inst.userData.lodRegistered = true;
    const n = inst.count;
    inst.frustumCulled = false;
    _lods.push({
        inst, radius, shadowRadius, n,
        mats: inst.instanceMatrix.array.slice(0, n * 16),
        cols: inst.instanceColor ? inst.instanceColor.array.slice(0, n * 3) : null,
        far: inst.castShadow && shadowRadius > 0 && shadowRadius < radius ? makeTwin(inst) : null
    });
    _lastX = Infinity;
}

/** Règle par défaut : plus l'objet est petit à l'écran, plus il disparaît tôt. */
export function registerAllInstanced(root) {
    const list = [];
    root.children.forEach(o => { if (o.isInstancedMesh && o.count > 12) list.push(o); });
    for (const inst of list) {
        if (!inst.geometry.boundingSphere) inst.geometry.computeBoundingSphere();
        const r = inst.geometry.boundingSphere.radius;
        const auto = r < 0.35 ? 95 : (r < 0.8 ? 130 : (r < 1.6 ? 190 : (r < 3.2 ? 300 : 480)));
        const radius = inst.userData.lodRadius || auto;
        registerInstancedLod(inst, radius, Math.min(inst.userData.lodShadow || 110, radius));
    }
}

export function updateInstancedLods(x, z, distMul = 1) {
    if (_lods.length === 0) return;
    if (Math.hypot(x - _lastX, z - _lastZ) < 9 && distMul === _lastDist) return;
    _lastX = x; _lastZ = z; _lastDist = distMul;
    for (const L of _lods) {
        // +9 m : marge couvrant le déplacement toléré entre deux tris
        const r2 = Math.pow(L.radius * distMul + 9, 2), s2 = L.far ? Math.pow(L.shadowRadius * Math.min(1, distMul) + 9, 2) : Infinity;
        const src = L.mats, a = L.inst.instanceMatrix.array, b = L.far ? L.far.instanceMatrix.array : null;
        const ca = L.cols ? L.inst.instanceColor.array : null, cb = L.cols && L.far ? L.far.instanceColor.array : null;
        let na = 0, nb = 0;
        for (let i = 0; i < L.n; i++) {
            const o = i * 16, dx = src[o + 12] - x, dz = src[o + 14] - z, d2 = dx * dx + dz * dz;
            if (d2 > r2) continue;
            const near = d2 <= s2;
            const dst = near ? a : b, k = near ? na++ : nb++;
            for (let j = 0; j < 16; j++) dst[k * 16 + j] = src[o + j];
            if (L.cols) { const c = near ? ca : cb; c[k * 3] = L.cols[i * 3]; c[k * 3 + 1] = L.cols[i * 3 + 1]; c[k * 3 + 2] = L.cols[i * 3 + 2]; }
        }
        L.inst.count = na; L.inst.visible = na > 0; L.inst.instanceMatrix.needsUpdate = true;
        if (ca) L.inst.instanceColor.needsUpdate = true;
        if (L.far) { L.far.count = nb; L.far.visible = nb > 0; L.far.instanceMatrix.needsUpdate = true; if (cb) L.far.instanceColor.needsUpdate = true; }
    }
}
