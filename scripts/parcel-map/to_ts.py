import json, math, sys
d = json.load(open(sys.argv[1])); out = sys.argv[2]
pr = d['proj']
def P(lon, lat): return [round((lon - pr['lon0']) * pr['kx'], 2), round(-(lat - pr['lat0']) * pr['ky'], 2)]
labels = {
  'stockton': P(-121.29, 37.957), 'santaRosa': P(-122.714, 38.44), 'sanJose': P(-121.886, 37.338),
  'davis': P(-121.74, 38.545), 'truckee': P(-120.183, 39.328), 'carson': P(-119.767, 39.164),
  'tahoe': P(-120.04, 39.09), 'bay': P(-122.285, 37.70), 'ocean': P(-122.66, 37.62), 'sanPablo': P(-122.40, 38.05),
  'renoCity': P(-119.813, 39.529), 'sacCity': P(-121.494, 38.582), 'oakCity': P(-122.271, 37.804), 'sfCity': P(-122.446, 37.772),
  'dalyCity': P(-122.47, 37.688), 'berkeley': P(-122.273, 37.871),
}
s = '// Generated from Natural Earth 1:10m (public domain, naturalearthdata.com) by scripts/parcel-map (see its README).\n'
s += '// Units are km on a local equirectangular projection centred at 121.1W 38.6N; y grows southwards.\n'
s += 'export const MAP = ' + json.dumps({k: d[k] for k in ('land', 'lakes', 'urban', 'rivers', 'state', 'major', 'minor')}, separators=(',', ':')) + ' as const;\n'
s += 'export const LEGS: number[][][] = ' + json.dumps(d['legs'], separators=(',', ':')) + ';\n'
s += 'export const PLACES = ' + json.dumps(d['places'], separators=(',', ':')) + ' as const;\n'
s += 'export const LABEL_AT = ' + json.dumps(labels, separators=(',', ':')) + ' as const;\n'
open(out, 'w').write(s)
print(len(s))
