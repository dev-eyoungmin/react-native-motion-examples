"""Assets for Jelly Keys (all fonts OFL: Fredoka for the jelly letters, Inter for the UI).
  assets/glyphs.bin    R8 signed-distance atlas of the jelly font, 12 x 6 cells of 128 px (0.5 = edge, spread 16 px)
  assets/bg.bin        RGBA8 1080 x 2338 chat screen + input bar + QWERTY keyboard (390 x 844 pt at 2.769x)
  keys/layout.gen.ts  key rects, field geometry, glyph cells and advances (frame units, 1080 wide)
usage: python3 tools/gen-assets.py (from the example folder; needs Pillow, numpy, scipy)
"""
import json
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

ROOT = Path(__file__).resolve().parent.parent                 # the example folder
FONTS = ROOT.parent.parent.parent / "tools/fonts"             # Inter and Fredoka (SIL OFL)
W, H = 1080, 2338
K = W / 390  # frame units per pt

# ------------------------------------------------------------------ glyph SDF atlas
CELL, EM, BASE, SPREAD, UP = 160, 88, 108, 40, 4
CHARS = "abcdefghijklmnopqrstuvwxyz" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + "0123456789" + ".,!?'"
COLS, ROWS = 12, 6
jf = ImageFont.truetype(str(FONTS / "Fredoka.ttf"), EM * UP)
jf.set_variation_by_axes([620, 100])  # weight, width: a bit bolder than SemiBold for a fat jelly
atlas = np.zeros((ROWS * CELL, COLS * CELL), np.uint8)
glyphs = {}
for i, ch in enumerate(CHARS):
    adv = jf.getlength(ch) / (EM * UP)
    big = Image.new("L", (CELL * UP, CELL * UP), 0)
    ImageDraw.Draw(big).text(((CELL * UP - adv * EM * UP) / 2, BASE * UP), ch, font=jf, fill=255, anchor="ls")
    m = np.asarray(big) > 127
    din = distance_transform_edt(m); dout = distance_transform_edt(~m)
    sdf = (dout - din) / UP                               # cell px, + outside
    sdf = sdf.reshape(CELL, UP, CELL, UP).mean(axis=(1, 3))
    v = np.clip(0.5 - sdf / (2 * SPREAD), 0, 1)
    r, c = divmod(i, COLS)
    atlas[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = (v * 255 + 0.5).astype(np.uint8)
    glyphs[ch] = {"i": i, "adv": round(adv, 4)}
glyphs[" "] = {"i": -1, "adv": round(jf.getlength(" ") / (EM * UP), 4)}
(ROOT / "assets/glyphs.bin").write_bytes(atlas.tobytes())

# ------------------------------------------------------------------ UI background
def inter(pt, wght=400):
    f = ImageFont.truetype(str(FONTS / "Inter.ttf"), round(pt * K))
    f.set_variation_by_axes([min(32, max(14, pt)), wght])
    return f

bg = Image.new("RGB", (W, H), (255, 255, 255)); d = ImageDraw.Draw(bg)
ink, sub = (17, 17, 19), (138, 138, 142)
u = lambda v: round(v * K)
# header: avatar, name
d.ellipse((W / 2 - u(24), u(52), W / 2 + u(24), u(100)), fill=(255, 186, 140))
d.text((W / 2, u(76)), "M", font=inter(20, 600), fill=(255, 255, 255), anchor="mm")
d.text((W / 2, u(114)), "Mia", font=inter(12, 500), fill=ink, anchor="mm")
d.line([(0, u(132)), (W, u(132))], fill=(228, 228, 232), width=u(0.6))

def bubble(y, text, mine):
    f = inter(17, 400); tw = d.textlength(text, font=f)
    padx, h = u(13), u(36)
    if mine: x1 = W - u(14); x0 = x1 - tw - 2 * padx; col, tc = (10, 132, 255), (255, 255, 255)
    else: x0 = u(14); x1 = x0 + tw + 2 * padx; col, tc = (233, 233, 235), ink
    d.rounded_rectangle((x0, u(y), x1, u(y) + h), radius=u(18), fill=col)
    d.text((x0 + padx, u(y) + h / 2), text, font=f, fill=tc, anchor="lm")

d.text((W / 2, u(158)), "Today 9:38", font=inter(11, 500), fill=sub, anchor="mm")
bubble(178, "dinner tonight?", False)
bubble(222, "yes!! where?", True)
bubble(274, "the new noodle place", False)
bubble(318, "what time works?", False)

# keyboard (iOS light)
KB_TOP = H - u(336)
d.rectangle((0, KB_TOP, W, H), fill=(209, 211, 217))
keys = []
kw, gap, rh, rp = (390 - 6 - 9 * 6) / 10, 6, 42, 54   # pt

def key(x0, y0, w, label, kind, fill=(255, 255, 255), lab_pt=22.5, wght=400):
    X0, Y0, X1, Y1 = u(x0), u(y0), u(x0 + w), u(y0 + rh)
    d.rounded_rectangle((X0, Y0 + u(1), X1, Y1 + u(1)), radius=u(5), fill=(137, 138, 141))
    d.rounded_rectangle((X0, Y0, X1, Y1), radius=u(5), fill=fill)
    if label: d.text(((X0 + X1) / 2, (Y0 + Y1) / 2 - u(1.2)), label, font=inter(lab_pt, wght), fill=ink, anchor="mm")
    keys.append({"k": kind, "r": [X0, Y0, X1, Y1]})
    return X0, Y0, X1, Y1

y0 = 336 - 336 + (KB_TOP / K) + 8
for i, ch in enumerate("qwertyuiop"): key(3 + i * (kw + gap), y0, kw, ch, ch)
y1 = y0 + rp
off = 3 + (kw + gap) / 2
for i, ch in enumerate("asdfghjkl"): key(off + i * (kw + gap), y1, kw, ch, ch)
y2 = y1 + rp
wide = 42
sx0, sy0, sx1, sy1 = key(3, y2, wide, None, "shift", fill=(171, 175, 186))
cx, cy = (sx0 + sx1) / 2, (sy0 + sy1) / 2
d.polygon([(cx, cy - u(9)), (cx + u(9), cy + u(1)), (cx + u(4), cy + u(1)), (cx + u(4), cy + u(8)), (cx - u(4), cy + u(8)), (cx - u(4), cy + u(1)), (cx - u(9), cy + u(1))], outline=ink, width=u(1.4))
zoff = 3 + wide + (390 - 6 - 2 * wide - 7 * kw - 6 * gap) / 2
for i, ch in enumerate("zxcvbnm"): key(zoff + i * (kw + gap), y2, kw, ch, ch)
bx0, by0, bx1, by1 = key(390 - 3 - wide, y2, wide, None, "back", fill=(171, 175, 186))
cx, cy = (bx0 + bx1) / 2, (by0 + by1) / 2
d.polygon([(cx - u(12), cy), (cx - u(5), cy - u(8)), (cx + u(11), cy - u(8)), (cx + u(11), cy + u(8)), (cx - u(5), cy + u(8))], outline=ink, width=u(1.4))
d.line([(cx - u(1), cy - u(3.5)), (cx + u(6), cy + u(3.5))], fill=ink, width=u(1.4)); d.line([(cx + u(6), cy - u(3.5)), (cx - u(1), cy + u(3.5))], fill=ink, width=u(1.4))
y3 = y2 + rp
key(3, y3, 45, "123", "num", fill=(171, 175, 186), lab_pt=16)
key(3 + 45 + gap, y3, 390 - 6 - 45 - 88 - 2 * gap, "space", "space", lab_pt=16)
key(390 - 3 - 88, y3, 88, "return", "return", fill=(171, 175, 186), lab_pt=16)
# globe + mic
gy = u(y3 + rp + 20)
d.ellipse((u(28) - u(11), gy - u(11), u(28) + u(11), gy + u(11)), outline=(80, 80, 86), width=u(1.4))
d.line([(u(17), gy), (u(39), gy)], fill=(80, 80, 86), width=u(1.2)); d.ellipse((u(23), gy - u(11), u(33), gy + u(11)), outline=(80, 80, 86), width=u(1.2))
mx = W - u(28)
d.rounded_rectangle((mx - u(4), gy - u(11), mx + u(4), gy + u(3)), radius=u(4), outline=(80, 80, 86), width=u(1.4))
d.arc((mx - u(8), gy - u(6), mx + u(8), gy + u(8)), 0, 180, fill=(80, 80, 86), width=u(1.4)); d.line([(mx, gy + u(8)), (mx, gy + u(12))], fill=(80, 80, 86), width=u(1.4))

# input bar just above the keyboard
IB_H = 52
iy0 = KB_TOP - u(IB_H)
d.rectangle((0, iy0, W, KB_TOP), fill=(255, 255, 255))
d.ellipse((u(10), iy0 + u(10), u(42), iy0 + u(42)), fill=(233, 233, 235))
d.text((u(26), iy0 + u(25.5)), "+", font=inter(22, 400), fill=(110, 110, 116), anchor="mm")
FX0, FY0, FX1, FY1 = u(52), iy0 + u(9), W - u(12), iy0 + u(43)
d.rounded_rectangle((FX0, FY0, FX1, FY1), radius=u(17), outline=(206, 206, 212), width=u(1))
d.text((FX0 + u(13), (FY0 + FY1) / 2), "Message", font=inter(17, 400), fill=(190, 190, 196), anchor="lm")
SEND = [FX1 - u(31), FY0 + u(4), FX1 - u(4), FY1 - u(4)]
a = np.asarray(bg.convert("RGBA")).astype(np.uint8)
(ROOT / "assets/bg.bin").write_bytes(a.tobytes())

layout = {
    "W": W, "H": H, "kbTop": KB_TOP, "keys": keys,
    "field": [FX0, FY0, FX1, FY1], "send": SEND, "textX": FX0 + u(13), "baseline": (FY0 + FY1) / 2 + u(6),
    "textEm": u(17) * 1.04, "hoverY": FY0 - u(64), "jellyEm": u(58), "chatBottom": u(354),
    "glyph": {"cell": CELL, "em": EM, "base": BASE, "spread": SPREAD, "cols": COLS, "rows": ROWS},
    "glyphs": glyphs,
}
ts = "// generated by tools/gen-assets.py: do not edit\nexport const LAYOUT = " + json.dumps(layout, ensure_ascii=False) + " as const;\n"
(ROOT / "keys/layout.gen.ts").write_text(ts)
print("atlas", atlas.shape, "bg", a.shape, "keys", len(keys), "field", layout["field"], "baseline", layout["baseline"])
