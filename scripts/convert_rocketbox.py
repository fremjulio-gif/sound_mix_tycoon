"""
Convertit des avatars Microsoft Rocketbox (licence MIT) en habitants légers pour la ville.
Usage : Blender -b --factory-startup -P scripts/convert_rocketbox.py -- <dossier raw> <dossier sortie> <Nom_01> [<Nom_02> ...]
<raw>/<Nom>/<Nom>.fbx et <raw>/anim/*.max.fbx. Sortie : <Nom>.bin (2 niveaux de détail + animations cuites en matrices d'os).
Les textures sont assemblées à part (atlas 2x2 : corps, tête, cheveux/transparence).
"""
import bpy, sys, os, json, struct
import numpy as np
from mathutils import Matrix

A = sys.argv[sys.argv.index('--') + 1:]
RAW, OUT, NAMES = A[0], A[1], A[2:]
MAIN = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
        'L Clavicle', 'L UpperArm', 'L Forearm', 'L Hand', 'R Clavicle', 'R UpperArm', 'R Forearm', 'R Hand',
        'L Thigh', 'L Calf', 'L Foot', 'L Toe0', 'R Thigh', 'R Calf', 'R Foot', 'R Toe0']
MAIN = ['Bip01 ' + m for m in MAIN]
IDX = {n: i for i, n in enumerate(MAIN)}
CLIPS = {  # nom -> (fichier sans préfixe, images cuites, boucle fondue, durée max s)
    'walk': ('walk_neutral_01', 28, False, None), 'walk2': ({'f': 'walk_stroll_01', 'm': 'walk_cool_01'}, 28, False, None),
    'idle': ({'f': 'idle_neutral_02', 'm': 'idle_neutral_01'}, 60, True, 6.0), 'talk': ('gestic_talk_neutral_01', 90, True, 9.0), 'sit': ('sit_chair_idle_neutral_01', 50, True, 6.0)}
if os.environ.get('HERO') == '1': CLIPS['run'] = ('run_neutral_01', 24, False, None)
else: CLIPS.update({  # gestes des passants : courir pour s'écarter, regarder autour, saluer, applaudir, pianoter
    'run': ('run_neutral_01', 20, False, None), 'look': ('idle_look_around_01', 60, True, 6.0), 'wave': ('wave_01', 32, True, 4.0),
    'clap': ('claphands_01', 32, True, 4.0), 'phone': ('cell_phone_textmessage', 48, True, 6.0)})
YUP = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], float)  # Z haut -> Y haut


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    return next(o for o in new if o.type == 'ARMATURE'), [o for o in new if o.type == 'MESH']


def ortho(m):
    u, _, vt = np.linalg.svd(m[:3, :3]); r = u @ vt
    return r


def read_clip(path, frames, blend, max_s):
    """Rotations monde de chaque os + position du bassin, par image."""
    arm, _ = load(path)
    act = arm.animation_data.action
    f0, f1 = act.frame_range
    fps = bpy.context.scene.render.fps
    if max_s: f1 = min(f1, f0 + max_s * fps)
    n = frames + (12 if blend else 0)
    rows = []
    for i in range(n):
        f = f0 + (f1 - f0) * i / (frames if not blend else n)
        bpy.context.scene.frame_set(int(f), subframe=f - int(f))
        W = np.array(arm.matrix_world)
        rows.append((np.array([ortho(W @ np.array(arm.pose.bones[b].matrix)) for b in MAIN]), (W @ np.array(arm.pose.bones[MAIN[0]].matrix))[:3, 3]))
    rot = np.array([r[0] for r in rows]); hip = np.array([r[1] for r in rows])
    if blend:
        for k in range(12):  # la fin se fond dans le début : boucle sans à-coup
            t = (k + 1) / 13; i = frames + k
            m = rot[i] * (1 - t) + rot[k] * t
            rot[k] = np.array([ortho(x) for x in m]); hip[k] = hip[i] * (1 - t) + hip[k] * t
        rot, hip = rot[:frames], hip[:frames]
    drift = np.zeros(3)
    if not blend:  # la marche avance réellement : on la ramène sur place et on garde sa vitesse
        ends = []
        for f in (f0, f1):
            bpy.context.scene.frame_set(int(f)); ends.append((np.array(arm.matrix_world) @ np.array(arm.pose.bones[MAIN[0]].matrix))[:3, 3])
        drift = ends[1] - ends[0]; drift[2] = 0
        hip = hip - np.outer(np.arange(frames) / frames, drift)
    rest_hip = (np.array(arm.matrix_world) @ np.array(arm.data.bones[MAIN[0]].matrix_local))[2, 3]
    return rot, hip, (f1 - f0) / fps * (frames / n), rest_hip, drift


def main_of(bone):
    while bone and bone.name not in IDX: bone = bone.parent
    return IDX[bone.name] if bone else 0


def mesh_arrays(obj, arm, hero=None):
    dg = bpy.context.evaluated_depsgraph_get()
    me = obj.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles(); me.calc_normals_split()
    W = np.array(obj.matrix_world); N = np.linalg.inv(W[:3, :3]).T
    gmap = {g.index: main_of(arm.data.bones.get(g.name)) for g in obj.vertex_groups if arm.data.bones.get(g.name)}
    mats = [m.name.lower() for m in obj.data.materials]
    uvl = me.uv_layers.active.data
    skin = []
    for v in me.vertices:
        w = {}
        for g in v.groups:
            if g.group in gmap: w[gmap[g.group]] = w.get(gmap[g.group], 0) + g.weight
        top = sorted(w.items(), key=lambda x: -x[1])[:4] or [(0, 1.0)]
        s = sum(x[1] for x in top) or 1
        skin.append([(b, x / s) for b, x in top] + [(0, 0)] * (4 - len(top)))
    verts, out, idx = {}, [], []
    extra = []
    for tri in me.loop_triangles:
        name = mats[tri.material_index]
        ox, oy = (0, 0) if 'body' in name else ((0.5, 0) if 'head' in name else (0, 0.5))
        for li in tri.loops:
            vi = me.loops[li].vertex_index; no = me.loops[li].normal; u, v = uvl[li].uv
            u = min(max(u % 1.0 if not 0 <= u <= 1 else u, 0.002), 0.998); v = min(max(v % 1.0 if not 0 <= v <= 1 else v, 0.002), 0.998)
            key = (vi, round(no[0], 1), round(no[1], 1), round(no[2], 1), round(u, 4), round(v, 4), ox, oy)
            if key not in verts:
                p = W @ np.array([*me.vertices[vi].co, 1]); q = N @ np.array(no); q /= np.linalg.norm(q) or 1
                verts[key] = len(out)
                if hero: extra.append((hero[1][hero[0][vi][0]] if 'body' in name else 0, hero[0][vi][1]))
                out.append((p[:3], q, (ox + u * 0.5, oy + (1 - v) * 0.5), skin[vi]))
            idx.append(verts[key])
    return (out, idx, extra) if hero else (out, idx)


# --- Mode héros (HERO=1) : maillage complet, zones de vêtements, paupières et repères pour les accessoires ---
HERO = os.environ.get('HERO') == '1'
FACE = {'eyeL': 'LEye', 'eyeR': 'REye', 'lipT': 'MUpperLip', 'lipB': 'MBottomLip', 'mouL': 'LMouthCorner', 'mouR': 'RMouthCorner', 'nose': 'MNose', 'jaw': 'MJaw', 'brow': 'MMiddleEyebrow'}


def pixels(path):
    im = bpy.data.images.load(path); w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[:, :, :3]


def hero_data(obj, arm, folder):
    """Par sommet du tableau final : zone (1 torse, 2 manches, 3 pantalon, 4 chaussures, 5 taille, 0 peau/tête) et paupière."""
    me = obj.data
    me.calc_loop_triangles(); me.calc_normals_split()
    names = {g.index: g.name for g in obj.vertex_groups}
    lid = {g.index for g in obj.vertex_groups if 'EyeBlinkTop' in g.name}
    gmap = {g.index: main_of(arm.data.bones.get(g.name)) for g in obj.vertex_groups if arm.data.bones.get(g.name)}
    mats = [m.name.lower() for m in me.materials]
    body = pixels(next(os.path.join(folder, f) for f in os.listdir(folder) if f.endswith('body_color.tga')))
    h, w, _ = body.shape
    N = {n: i for i, n in enumerate(MAIN)}
    B = lambda n: N['Bip01 ' + n]
    zone = {}
    for b, z in (('Pelvis', 5), ('Spine', 5), ('Spine1', 1), ('Spine2', 1), ('Neck', 1), ('Head', 0), ('L Clavicle', 1), ('R Clavicle', 1), ('L UpperArm', 2), ('R UpperArm', 2), ('L Forearm', 2), ('R Forearm', 2), ('L Hand', 6), ('R Hand', 6),
                 ('L Thigh', 3), ('R Thigh', 3), ('L Calf', 3), ('R Calf', 3), ('L Foot', 4), ('R Foot', 4), ('L Toe0', 4), ('R Toe0', 4)): zone[B(b)] = z
    main = []
    for v in me.vertices:
        c = {}
        for g in v.groups:
            if g.group in gmap: c[gmap[g.group]] = c.get(gmap[g.group], 0) + g.weight
        main.append((max(c, key=c.get) if c else 0, sum(g.weight for g in v.groups if g.group in lid)))
    uvl = me.uv_layers.active.data
    acc = {}
    for tri in me.loop_triangles:
        if 'body' not in mats[tri.material_index]: continue
        for li in tri.loops:
            b = main[me.loops[li].vertex_index][0]; u, v = uvl[li].uv
            acc.setdefault(b, []).append(body[int(min(max(v, 0), 0.999) * h), int(min(max(u, 0), 0.999) * w)])
    med = lambda bones: [round(float(x), 4) for x in np.median(np.array([p for b in bones for p in acc.get(B(b), [[0.5, 0.5, 0.5]])]), axis=0)]
    refs = {'skin': med(['L Hand', 'R Hand']), 'torso': med(['Spine1', 'Spine2']), 'sleeve': med(['L UpperArm', 'R UpperArm']), 'pants': med(['L Thigh', 'R Thigh']), 'shoe': med(['L Foot', 'R Foot'])}
    return main, zone, mats, refs


def decimate(obj, ratio):
    for m in list(obj.modifiers): obj.modifiers.remove(m)
    m = obj.modifiers.new('d', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True
    bpy.context.view_layer.update()


def to_yup(p): return (p[0], p[2], -p[1])


clips = {}
for g in 'fm':
    clips[g] = {}
    for name, (f, frames, blend, mx) in CLIPS.items():
        reset(); file = f if isinstance(f, str) else f[g]
        clips[g][name] = read_clip(os.path.join(RAW, 'anim', f'{g}_{file}.max.fbx'), frames, blend, mx)
    if 'phone' in clips[g]:  # marcher en regardant son téléphone : jambes de la promenade, buste et bras du message
        rot, hip, dur, rest_hip, drift = clips[g]['walk2']
        mix = rot.copy(); pose = clips[g]['phone'][0]
        mix[:, IDX['Bip01 Spine1']:IDX['Bip01 R Hand'] + 1] = pose[len(pose) // 2, IDX['Bip01 Spine1']:IDX['Bip01 R Hand'] + 1]
        clips[g]['walkphone'] = (mix, hip, dur, rest_hip, drift)

for NAME in NAMES:
    g = 'f' if NAME.startswith('Female') or 'Female' in NAME else 'm'
    reset()
    arm, meshes = load(os.path.join(RAW, NAME, NAME + '.fbx'))
    obj = max(meshes, key=lambda o: len(o.data.polygons)); n0 = len(obj.data.polygons)
    AW = np.array(arm.matrix_world)
    rest = [AW @ np.array(arm.data.bones[b].matrix_local) for b in MAIN]
    restR = [ortho(r) for r in rest]; restP = np.array([r[:3, 3] for r in rest])
    parent = [-1] * len(MAIN)
    for i, b in enumerate(MAIN):
        p = arm.data.bones[b].parent
        while p and p.name not in IDX: p = p.parent
        parent[i] = IDX[p.name] if p else -1
    local = [None if parent[i] < 0 else restR[parent[i]].T @ (restP[i] - restP[parent[i]]) for i in range(len(MAIN))]
    head = {'name': NAME, 'bones': len(MAIN), 'clips': {}, 'lods': []}
    # pivot : au sol, entre les pieds
    rows, row = [], 0
    scale = None
    for cname, (rot, hip, dur, rest_hip, drift) in clips[g].items():
        k = restP[0][2] / rest_hip if rest_hip > 0.2 else 1.0
        F = len(rot)
        cx, cy = hip[:, 0].mean(), hip[:, 1].mean()
        P = np.zeros((F, len(MAIN), 3)); M = np.zeros((F, len(MAIN), 4, 4))
        for f in range(F):
            for i in range(len(MAIN)):
                P[f, i] = (np.array([(hip[f][0] - cx) * k, (hip[f][1] - cy) * k, hip[f][2] * k]) if parent[i] < 0 else P[f, parent[i]] + rot[f, parent[i]] @ local[i])
        # sol : l'orteil le plus bas du cycle repose à la même hauteur que dans la pose de repos
        toes = [IDX['Bip01 L Toe0'], IDX['Bip01 R Toe0'], IDX['Bip01 L Foot'], IDX['Bip01 R Foot']]
        dz = min((P[:, t, 2] - restP[t][2]).min() for t in toes); P[:, :, 2] -= dz
        for f in range(F):
            for i in range(len(MAIN)):
                S = np.eye(4); R = rot[f, i] @ restR[i].T; S[:3, :3] = R; S[:3, 3] = P[f, i] - R @ restP[i]
                M[f, i] = YUP @ S @ np.linalg.inv(YUP)
        speed = float(np.linalg.norm(drift)) * k / dur
        head['clips'][cname] = {'row': row, 'frames': F, 'dur': round(dur, 3), 'speed': round(speed, 3)}
        if cname == 'walk': print('  avance', np.round(drift, 2))
        rows.append(M[:, :, :3, :].reshape(F, -1)); row += F
    head['rows'] = row
    anim = np.concatenate(rows).astype(np.float16)
    blobs = []
    if HERO:
        folder = os.path.join(RAW, NAME); hd = hero_data(obj, arm, folder)
        V, I, X = mesh_arrays(obj, arm, hd)
        pos = np.array([to_yup(v[0]) for v in V], np.float32); nor = np.array([[*to_yup(v[1]), 0] for v in V])
        hb = IDX['Bip01 Head']
        hp = pos[[i for i, v in enumerate(V) if v[3][0][0] == hb and v[3][0][1] > 0.85]]
        head['refs'] = hd[3]
        head['marks'] = {k: [round(float(x), 4) for x in to_yup((AW @ np.array(arm.data.bones['Bip01 ' + b].matrix_local))[:3, 3])] for k, b in {**FACE, 'head': 'Head', 'neck': 'Neck', 'chest': 'Spine2', 'handL': 'L Hand', 'foreL': 'L Forearm', 'handR': 'R Hand', 'foreR': 'R Forearm'}.items()}
        head['skull'] = [[round(float(x), 4) for x in hp.min(0)], [round(float(x), 4) for x in hp.max(0)]]
        head['height'] = round(float(pos[:, 1].max()), 3); head['lods'].append({'verts': len(V), 'index': len(I)})
        data = b''
        for b in (pos, np.round(nor * 127).astype(np.int8), np.round(np.array([v[2] for v in V]) * 65535).astype(np.uint16), np.array([[b for b, _ in v[3]] for v in V], np.uint8),
                  np.round(np.array([[w for _, w in v[3]] for v in V]) * 255).astype(np.uint8), np.array([[z, round(min(1, l) * 255), 0, 0] for z, l in X], np.uint8), np.array(I, np.uint16), anim):
            data += b.tobytes(); data += b'\0' * (-len(data) % 4)
        h = json.dumps(head).encode(); h += b' ' * (-len(h) % 4)
        with open(os.path.join(OUT, NAME + '.bin'), 'wb') as f: f.write(struct.pack('<I', len(h)) + h + data)
        print('OK', NAME, head['height'], head['lods'], head['refs'], head['skull'], head['marks'], (len(data) + len(h)) // 1024, 'Ko')
        continue
    for target in (3400, 620):
        decimate(obj, min(1.0, target / n0))
        V, I = mesh_arrays(obj, arm)
        pos = np.array([to_yup(v[0]) for v in V], np.float32); nor = np.array([[*to_yup(v[1]), 0] for v in V])
        blobs.append((np.round(pos * 8000).astype(np.int16), np.round(nor * 127).astype(np.int8), np.round(np.array([v[2] for v in V]) * 65535).astype(np.uint16),
                      np.array([[b for b, _ in v[3]] for v in V], np.uint8), np.round(np.array([[w for _, w in v[3]] for v in V]) * 255).astype(np.uint8), np.array(I, np.uint16)))
        head['lods'].append({'verts': len(V), 'index': len(I)}); assert len(V) < 65536
    head['height'] = round(float(pos[:, 1].max()), 3)
    data = b''
    for b in [a for bl in blobs for a in ((np.pad(bl[0], ((0, 0), (0, 1))),) + bl[1:])] + [anim]:
        data += b.tobytes(); data += b'\0' * (-len(data) % 4)
    h = json.dumps(head).encode(); h += b' ' * (-len(h) % 4)
    with open(os.path.join(OUT, NAME + '.bin'), 'wb') as f: f.write(struct.pack('<I', len(h)) + h + data)
    print('OK', NAME, head['height'], head['lods'], {k: (v['dur'], v['speed']) for k, v in head['clips'].items()}, os.path.getsize(os.path.join(OUT, NAME + '.bin')) // 1024, 'Ko')
