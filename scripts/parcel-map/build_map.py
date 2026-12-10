# Natural Earth (public domain) -> a small km-space map of Reno .. San Francisco, as SVG path strings.
import json, math, sys, heapq
NE = sys.argv[1]; OUT = sys.argv[2]
BB = (-123.9, 36.7, -118.4, 40.5)
LON0, LAT0 = -121.1, 38.6
KX = 111.32 * math.cos(math.radians(LAT0)); KY = 110.95
def P(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KY)
def load(n): return json.load(open(f'{NE}/{n}/{n}.geojson'))['features']

# ---- clipping in lon/lat
def clip_poly(ring):
    def clip(pts, inside, inter):
        out = []
        if not pts: return out
        prev = pts[-1]
        for cur in pts:
            if inside(cur):
                if not inside(prev): out.append(inter(prev, cur))
                out.append(cur)
            elif inside(prev): out.append(inter(prev, cur))
            prev = cur
        return out
    def ix(x):  return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))
    def iy(y):  return lambda a, b: (a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y)
    pts = [tuple(p[:2]) for p in ring]
    pts = clip(pts, lambda p: p[0] >= BB[0], ix(BB[0]))
    pts = clip(pts, lambda p: p[0] <= BB[2], ix(BB[2]))
    pts = clip(pts, lambda p: p[1] >= BB[1], iy(BB[1]))
    pts = clip(pts, lambda p: p[1] <= BB[3], iy(BB[3]))
    return pts
def clip_line(line):
    out, cur = [], []
    def inb(p): return BB[0] <= p[0] <= BB[2] and BB[1] <= p[1] <= BB[3]
    for i in range(len(line) - 1):
        a, b = tuple(line[i][:2]), tuple(line[i + 1][:2])
        # Liang-Barsky
        t0, t1 = 0.0, 1.0; dx, dy = b[0] - a[0], b[1] - a[1]; ok = True
        for p, q in ((-dx, a[0] - BB[0]), (dx, BB[2] - a[0]), (-dy, a[1] - BB[1]), (dy, BB[3] - a[1])):
            if p == 0:
                if q < 0: ok = False; break
            else:
                r = q / p
                if p < 0:
                    if r > t1: ok = False; break
                    t0 = max(t0, r)
                else:
                    if r < t0: ok = False; break
                    t1 = min(t1, r)
        if not ok:
            if len(cur) > 1: out.append(cur)
            cur = []; continue
        pa = (a[0] + dx * t0, a[1] + dy * t0); pb = (a[0] + dx * t1, a[1] + dy * t1)
        if not cur: cur = [pa]
        cur.append(pb)
        if t1 < 1:
            if len(cur) > 1: out.append(cur)
            cur = []
    if len(cur) > 1: out.append(cur)
    return out

# ---- simplify (Douglas-Peucker, km)
def dp(pts, tol):
    if len(pts) < 3: return pts
    if pts[0] == pts[-1] or math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-9:
        k = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
        if k == 0 or k == len(pts) - 1: return pts
        return dp(pts[:k + 1], tol) + dp(pts[k:], tol)[1:]
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    while st:
        i, j = st.pop()
        ax, ay = pts[i]; bx, by = pts[j]; dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy) or 1e-9
        best, bi = -1, -1
        for k in range(i + 1, j):
            d = abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / L
            if d > best: best, bi = d, k
        if best > tol: keep[bi] = True; st += [(i, bi), (bi, j)]
    return [p for p, k in zip(pts, keep) if k]

def fmt(v): s = f'{v:.2f}'.rstrip('0').rstrip('.'); return s if s not in ('-0', '') else '0'
def svg_poly(rings):
    return ''.join('M' + ' '.join(f'{fmt(x)} {fmt(y)}' for x, y in r) + 'Z' for r in rings if len(r) >= 3)
def svg_lines(lines):
    return ''.join('M' + ' '.join(f'{fmt(x)} {fmt(y)}' for x, y in l) for l in lines if len(l) >= 2)

def geoms(f):
    g = f['geometry']; t = g['type']; c = g['coordinates']
    if t == 'Polygon': return [('poly', c)]
    if t == 'MultiPolygon': return [('poly', p) for p in c]
    if t == 'LineString': return [('line', c)]
    if t == 'MultiLineString': return [('line', l) for l in c]
    return []
def polys(feats, tol, minarea=0):
    rings = []
    for f in feats:
        if not f.get('geometry'): continue
        for kind, poly in geoms(f):
            if kind != 'poly': continue
            for ring in poly:
                r = clip_poly(ring)
                if len(r) < 3: continue
                r = dp([P(*p) for p in r], tol)
                if len(r) >= 3:
                    a = 0.5 * abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r))))
                    if a >= minarea: rings.append(r)
    return rings
def lines(feats, tol, pred=lambda f: True):
    out = []
    for f in feats:
        if not f.get('geometry') or not pred(f): continue
        for kind, l in geoms(f):
            if kind != 'line': continue
            for part in clip_line(l):
                q = dp([P(*p) for p in part], tol)
                if len(q) >= 2: out.append(q)
    return out

land = polys(load('ne_10m_land'), 0.03)
lakes = polys([f for f in load('ne_10m_lakes') if f['properties'].get('name') in ('Lake Tahoe', 'Pyramid Lake', 'Lake Oroville', 'Folsom Lake', 'Lake Berryessa')], 0.05)
urban = polys(load('ne_10m_urban_areas'), 0.08, minarea=4)
rivers = lines(load('ne_10m_rivers_lake_centerlines'), 0.08, lambda f: f['properties'].get('name') in ('Sacramento', 'San Joaquin', 'Feather', 'American'))
state = lines(load('ne_10m_admin_1_states_provinces_lines'), 0.05)
roads_all = [f for f in load('ne_10m_roads') if f['properties'].get('sov_a3') in ('USA', 'US1', None) or True]
major = lines(roads_all, 0.03, lambda f: f['properties'].get('type') == 'Major Highway')
minor = lines(roads_all, 0.05, lambda f: f['properties'].get('type') == 'Secondary Highway')

# ---- routing over the highways (km graph); major roads first, secondary ones only if that fails
def key(p): return (round(p[0], 2), round(p[1], 2))
def graph(types):
    G = {}
    def add_edge(a, b, w):
        G.setdefault(a, []).append((b, w)); G.setdefault(b, []).append((a, w))
    for l in lines([f for f in roads_all if f['properties'].get('type') in types], 0.0):
        for i in range(len(l) - 1):
            a, b = key(l[i]), key(l[i + 1])
            if a != b: add_edge(a, b, math.hypot(b[0] - a[0], b[1] - a[1]))
    nodes = list(G.keys()); grid = {}
    for n in nodes: grid.setdefault((int(n[0] // 0.5), int(n[1] // 0.5)), []).append(n)
    for n in nodes:
        gx, gy = int(n[0] // 0.5), int(n[1] // 0.5)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for m in grid.get((gx + dx, gy + dy), []):
                    if m != n:
                        d = math.hypot(m[0] - n[0], m[1] - n[1])
                        if d < 0.8: add_edge(n, m, d * 1.5)
    return G
GRAPHS = [graph(('Major Highway',)), graph(('Major Highway', 'Secondary Highway'))]
def route(a, b):
    for G in GRAPHS:
        cand_s = sorted(G.keys(), key=lambda n: (n[0] - a[0]) ** 2 + (n[1] - a[1]) ** 2)[:6]
        cand_t = sorted(G.keys(), key=lambda n: (n[0] - b[0]) ** 2 + (n[1] - b[1]) ** 2)[:6]
        for s in cand_s:
            dist = {s: 0}; prev = {}; pq = [(0, s)]
            while pq:
                d, u = heapq.heappop(pq)
                if d > dist.get(u, 1e18): continue
                for v, w in G[u]:
                    nd = d + w
                    if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = u; heapq.heappush(pq, (nd, v))
            for t in cand_t:
                if t in dist:
                    path = [t]
                    while path[-1] != s: path.append(prev[path[-1]])
                    return path[::-1], dist[t]
    return None, None

PLACES = json.loads(sys.argv[3])
pts = {k: P(*v) for k, v in PLACES.items()}
legs = []
for a, b in (('reno', 'sac'), ('sac', 'oak'), ('oak', 'ssf'), ('ssf', 'now')):
    path, d = route(pts[a], pts[b])
    print(a, '->', b, 'km', None if d is None else round(d, 1), 'pts', None if path is None else len(path), file=sys.stderr)
    path = dp(path, 0.03) if path else [pts[a], pts[b]]
    legs.append([pts[a]] + path[1:-1] + [pts[b]])

data = {
    'proj': {'lon0': LON0, 'lat0': LAT0, 'kx': KX, 'ky': KY},
    'land': svg_poly(land), 'lakes': svg_poly(lakes), 'urban': svg_poly(urban),
    'rivers': svg_lines(rivers), 'state': svg_lines(state), 'major': svg_lines(major), 'minor': svg_lines(minor),
    'legs': [[[round(x, 2), round(y, 2)] for x, y in l] for l in legs],
    'places': {k: [round(v[0], 2), round(v[1], 2)] for k, v in pts.items()},
}
json.dump(data, open(OUT, 'w'))
for k in ('land', 'lakes', 'urban', 'rivers', 'state', 'major', 'minor'): print(k, len(data[k]), file=sys.stderr)
