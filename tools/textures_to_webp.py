"""WebP-текстуры через Blender 3.6.
blender --background --factory-startup --python tools/textures_to_webp.py -- <ground|trees> <srcDir> <outDir>
ground: srcDir = jpg с Poly Haven; trees: srcDir = node_modules/@dgreenheck/ez-tree/src/lib/assets
"""
import os
import sys
import bpy
import numpy as np

mode, src, out = sys.argv[sys.argv.index('--') + 1:]
os.makedirs(out, exist_ok=True)


def bleed(img):
    """Цвет листа под прозрачные пиксели, чтобы на mip-уровнях не было тёмной каймы."""
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    known = px[..., 3] > 0.5
    rgb = px[..., :3] * known[..., None]
    for _ in range(24):
        acc, cnt = np.zeros_like(rgb), np.zeros((h, w), np.float32)
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            acc += np.roll(rgb, step, axis)
            cnt += np.roll(known, step, axis)
        new = ~known & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][:, None]
        known |= new
    rgb[~known] = rgb[known].mean(axis=0)
    opaque = px[..., 3] > 0.5
    px[..., :3] = np.where(opaque[..., None], px[..., :3], rgb)
    img.pixels.foreach_set(px.ravel())
    img.update()


def convert(path, name, size, quality, data=False, alpha=False):
    img = bpy.data.images.load(path)
    if data:
        img.colorspace_settings.name = 'Non-Color'
    if alpha:
        img.alpha_mode = 'CHANNEL_PACKED'  # без умножения RGB на альфу
    img.pixels[0]  # подгрузить буфер
    if img.size[0] != size:
        img.scale(size, size)
    if alpha:
        bleed(img)
    img.file_format = 'WEBP'
    dst = os.path.join(out, name + '.webp')
    img.save(filepath=dst, quality=quality)
    print('OUT', name, os.path.getsize(dst))


if mode == 'ground':
    for name, asset in (('ground', 'forrest_ground_01'), ('sand', 'coast_sand_01'), ('rock', 'rock_face')):
        convert(os.path.join(src, asset + '_Diffuse.jpg'), name + '_color', 1024, 80)
        convert(os.path.join(src, asset + '_nor_gl.jpg'), name + '_normal', 1024, 85, data=True)
else:
    for t in ('pine', 'oak'):
        convert(os.path.join(src, 'bark', t + '_color_1k.jpg'), 'bark_%s_color' % t, 512, 80)
        convert(os.path.join(src, 'bark', t + '_normal_1k.jpg'), 'bark_%s_normal' % t, 512, 85, data=True)
        convert(os.path.join(src, 'leaves', t + '_color.png'), 'leaves_' + t, 512, 82, alpha=True)
