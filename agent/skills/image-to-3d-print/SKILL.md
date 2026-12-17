---
name: image-to-3d-print
description: Reusable techniques for turning a flat colored graphic (logo, emblem, badge) into multi-part 3D prints — extracting geometry from an image when the model can't see it, modeling in Blender via MCP, and exporting clean STLs. Use whenever a user wants to 3D print something derived from a 2D image, especially multi-color (one part per filament color).
---

# Image → 3D Print (generalized)

Purpose: capture what makes these tasks fast and correct, so the next "make this
picture into a 3D print" goes smoothly. Focus on transferable techniques, not one logo.

## Core mental model
- Multi-color print = **base with recessed pockets + one separate STL per color region.**
  Base = background color; each colored region becomes its own inset (drop-in part).
- You (the agent) usually **can't see images**. Treat every image as raw pixels to be
  analyzed, never as something to eyeball.

## 1. Analyze the image as data (text-only agent)
Always work in `python3` with PIL + numpy. Assume no cv2/trimesh.
- Load, print size + top colors (`Counter`) → identifies distinct colors (panels) + background.
- Build color masks with generous thresholds (anti-aliasing bleeds edges):
  `mask = (r>120)&(g<60)&(b<60)` etc. Add intermediate grays (e.g. `(221,221,221)`) as their own mask.
- Coarse ASCII render (downsample, color→letter) to see the layout without "seeing".
- Find regions: `scipy.ndimage.label(mask)` → connected components. Count = number of parts.

## 2. Extract geometry (star-shaped/radial shapes)
- Locate center (centroid or symmetry point). Ray-march from center at 0.5–1° steps:
  first hit = inner edge, last hit = outer edge. Works when each ray crosses the boundary twice.
- Panel polygon = inner edge (increasing angle) + outer edge reversed.
- Simplify (Douglas-Peucker, small eps). **Verify area ≈ pixel area (99%+)**, else simplify too aggressive.
- Scale to mm (choose outer radius, e.g. 50 mm). Recenter at origin. y-flip to +up.

## 3. Model in Blender (MCP `execute_blender_code`)
- 1 Blender unit = 1 mm; STLs go straight to slicers at real size.
- Insets: ngon prism extruded to thickness (3 mm typical). Base: disc/slab (4 mm, 1 mm floor).
- Recess solids = inset polys scaled ~1.006 (clearance), z from floor..top+0.5.
- **Union all cutters into ONE bmesh before a single `BOOLEAN` difference (EXACT).**
  Chaining per-piece booleans corrupts the mesh after ~3 ops.
- **Face winding is the #1 silent killer.** With CCW XY verts:
  bottom `verts[::-1]`, top `verts`, sides `[vbot[i],vbot[j],vtop[j],vtop[i]]`.
  Inverted normals make booleans produce garbage (e.g. missing bottom face).

## 4. Export + verify without addons
- `bpy.ops.export_mesh.stl` may not exist. Write ASCII STL manually from
  `mesh.loop_triangles()` (facet normal + 3 verts). Reliable everywhere.
- Verify each STL: bounding box, z-levels `[0, floor, top]`, non-manifold edges = 0.
- A correct base-with-pockets must have z-levels `[0, floor_z, top]`; if `[floor, top]` only, normals were inverted.

## Reusable decisions (defaults)
- Inset thickness 3 mm, base 4 mm (1 mm floor), clearance ~0.3–0.4 mm (glue-in fit).
- Keep thin gaps between color regions — background shows through, matches the source.
- Name files `<base>.stl`, `<inset>_<color>_<position>.stl`.

## Debug checklist (when result looks wrong)
1. Wrong/missing faces → check face winding.
2. Boolean collapses mesh → cutters not unioned, or normals inverted.
3. Panel area mismatch vs pixels → simplify eps too large, or center wrong.
4. STL missing operator → use manual writer.
