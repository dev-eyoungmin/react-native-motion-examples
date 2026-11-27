"""The paintings the particles start as: cropped to 9:16 and stored as raw RGBA, 360 x 640 (one particle a pixel).
Both are in the public domain (Wikimedia Commons):
  Johannes Vermeer, Girl with a Pearl Earring (c. 1665)   File:1665_Girl_with_a_Pearl_Earring.jpg
  Vincent van Gogh, The Starry Night (1889)               File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg
usage: python3 tools/prep-photos.py <folder with pearl.jpg and starry.jpg>   (from the example folder; needs Pillow)"""
import sys
from pathlib import Path
from PIL import Image

W, H = 360, 640
SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "assets"
# name: (file, where the crop's middle sits across the picture, 0..1)
CROPS = {"pearl": ("pearl.jpg", 0.47), "starry": ("starry.jpg", 0.3)}
for name, (fn, cx) in CROPS.items():
    im = Image.open(SRC / fn).convert("RGB")
    w, h = im.size
    cw = round(h * W / H)
    x0 = min(max(0, round(cx * w - cw / 2)), w - cw)
    im = im.crop((x0, 0, x0 + cw, h)).resize((W, H), Image.LANCZOS).convert("RGBA")
    (OUT / f"{name}.bin").write_bytes(im.tobytes())
    im.convert("RGB").save(Path(SRC) / f"{name}-crop.png")
    print(name, im.size)
