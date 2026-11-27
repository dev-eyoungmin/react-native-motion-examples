"""Card atlas for Honey Pull: 12 message rows (1008x180) + a header row (1008x150), two channels:
R = dark text (names, title) coverage, G = gray text (message, time, subtitle) coverage. Avatars and colours are drawn in the shader.
Output: ../assets/atlas.bin (rg8, 1008 x 2310). Needs Pillow and numpy. Set in Inter (SIL OFL)."""
from PIL import Image, ImageDraw, ImageFont
import numpy as np
from pathlib import Path
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "assets"
INTER = HERE.parent.parent.parent.parent / "tools/fonts/Inter.ttf"
W, CH, HH = 1008, 180, 150
WEIGHT = {"Regular": 400, "Semibold": 600, "Bold": 700}
def font(size, weight):
    f = ImageFont.truetype(str(INTER), size)
    f.set_variation_by_axes([32, WEIGHT[weight]])
    return f
ROWS = [  # name, message, time — rows 0..3 arrive with refreshes, 4..11 are there at start
    ("Bee Team", "Fresh batch just dropped. Come get some.", "now"),
    ("Mina", "Pulled it again? Sweet.", "now"),
    ("Jae", "Honey > sugar. Fight me.", "now"),
    ("Hive", "You're all caught up. Mostly.", "now"),
    ("Lucas", "Lunch at the market later?", "9:41"),
    ("Priya", "Sent you the photos from Sunday", "9:12"),
    ("Yuki", "The bees are back in the garden!", "8:55"),
    ("Sam", "Can you water the plants?", "8:20"),
    ("Ana", "See you at 7 :)", "Yesterday"),
    ("Leo", "Found the recipe. It needs a LOT of honey", "Yesterday"),
    ("Noor", "Thanks for the jar!", "Mon"),
    ("Kai", "Rain all week, apparently", "Sun"),
]
H = CH * len(ROWS) + HH
dark = Image.new("L", (W, H), 0); gray = Image.new("L", (W, H), 0)
dd, dg = ImageDraw.Draw(dark), ImageDraw.Draw(gray)
fn, fm, ft, fi = font(38, "Semibold"), font(32, "Regular"), font(27, "Regular"), font(40, "Bold")
for k, (name, msg, t) in enumerate(ROWS):
    y = k * CH
    dd.text((150, y + 36), name, font=fn, fill=255)
    m = msg
    while dg.textlength(m, font=fm) > 760 and len(m) > 4: m = m[:-2].rstrip() + "…"
    dg.text((150, y + 96), m, font=fm, fill=255)
    dg.text((W - 40, y + 40), t, font=ft, fill=255, anchor="ra")
    # avatar initial (white in the shader, inside the avatar circle)
    dd.text((86, y + CH // 2 - 6), name[0], font=fi, fill=255, anchor="mm")
y = CH * len(ROWS)
dd.text((0, y + 8), "Hive", font=font(84, "Bold"), fill=255)
dg.text((4, y + 108), "Pull down for fresh honey", font=font(30, "Regular"), fill=255)
a = np.stack([np.asarray(dark), np.asarray(gray)], -1).astype(np.uint8)
(OUT / "atlas.bin").write_bytes(a.tobytes())
print("atlas", W, H, a.nbytes)
