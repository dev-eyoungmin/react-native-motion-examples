# Relief height for silhouettes, the way the app inflates the foil: solve laplace(phi) = -1 inside the shape
# (phi = 0 outside), take sqrt(phi) and the app's cast-charm profile. Preview only (the app does this on the GPU).
# usage: .venv-tools/bin/python -I scripts/sleigh-card/relief.py <ref px> <in.png> <out-h.png> [<in.png> <out-h.png> ...]
# ref px: the sqrt(phi) value that maps to height 1 (shared by every frame so the gallop keeps one thickness)
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

P, D = 7.0, 0.12


def prof(s):
    return P * (1 - np.exp(-s / P)) + D * s


def relief(alpha):
    inside = alpha > 0.5
    idx = -np.ones(alpha.shape, np.int64)
    ys, xs = np.nonzero(inside)
    idx[ys, xs] = np.arange(len(ys))
    rows, cols, vals = [], [], []
    n = len(ys)
    rows.append(np.arange(n)); cols.append(np.arange(n)); vals.append(np.full(n, 4.0))
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        ny, nx = ys + dy, xs + dx
        ok = (ny >= 0) & (ny < alpha.shape[0]) & (nx >= 0) & (nx < alpha.shape[1])
        j = np.full(n, -1); j[ok] = idx[ny[ok], nx[ok]]
        m = j >= 0
        rows.append(np.nonzero(m)[0]); cols.append(j[m]); vals.append(np.full(m.sum(), -1.0))
    A = coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()
    phi = np.zeros(alpha.shape)
    phi[ys, xs] = spsolve(A, np.ones(n))
    return np.sqrt(np.maximum(phi, 0))


ref = float(sys.argv[1])
pairs = sys.argv[2:]
for i in range(0, len(pairs), 2):
    a = np.asarray(Image.open(pairs[i]))[..., 3].astype(np.float32) / 255
    s = relief(a)
    h = prof(s) / prof(ref)
    h = ndi.gaussian_filter(h, 0.8) * (a > 0.02)
    Image.fromarray((np.clip(h, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').save(pairs[i + 1])
    print(pairs[i], 'max sqrt(phi)', round(float(s.max()), 2), '-> max h', round(float(h.max()), 3))
