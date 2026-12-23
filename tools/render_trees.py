"""Контрольный рендер ближних деревьев.
blender --background --factory-startup --python tools/render_trees.py -- <public> <out.png> [near|far]
"""
import math
import os
import sys
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
pub, out = args[0], args[1]
lod = args[2] if len(args) > 2 else 'near'
scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()


def lin(hexcolor):
    return tuple(((c / 255) ** 2.2) for c in ((hexcolor >> 16) & 255, (hexcolor >> 8) & 255, hexcolor & 255)) + (1,)


def material(tex, tint, alpha_test=None):
    m = bpy.data.materials.new(tex)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.9
    bsdf.inputs['Specular'].default_value = 0.1
    img = nt.nodes.new('ShaderNodeTexImage')
    img.image = bpy.data.images.load(os.path.abspath(os.path.join(pub, 'textures', tex + '.webp')))
    mul = nt.nodes.new('ShaderNodeMixRGB')
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1
    mul.inputs[2].default_value = lin(tint)
    nt.links.new(img.outputs['Color'], mul.inputs[1])
    nt.links.new(mul.outputs[0], bsdf.inputs['Base Color'])
    if alpha_test is not None:
        nt.links.new(img.outputs['Alpha'], bsdf.inputs['Alpha'])
        m.blend_method = 'CLIP'
        m.shadow_method = 'CLIP'
        m.alpha_threshold = alpha_test
    return m


mats = {
    'pine': (material('bark_pine_color', 0xffffff), material('leaves_pine', 0xffffff, 0.3)),
    'oak': (material('bark_oak_color', 0xfff3d1), material('leaves_oak', 0xd5d5cd, 0.5)),
}
for i, name in enumerate(('pine1', 'pine2', 'oak1', 'oak2')):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(os.path.join(pub, 'models', 'trees', '%s_%s.glb' % (name, lod))))
    for o in set(bpy.data.objects) - before:
        if o.type != 'MESH':
            continue
        leaves = o.name.startswith('leaves')
        o.data.materials.clear()
        o.data.materials.append(mats[name[:-1]][1 if leaves else 0])
        for d in o.data.uv_layers.active.data:  # в GLB лежат UV three.js (flipY=true)
            d.uv.y = 1 - d.uv.y
        o.location.x = (i - 1.5) * 9

bpy.ops.mesh.primitive_plane_add(size=80)
ground = bpy.data.materials.new('g')
ground.diffuse_color = (0.12, 0.16, 0.08, 1)
bpy.context.object.data.materials.append(ground)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scene.collection.objects.link(cam)
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 38
target = Vector((0, 0, 5.3))
cam.location = target + Vector((0, -40, 7))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3.5
sun.rotation_euler = (math.radians(45), 0, math.radians(-30))
scene.collection.objects.link(sun)
world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.55, 0.68, 0.85, 1)
bg.inputs['Strength'].default_value = 0.9
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x, scene.render.resolution_y = 800, 340
scene.view_settings.view_transform = 'Standard'
scene.render.filepath = os.path.abspath(out)
bpy.ops.render.render(write_still=True)
