"""Draco-compress a bust that Sculta exported, for the web (Blender, no window).

    blender -b -P compress_bust.py -- <in.glb> <out.glb>

If build_busts.mjs left <in.glb>.seam.json beside it (a head with a rebuilt side), the narrow band
where the rebuilt side meets the real cheek is smoothed first, so no step shows down the face.
"""
import json
import os
import sys

import bpy

src, out = sys.argv[sys.argv.index("--") + 1 :][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

seam_path = src + ".seam.json"
if os.path.exists(seam_path):
    # Sculta's millimetres, Z up; Blender reads the glTF back as metres, Z up.
    s = {k: v / 1000 if isinstance(v, (int, float)) else v for k, v in json.load(open(seam_path)).items()}
    head = bpy.data.objects["head"]
    mw = head.matrix_world
    group = head.vertex_groups.new(name="seam")
    for v in head.data.vertices:
        p = mw @ v.co
        if p.x < s["x"] - 0.001:  # only the rebuilt side
            continue
        w = 1 - abs(p.y - s["y"]) / s["w"]
        if w > 0:
            group.add([v.index], min(1.0, w * 1.6), "REPLACE")
    mod = head.modifiers.new("seam", "SMOOTH")
    mod.vertex_group = "seam"
    mod.factor = 0.9
    mod.iterations = 14
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.modifier_apply(modifier=mod.name)
    print("smoothed the seam on", len([v for v in head.data.vertices if v.groups]), "vertices")

bpy.ops.export_scene.gltf(
    filepath=out,
    export_format="GLB",
    export_materials="NONE",  # the page paints its own marble
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7,
)
