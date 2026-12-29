# The sleigh and Santa, without the reins, from the card silhouette's path 3134 (rasterised by raster-sleigh.mjs).
# usage: .venv-tools/bin/python -I scripts/sleigh-card/prep-sleigh.py <path3134.png> <out dir> <px per svg unit>
# writes <out>/sleigh.png (white, alpha = silhouette), <out>/sleigh-h.png (relief height, preview only),
# <out>/sleigh.json (size; rein point at Santa's hands; svg-unit origin of the crop)
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC, OUT, K = sys.argv[1], sys.argv[2], float(sys.argv[3])
SCALE = 0.5
a = np.asarray(Image.open(SRC))[..., 3].astype(np.float32) / 255
H, W = a.shape
yy, xx = np.mgrid[0:H, 0:W]
# the reins leave Santa's hands at about (58.8, 73.8) svg units and run right above the sleigh's scrolls
rein = (xx > 58.8 * K) & (yy < 76.5 * K)
a = np.where(rein, 0, a)
b = a > 0.5
lab, n = ndi.label(b)
sizes = ndi.sum(b, lab, range(1, n + 1))
keep = lab == (1 + int(np.argmax(sizes)))
# small separate bits of the sleigh's scrollwork are real parts: keep everything near the main body
near = ndi.binary_dilation(keep, iterations=int(3 * K))
b = b & near
a = a * b
ys, xs = np.nonzero(b)
m = int(4 * K)
x0, x1, y0, y1 = max(0, xs.min() - m), min(W, xs.max() + m), max(0, ys.min() - m), min(H, ys.max() + m)
crop = a[y0:y1, x0:x1]
OW, OH = int((x1 - x0) * SCALE), int((y1 - y0) * SCALE)
al = np.asarray(Image.fromarray((crop * 255).astype(np.uint8)).resize((OW, OH), Image.Resampling.BOX), np.float32) / 255
edt = ndi.distance_transform_edt(al > 0.5)
ref = float(np.percentile(edt[edt > 0], 99.5))
h = ndi.gaussian_filter(np.sqrt(np.clip(edt / ref, 0, 1)), 1.2) * (al > 0.02)
rgba = np.zeros((OH, OW, 4), np.uint8)
rgba[..., :3] = 255
rgba[..., 3] = (al * 255 + 0.5).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').save(f'{OUT}/sleigh.png')
Image.fromarray((np.clip(h, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').save(f'{OUT}/sleigh-h.png')
s = SCALE
meta = dict(w=OW, h=OH, scale=s, unitPx=K * s, origin=[x0 / K, y0 / K],
            hands=[(58.8 * K - x0) * s, (73.8 * K - y0) * s],
            source='Chrisdesign, OpenClipart "Santa travelling at night", CC0 (reins removed)')
json.dump(meta, open(f'{OUT}/sleigh.json', 'w'), indent=1)
print('sleigh', OW, OH, 'origin units', meta['origin'], 'hands px', meta['hands'], 'edt ref', ref)
