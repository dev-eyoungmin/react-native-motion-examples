# Turn the eight lifted Muybridge elk frames (plate 695, one gallop stride) into a clean, registered gallop cycle.
# usage: .venv-tools/bin/python -I scripts/sleigh-card/prep-elk.py <lift dir with cell-N.png/mask-N.png> <out dir>
# writes <out>/elk-N.png (white, alpha = silhouette), <out>/elk-h-N.png (8-bit relief height, preview only),
# <out>/elk.json (frame size, per-frame torso anchor / nose / chest / rear points, in output pixels).
# Registration: every frame keeps its real height above the ground (the gallop's rise and fall) and is slid
# sideways so the torso stays put. Frame 8's head sits in front of a dark post, so it takes frame 7's head.
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC, OUT = sys.argv[1], sys.argv[2]
N = 8
SCALE = 0.5          # output pixels per source pixel
MARGIN = 24          # source px around the union box


def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


def fill_small(b, max_area=1500):
    # fill specks only: the gaps between gathered legs are holes too, and must stay open
    holes = ndi.binary_fill_holes(b) & ~b
    lab, n = ndi.label(holes)
    if n == 0:
        return b
    sizes = ndi.sum(holes, lab, range(1, n + 1))
    small = np.isin(lab, 1 + np.nonzero(sizes <= max_area)[0])
    return b | small


def largest(b):
    lab, n = ndi.label(b)
    if n <= 1:
        return b
    sizes = ndi.sum(b, lab, range(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))


frames = []
for i in range(1, N + 1):
    m = np.asarray(Image.open(f'{SRC}/mask-{i}.png').convert('L'), np.float32) / 255
    c = np.asarray(Image.open(f'{SRC}/cell-{i}.png').convert('L'), np.float32) / 255
    b = fill_small(largest(ndi.gaussian_filter(m, 1.2) > 0.5))
    H, W = b.shape
    # ground: the first row, below the wall, whose background is clearly darker than the wall
    bg = np.where(b, np.nan, c)
    rowmed = np.nanmedian(bg, axis=1)
    wall = np.nanmedian(rowmed[: H // 3])
    low = rowmed < wall - 0.18
    ground = next((y for y in range(H // 3, H - 20) if low[y:y + 20].all()), H - 1)
    torso = largest(ndi.binary_opening(b, structure=disk(int(0.08 * H))))
    ty, tx = ndi.center_of_mass(torso)
    frames.append(dict(b=b, ground=ground, tx=tx, ty=ty, torso=torso))
    print(f'frame {i}: {W}x{H} ground {ground} torso ({tx:.0f},{ty:.0f}) area {int(b.sum())}')

# one canvas: torso x at a fixed column, ground at a fixed row
ext = []
for f in frames:
    ys, xs = np.nonzero(f['b'])
    ext.append((xs.min() - f['tx'], xs.max() - f['tx'], ys.min() - f['ground'], ys.max() - f['ground']))
x0 = min(e[0] for e in ext) - MARGIN
x1 = max(e[1] for e in ext) + MARGIN
y0 = min(e[2] for e in ext) - MARGIN
y1 = max(e[3] for e in ext) + MARGIN
CW, CH = int(np.ceil(x1 - x0)), int(np.ceil(y1 - y0))
print('canvas', CW, CH)


def place(arr, f):
    out = np.zeros((CH, CW), bool)
    ox, oy = int(round(-x0 - f['tx'])), int(round(-y0 - f['ground']))
    h, w = arr.shape
    ys, xs = slice(max(0, oy), min(CH, oy + h)), slice(max(0, ox), min(CW, ox + w))
    out[ys, xs] = arr[ys.start - oy:ys.stop - oy, xs.start - ox:xs.stop - ox]
    return out


reg = [place(f['b'], f) for f in frames]
tor = [place(f['torso'], f) for f in frames]

# frame 8: replace the head/neck (above the chest, ahead of the shoulders) with frame 7's
def box(t):
    ys, xs = np.nonzero(t)
    return xs.min(), xs.max(), ys.min(), ys.max()

tx0, tx1, ty0, ty1 = box(tor[7])
cut_x = tx0 + 0.62 * (tx1 - tx0)          # ahead of the shoulder
cut_y = ty0 + 0.55 * (ty1 - ty0)          # above the brisket: front legs stay frame 8's
yy, xx = np.mgrid[0:CH, 0:CW]
head = (xx > cut_x) & (yy < cut_y)
s7 = box(tor[6])
dy = (ty0 - s7[2])                         # keep frame 8's own back height
src7 = np.roll(reg[6], int(round(dy)), axis=0)
reg[7] = (reg[7] & ~head) | (src7 & head)
reg[7] = ndi.binary_closing(reg[7], structure=disk(6))
reg[7] = fill_small(largest(reg[7]))

# output: antialiased alpha at SCALE, relief height, points
OW, OH = int(CW * SCALE), int(CH * SCALE)
meta = dict(w=OW, h=OH, scale=SCALE, source='Muybridge, Animal Locomotion plate 695 (elk galloping), 1887, public domain', frames=[])
ref = None
alphas = []
for i, b in enumerate(reg):
    a = np.asarray(Image.fromarray((b * 255).astype(np.uint8)).resize((OW, OH), Image.Resampling.BOX), np.float32) / 255
    a = np.clip((a - 0.5) * 1.6 + 0.5, 0, 1)          # keep edges crisp after the box filter
    alphas.append(a)
    edt = ndi.distance_transform_edt(a > 0.5)
    if ref is None:
        ref = float(np.percentile(edt[edt > 0], 99.5))
    h = np.sqrt(np.clip(edt / ref, 0, 1))
    h = ndi.gaussian_filter(h, 1.2) * (a > 0.02)
    rgba = np.zeros((OH, OW, 4), np.uint8)
    rgba[..., :3] = 255
    rgba[..., 3] = (a * 255 + 0.5).astype(np.uint8)
    Image.fromarray(rgba, 'RGBA').save(f'{OUT}/elk-{i + 1}.png')
    Image.fromarray((np.clip(h, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').save(f'{OUT}/elk-h-{i + 1}.png')
    # points, in output pixels
    t = tor[i]
    ty_, tx_ = ndi.center_of_mass(t)
    row = int(round(ty_))
    txs = np.nonzero(t[row])[0]
    chest = (float(txs.max()), float(row))
    rear = (float(txs.min()), float(row))
    thin = ndi.binary_opening(b, structure=disk(12))   # no antler tips
    up = thin.copy(); up[row:, :] = False
    ys, xs = np.nonzero(up)
    k = int(np.argmax(xs))
    nose = (float(xs[k]), float(ys[k]))
    sc = SCALE
    meta['frames'].append(dict(anchor=[tx_ * sc, ty_ * sc], chest=[chest[0] * sc, chest[1] * sc],
                               rear=[rear[0] * sc, rear[1] * sc], nose=[nose[0] * sc, nose[1] * sc],
                               ground=float(-y0 * sc)))
json.dump(meta, open(f'{OUT}/elk.json', 'w'), indent=1)
print('wrote', OUT, OW, OH)
