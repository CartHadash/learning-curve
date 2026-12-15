# Marble busts

The six busts in `../../assets/busts/` are plaster casts scanned by SMK, the National Gallery of
Denmark (public domain), recut here into one matching set with [Sculta](https://github.com/wrong-nebula/sculta).

| Persona | Scan |
|---|---|
| guided | `smk28-kas275-head-from-hope-athena.stl` |
| socratic | `179-smk-inv-635.stl` |
| exam-coach | `184-smk-inv-519.stl` |
| hands-on | `smk34-kas828-hercules-head.stl` |
| feynman | `smk27-kas210-portrait-of-homer-d.stl` |
| spot-the-mistake | `172-smk-inv-602.stl` |

To rebuild them:

1. Shrink each scan under Sculta's 200k-triangle import limit, saving it as `<persona>.stl`:
   `blender -b -P shrink_scan.py -- <scan.stl> shrunk/<persona>.stl`
2. Install Sculta beside this folder: `npm install --no-save sculta-3d@0.4.7`
3. Check all six side by side: `node build_busts.mjs shrunk row preview` (writes `preview-front.png`, `preview-iso.png`)
4. Build each one: `node build_busts.mjs shrunk <persona> raw/<persona>.glb`
5. Compress it for the page: `blender -b -P compress_bust.py -- raw/<persona>.glb ../../assets/busts/<persona>.glb`

The cut, trim and scale for each head live in `HEADS` at the top of `build_busts.mjs`.

How the edges are kept clean:

- `envelope.mjs` measures each scan's cross-sections and fits a rounded envelope around the real neck
  and skull, so whatever the old herm left (drapery, a back plate) is carved away along a curve
  instead of a flat wall, and nothing pokes past the block's sides or back below its top.
- Every head is voxel-remeshed (`remesh`), which melts knife-thin slivers and loose flakes and welds
  Heracles' rebuilt side and the plug filling the saw notch in his neck into one solid.
- For Heracles, `build_busts.mjs` also writes `<out>.glb.seam.json`; `compress_bust.py` reads it and
  smooths the narrow band where the rebuilt side meets his real cheek.

Only what the page shows needs to be clean: the hall turns each bust at most about 30° either way,
so the backs of the necks are never seen.
