# Credits

## Fish — `public/models/fish.glb`

- Author: Quaternius (Patreon: https://www.patreon.com/quaternius)
- Source: "Animated Fish Pack by @Quaternius" — https://opengameart.org/content/animated-fish (same pack as https://quaternius.itch.io/lowpoly-animated-fish; the itch.io download goes through a purchase page, so the OpenGameArt copy was used)
- License: CC0 1.0 Universal (public domain dedication) — https://creativecommons.org/publicdomain/zero/1.0/
- Model used: `Fish1` from the pack (the other packed fish/shark/whale/dolphin/manta were not used)
- Animations: `Swim` (32 frames, 24 fps)
- Size in the GLB (as exported, no scale applied, glTF Y-up axes): width (X) 1.16, height (Y) 2.65, length (Z) 8.02 — units are the original Blender units; scale in the game code.
- Head direction: the head points toward **+Z** in glTF (Blender −Y). The face bone sits at the −Y end, the tail bones run to +Y.

## Butterfly — `public/models/butterfly.glb`

- Author: CDmir (OpenGameArt user); collaborator TinyWorlds. The bundled license.txt names Čestmír Dammer as author and notes the diffuse texture was derived from photo documentation by Rick Hoppmann.
- Source: "Butterfly (animated)" — https://opengameart.org/content/butterfly-animated (file `Butterfly.zip`)
- License: CC0 (public domain) — http://creativecommons.org/publicdomain/zero/1.0/
- Animations: `Flying` (frames 0–10, 24 fps), `Sitting1` (frames 0–1), `Sitting2` (frames 0–1)
- Size in the GLB (as exported and re-imported, no scale applied, glTF Y-up axes): wingspan (X) 7.61, height (Y) 4.47, depth (Z) 5.17 — original Blender units; scale in the game code.
- Head direction: not determined reliably from the rig (the body bone chain is short and ambiguous). Verify visually before relying on it.

## Ground textures — `public/textures/{ground,sand,rock}_{color,normal}.webp`

- Source: Poly Haven, 1K JPG (Diffuse, nor_gl), re-encoded to WebP 1024
  - `ground` — https://polyhaven.com/a/forrest_ground_01
  - `sand` — https://polyhaven.com/a/coast_sand_01
  - `rock` — https://polyhaven.com/a/rock_face
- License: CC0 1.0 — https://polyhaven.com/license

## Trees — `public/models/trees/*.glb`, `public/textures/{bark,leaves}_*.webp`

- Generator: `@dgreenheck/ez-tree` 1.1.0 by Daniel Greenheck — https://github.com/dgreenheck/ez-tree
- License: MIT, Copyright (c) 2024 Daniel Greenheck (leaf textures ship with the package)
- Bark textures shipped with the package, originals: pine — https://www.texturecan.com/details/588/ ; oak — https://polyhaven.com/a/bark_brown_02

MIT notice:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Tooling

- `tools/convert.py` — Blender 3.6 script that converts a `.blend` or `.fbx` into a GLB with animations and embedded textures.
- `tools/fetch_textures.mjs` — downloads the Poly Haven ground sources (md5-checked).
- `tools/textures_to_webp.py` — Blender script: ground and tree textures to WebP.
- `tools/gen_trees.mjs` — builds the tree GLBs (near/far) from ez-tree with fixed seeds.
- `tools/render_trees.py` — Blender check render of the trees.
