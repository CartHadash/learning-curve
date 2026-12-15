"""Shrink a scan under Sculta's 200k-triangle import limit (Blender, no window).

    blender -b -P shrink_scan.py -- <scan.stl> <out.stl> [triangles=150000]
"""
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1 :]
src, out = args[0], args[1]
target = int(args[2]) if len(args) > 2 else 150_000

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.stl_import(filepath=src)
obj = bpy.context.selected_objects[0]
bpy.context.view_layer.objects.active = obj
before = len(obj.data.polygons)
if before > target:
    mod = obj.modifiers.new("shrink", "DECIMATE")
    mod.ratio = target / before
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.wm.stl_export(filepath=out, export_selected_objects=True)
print(f"[shrink_scan] {src}: {before:,} -> {len(obj.data.polygons):,} triangles")
