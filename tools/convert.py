"""
Convert a rigged/animated model (.blend or .fbx) to a single GLB file.

Run with Blender 3.6, for example:
  blender.exe --background --factory-startup --disable-autoexec --python tools\convert.py -- <input> <output.glb> [texture.png]

The optional texture is connected to Base Color (UV map "UVMap"); if it has alpha,
alpha clip (threshold 0.5) is used for the material.

Behaviour:
  * .blend  -> opened as-is (its objects, armatures, actions and materials are kept)
  * .fbx    -> imported into an empty scene (animations included)
  * Lights and cameras are dropped; every other object is exported.
  * All actions in the file are exported as separate glTF animations (ACTIONS mode),
    textures are embedded into the GLB, skinning is kept.
  * Output is GLB (binary glTF), Y-up, with the scene's original units.
"""

import os
import sys

import bpy


def usage_and_exit(msg=None):
    if msg:
        print("ERROR:", msg)
    print("Usage: blender.exe --background --factory-startup --disable-autoexec "
          "--python tools\\convert.py -- <input.blend|input.fbx> <output.glb>")
    sys.exit(1)


def parse_args():
    if "--" not in sys.argv:
        usage_and_exit("no arguments after '--'")
    argv = sys.argv[sys.argv.index("--") + 1:]
    if len(argv) not in (2, 3):
        usage_and_exit("expected 2 or 3 arguments: <input> <output> [texture.png]")
    tex = os.path.abspath(argv[2]) if len(argv) == 3 else None
    return os.path.abspath(argv[0]), os.path.abspath(argv[1]), tex


def apply_texture(tex_path, uv_name="UVMap"):
    """Connect an image to Base Color (and its alpha, with alpha clip) of every mesh material."""
    if not os.path.isfile(tex_path):
        usage_and_exit("texture file not found: " + tex_path)
    img = bpy.data.images.load(tex_path, check_existing=True)
    has_alpha = img.depth == 32 or img.channels == 4
    mats = set()
    for ob in bpy.data.objects:
        if ob.type != "MESH":
            continue
        for uv in ob.data.uv_layers:
            if uv.name == uv_name:
                ob.data.uv_layers.active = uv
        for slot in ob.material_slots:
            if slot.material:
                mats.add(slot.material)
    for mat in mats:
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if out is not None and not bsdf.outputs["BSDF"].links:
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = uv_name
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if has_alpha:
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.blend_method = "CLIP"
            mat.alpha_threshold = 0.5
        print("TEXTURE", mat.name, "<-", img.name, "alpha" if has_alpha else "opaque", "uv", uv_name)


def load_input(src):
    ext = os.path.splitext(src)[1].lower()
    if not os.path.isfile(src):
        usage_and_exit("input file not found: " + src)
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=src, load_ui=False)
    elif ext == ".fbx":
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.fbx(filepath=src, use_anim=True)
    else:
        usage_and_exit("unsupported input type: " + ext)


def prepare_objects():
    # Drop lights and cameras, make everything visible and selectable.
    for ob in list(bpy.data.objects):
        if ob.type in {"LIGHT", "CAMERA"}:
            bpy.data.objects.remove(ob, do_unlink=True)
    for ob in bpy.data.objects:
        ob.hide_set(False)
        ob.hide_viewport = False
        ob.hide_render = False
        ob.hide_select = False
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    bpy.ops.object.select_all(action="DESELECT")
    for ob in bpy.data.objects:
        ob.select_set(True)
    if bpy.data.objects:
        bpy.context.view_layer.objects.active = bpy.data.objects[0]


def report():
    print("---- REPORT ----")
    for ob in bpy.data.objects:
        dims = tuple(round(v, 3) for v in ob.dimensions)
        print("OBJECT", ob.name, ob.type, "dims", dims)
    for act in bpy.data.actions:
        print("ACTION", act.name, "frames", act.frame_range[0], act.frame_range[1])
    print("----------------")


def export_glb(dst):
    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=dst,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_skins=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
    )
    print("EXPORTED", dst, os.path.getsize(dst), "bytes")


def main():
    src, dst, tex = parse_args()
    load_input(src)
    prepare_objects()
    if tex:
        apply_texture(tex)
    report()
    export_glb(dst)


if __name__ == "__main__":
    main()
