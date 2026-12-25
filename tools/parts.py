# 從 Blender 的 Human Base Meshes 取出男女兩尊積木人偶的零件，寫成 JSON 給 tools/figure.mjs
# 用法：blender -b human_base_meshes_bundle.blend -P tools/parts.py -- 輸出.json
# 來源：https://download.blender.org/demo/asset-bundles/human-base-meshes/（1.4.1，CC0）
import bpy, json, re, sys
import numpy as np

BONES = ['pelvis', 'belly', 'chest', 'neck', 'head', 'shoulder', 'arm_upper', 'arm_lower', 'hand', 'leg_upper', 'leg_lower', 'foot']
SKIP = ('eye', )          # 眼睛和眼皮不要，臉只留大的形
scene = bpy.data.scenes.new('export')
bpy.context.window.scene = scene


def name_of(o):
    n = re.sub(r'^GEO-|_(male|female)|_primitive|_realistic|\.005', '', o.name)
    return n.replace('teo_', 'toe_')


def world(v): return [v[0], v[2], -v[1]]      # 換成 y 朝上、面向 +z；人偶的左手在 +x


def grab(sex):
    parts, heads = {}, {}
    source = [o for o in bpy.data.objects if o.type == 'MESH' and 'primitive' in o.name and 'realistic' in o.name and ('female' in o.name) == (sex == 'female')]
    middle = next(o for o in source if 'pelvis' in o.name).matrix_world.translation.x
    for o in source:
        n = name_of(o)
        if any(k in n for k in SKIP): continue
        c = bpy.data.objects.new(n, o.data.copy())
        m = c.modifiers.new('s', 'SUBSURF')
        m.levels = 1
        scene.collection.objects.link(c)
        bpy.context.view_layer.update()
        mesh = c.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        W = o.matrix_world.copy()
        W.translation.x -= middle
        points = [world(W @ v.co) for v in mesh.vertices]
        flip = W.determinant() < 0
        faces = [list(p.vertices)[::-1] if flip else list(p.vertices) for p in mesh.polygons]
        side = n[-2:] if n[-2:] in ('.L', '.R') else ''
        base = n[:-2] if side else n
        bone = base if base in BONES else 'hand' if base.startswith(('finger', 'thumb')) else 'foot' if base.startswith('toe') else 'chest' if base == 'breasts' else 'head'
        parts[n] = {'name': n, 'bone': bone + (side if bone not in ('pelvis', 'belly', 'chest', 'neck', 'head') else ''), 'pivot': world(W.translation), 'points': points, 'faces': faces}
        if base == 'head': heads = np.array([world(W @ v.co) for v in o.data.vertices])
        bpy.data.objects.remove(c)
    return parts, heads


male, a = grab('male')
female, b = grab('female')

# 女性那尊沒有鼻子和耳朵，把男性的照頭型的比例搬過去。兩個頭的頂點是一一對應的
fit = np.linalg.lstsq(np.c_[a, np.ones(len(a))], b, rcond=None)[0]
for n in ('nose', 'nose_bridge', 'ear.L', 'ear.R'):
    move = lambda p: (np.r_[p, 1] @ fit).tolist()
    female[n] = {**male[n], 'points': [move(p) for p in male[n]['points']], 'pivot': move(male[n]['pivot'])}


def tidy(parts): return [{**p, 'pivot': [round(v, 5) for v in p['pivot']], 'points': [[round(v, 5) for v in q] for q in p['points']]} for p in parts.values()]


with open(sys.argv[sys.argv.index('--') + 1], 'w') as f:
    json.dump({'male': tidy(male), 'female': tidy(female)}, f)
for s, ps in (('male', male), ('female', female)):
    print('零件', s, len(ps), '頂點', sum(len(p['points']) for p in ps.values()), '面', sum(len(p['faces']) for p in ps.values()), '邊數', sorted({len(f) for p in ps.values() for f in p['faces']}))
