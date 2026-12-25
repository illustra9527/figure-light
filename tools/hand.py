# 從 Blender 的 Human Base Meshes 1.4.1（CC0）取出掃描的手，放進骨架，算出每一點跟著哪塊骨頭走
# 用法：blender -b human_base_meshes_bundle.blend -P tools/hand.py -- 輸出.json
# 手的座標：x 往拇指（右手）、y 往指尖、z 是掌心朝的方向，公釐
import bpy, json, sys
from mathutils import Vector

# 關節量自模型：沿著每根手指切片，看中線在哪裡轉彎、手背哪裡突起
CHAINS = {
    'meta2': [(8, 28, 2), (32, 100, -3)], 'meta3': [(4, 28, 0), (9, 102, -3)], 'meta4': [(-1, 28, 1), (-12, 97, -2)], 'meta5': [(-6, 28, 3), (-31, 90, 4)],
    'index': [(32, 100, -3), (46.8, 147.5, 1), (51.2, 171, 8), (53.7, 189, 12)],
    'middle': [(9, 102, -3), (15, 156, 0), (17, 183, 9.3), (18.3, 204, 13)],
    'ring': [(-12, 97, -2), (-13.7, 147, 4), (-12.7, 173, 15), (-12, 193, 20)],
    'pinky': [(-31, 90, 4), (-42.3, 126, 11), (-48.2, 145, 16), (-50.7, 166, 20.5)],
    'thumb': [(28, 30, 9), (57, 62, 18), (79, 95, 24), (93, 110, 23.7)],
    'arm': [(2, -78, -3), (3, 12, 1)], 'palm': [(3, 12, 1), (4, 28, 1)],
}
put = lambda p: Vector((p[0], p[2], -p[1])) / 1000                       # 換回模型的座標
back = lambda v: [round(v.x * 1000, 3), round(-v.z * 1000, 3), round(v.y * 1000, 3)]

source = bpy.data.objects['Hand  - Realistic']
scene = bpy.data.scenes.new('hand'); bpy.context.window.scene = scene
for m in source.modifiers: m.levels = m.total_levels
copy = source.copy(); scene.collection.objects.link(copy); copy.location = (0, 0, 0)
bpy.context.view_layer.update()
mesh = bpy.data.meshes.new_from_object(copy.evaluated_get(bpy.context.evaluated_depsgraph_get()))
bpy.data.objects.remove(copy)
hand = bpy.data.objects.new('hand', mesh); scene.collection.objects.link(hand)

rig = bpy.data.objects.new('rig', bpy.data.armatures.new('rig')); scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
for name, line in CHAINS.items():
    for k, (a, b) in enumerate(zip(line, line[1:])):
        bone = rig.data.edit_bones.new(name if len(line) == 2 else f'{name}{k + 1}'); bone.head = put(a); bone.tail = put(b)
bpy.ops.object.mode_set(mode='OBJECT')
hand.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

names = [g.name for g in hand.vertex_groups]
out = {
    'points': [back(v.co) for v in mesh.vertices], 'faces': [list(p.vertices) for p in mesh.polygons], 'chains': CHAINS,
    'weights': [{names[g.group]: round(g.weight, 4) for g in v.groups if g.weight > 1e-3} for v in mesh.vertices],
}
bare = sum(1 for w in out['weights'] if not w)
json.dump(out, open(sys.argv[sys.argv.index('--') + 1], 'w'))
print('點', len(out['points']), '面', len(out['faces']), '沒有權重的點', bare)
